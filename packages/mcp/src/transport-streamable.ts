import type { MCPRequestOptions } from './client-types.js';
import {
  assertSupportedServerProtocolVersion,
  MCP_CONSTANTS,
  MCPUnsupportedProtocolVersionError,
} from './constants.js';
import type { JsonRpcResponse, ToolCallResult } from './contracts.js';
import { modernRequestHeaders, toolHeaderBindings } from './modern-http-headers.js';
import {
  isModernError,
  MODERN_PROTOCOL_VERSION,
  modernParams,
  parseDiscovery,
} from './modern-protocol.js';
import {
  logMessageNotification,
  parseServerMetadata,
  progressNotification,
  resourceUpdatedUri,
} from './protocol.js';
import { MAX_MCP_HTTP_BODY_BYTES, readBodyCapped } from './read-body.js';
import { supportsTasks, taskCapabilities } from './task-protocol.js';
import { modernRequest } from './task-request.js';
import { initialToolCatalog, listAllTools, toToolCallResult } from './tool-schema.js';
import {
  BaseHTTPTransport,
  type HttpTransportOptions,
  makeAbortError,
  nextJsonRpcId,
} from './transport-base.js';
import {
  assertMatchingJsonRpcResult,
  encodeJsonRpcMessage,
  extractJsonRpcEnvelopes,
  isJsonRpcResult,
  type JsonRpcResult,
} from './transport-jsonrpc.js';

// ---------------------------------------------------------------------------
// Streamable HTTP Transport
// ---------------------------------------------------------------------------

/**
 * Streamable HTTP transport for MCP.
 *
 * Uses session-based HTTP with NDJSON responses.
 */
export class StreamableHTTPTransport extends BaseHTTPTransport {
  private _nextId = 1;
  private closed = false;
  private toolCatalogVersion = 0;
  private toolCatalogRevision = 0;
  private sessionId?: string | undefined;
  private readonly protocolMode: 'auto' | 'modern' | 'legacy';

  constructor(opts: HttpTransportOptions) {
    super(opts, 'StreamableHTTP');
    if (
      opts.protocolMode !== undefined &&
      !['auto', 'modern', 'legacy'].includes(opts.protocolMode)
    )
      throw new Error('MCP protocolMode must be auto, modern, or legacy');
    this.protocolMode = opts.protocolMode ?? 'auto';
  }

  protected override genId(): number {
    const id = this._nextId;
    this._nextId = nextJsonRpcId(id);
    return id;
  }

  /**
   * Read a POST's reply. A `text/event-stream` reply is consumed event by
   * event: the server may put notifications and its OWN requests (elicitation)
   * ahead of our response and then wait for our answer to them, so buffering
   * the whole body first would deadlock the call.
   */
  private async readResponse(res: Response, requestId: number): Promise<JsonRpcResult | undefined> {
    const mediaType = res.headers?.get('content-type')?.split(';', 1)[0]?.trim().toLowerCase();
    const streamed = mediaType === 'text/event-stream';
    const body = res.body;
    if (!streamed || !body || typeof body.getReader !== 'function') {
      return this.takeEnvelopes(await readBodyCapped(res), requestId);
    }
    const reader = body.getReader();
    const decoder = new TextDecoder();
    const others: JsonRpcResult[] = [];
    let pending = '';
    let total = 0;
    let streamClosed = false;
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) {
          streamClosed = true;
          break;
        }
        total += value.byteLength;
        if (total > MAX_MCP_HTTP_BODY_BYTES) {
          streamClosed = true;
          await reader.cancel().catch(() => undefined);
          throw new Error(
            `MCP response stream exceeded ${MAX_MCP_HTTP_BODY_BYTES} bytes — refusing to buffer`,
          );
        }
        pending += decoder.decode(value, { stream: true });
        const cut = completeEventsEnd(pending);
        if (cut === 0) continue;
        const match = this.takeEnvelopes(pending.slice(0, cut), requestId, others);
        pending = pending.slice(cut);
        // `takeEnvelopes` falls back to another request's response, which is only
        // right once the stream is exhausted. Stop early on OUR response alone:
        // cancelling on a stray id here dropped our own reply, still unread in a
        // later chunk, and the caller's id check then failed the call.
        if (match?.id === requestId) {
          streamClosed = true;
          await reader.cancel().catch(() => undefined);
          return match;
        }
      }
      pending += decoder.decode();
      return this.takeEnvelopes(pending, requestId, others) ?? others[0];
    } finally {
      if (!streamClosed) {
        await reader.cancel().catch(() => undefined);
      }
      reader.releaseLock?.();
    }
  }

  /**
   * Dispatch the notifications and server requests in `text`, and return the
   * response to `requestId` — falling back to the first other response, which
   * the caller's id check then rejects.
   */
  private takeEnvelopes(
    text: string,
    requestId: number,
    others: JsonRpcResult[] = [],
  ): JsonRpcResult | undefined {
    let match: JsonRpcResult | undefined;
    for (const envelope of extractJsonRpcEnvelopes(text)) {
      if (isJsonRpcResult(envelope)) {
        if (envelope.id === requestId) match ??= envelope;
        else others.push(envelope);
      } else if (envelope.id !== undefined) {
        if (this.protocolVersion === MODERN_PROTOCOL_VERSION) continue;
        void this.replyToServer(
          { id: envelope.id, method: envelope.method, params: envelope.params },
          this.url,
          this.sessionHeaders(),
        );
      } else {
        this.handleNotification(envelope.method, envelope.params);
      }
    }
    return match ?? others[0];
  }

  private sessionHeaders(): Record<string, string> {
    const headers = new Headers(this.headers);
    headers.set('Accept', 'application/json, text/event-stream');
    headers.delete('Mcp-Session-Id');
    if (this.sessionId) headers.set('Mcp-Session-Id', this.sessionId);
    return Object.fromEntries(headers.entries());
  }

  private handleNotification(method: string, params?: unknown): void {
    if (method === 'notifications/cancelled') {
      this.serverRequests.cancel(params);
    } else if (method === 'notifications/resources/list_changed') {
      this.notifyResourcesChanged();
    } else if (method === 'notifications/prompts/list_changed') {
      this.notifyPromptsChanged();
    } else if (method === 'notifications/tools/list_changed') {
      void this.refreshTools();
    } else if (method === 'notifications/resources/updated') {
      const uri = resourceUpdatedUri(params);
      if (uri) this.notifyResourceUpdated(uri);
    } else if (method === 'notifications/progress') {
      const progress = progressNotification(params);
      if (progress) this.notifyProgress(progress);
    } else if (method === 'notifications/message') {
      const log = logMessageNotification(params);
      if (log) this.notifyLogMessage(log);
    }
  }

  async refreshTools(strict = false): Promise<void> {
    const version = ++this.toolCatalogVersion;
    try {
      const tools = this.filterModernTools(
        await listAllTools((params) => this.postRaw('tools/list', params)),
      );
      if (!tools || version !== this.toolCatalogVersion) {
        if (strict) throw new Error('Catalog refresh failed or superseded');
        return;
      }
      this.tools.splice(0, this.tools.length, ...tools);
      this.toolCatalogRevision++;
      for (const listener of this.toolsChangedListeners) {
        if (version !== this.toolCatalogVersion) break;
        try {
          listener([...tools]);
        } catch {
          /* ignore */
        }
      }
    } catch (error) {
      if (strict) throw error;
      // Notification refresh is best effort. Never replace the last complete snapshot.
    }
  }

  private filterModernTools<T extends { name: string; inputSchema: Record<string, unknown> }>(
    tools: T[] | null,
  ): T[] | null {
    if (this.protocolVersion !== MODERN_PROTOCOL_VERSION) return tools;
    return (
      tools?.filter((tool) => {
        try {
          toolHeaderBindings(tool.inputSchema);
          return true;
        } catch {
          console.warn(
            `MCP "${this.name}" excluded tool "${tool.name}": invalid x-mcp-header annotation`,
          );
          return false;
        }
      }) ?? null
    );
  }

  private requestHeaders(method: string, params: unknown): Record<string, string> {
    const schema =
      method === 'tools/call'
        ? this.tools.find((tool) => tool.name === (params as { name?: unknown } | undefined)?.name)
            ?.inputSchema
        : undefined;
    const canonical = new Headers(this.sessionHeaders());
    canonical.set('Content-Type', 'application/json');
    if (this.protocolVersion !== MODERN_PROTOCOL_VERSION)
      return Object.fromEntries(canonical.entries());
    for (const name of [...canonical.keys()]) {
      if (/^mcp-(?:protocol-version|method|name|session-id)$|^mcp-param-/i.test(name))
        canonical.delete(name);
    }
    canonical.set('Content-Type', 'application/json');
    canonical.set('Accept', 'application/json, text/event-stream');
    for (const [name, value] of Object.entries(modernRequestHeaders(method, params, schema)))
      canonical.set(name, value);
    return Object.fromEntries(canonical.entries());
  }

  private async discoverModern(
    signal: AbortSignal,
    assertCurrent: (response?: Response) => void,
  ): Promise<boolean> {
    this.protocolVersion = MODERN_PROTOCOL_VERSION;
    this.sessionId = undefined;
    const id = this.genId();
    const params = modernParams({}, this.serverRequests.capabilities());
    const options: RequestInit = {
      method: 'POST',
      headers: this.requestHeaders('server/discover', params),
      body: encodeJsonRpcMessage(id, 'server/discover', params),
      signal,
    };
    this.applyTlsAgent(options);
    const response = await this.fetchWithAuthorization(this.url, options, signal);
    assertCurrent(response);
    const parsed = await this.readResponse(response, id);
    assertCurrent();
    const data = parsed ? assertMatchingJsonRpcResult(parsed, id, 'server/discover') : undefined;
    if (data && isModernError(data.error)) {
      this.serverMetadata = parseDiscovery(this.name, data); // recognized modern errors never downgrade
      return true;
    }
    if (!response.ok) {
      if (
        [400, 404, 405].includes(response.status) &&
        !(response.status === 404 && data?.error?.code === -32601)
      ) {
        this.protocolVersion = undefined;
        return false;
      }
      throw new Error(
        `server/discover HTTP ${response.status}: ${data?.error?.message ?? response.statusText}`,
      );
    }
    if (data?.error) {
      this.protocolVersion = undefined;
      return false;
    }
    if (!data) throw new Error('Could not parse server/discover response');
    this.serverMetadata = parseDiscovery(this.name, data);
    return true;
  }

  async connect(): Promise<void> {
    this.toolCatalogVersion++;
    this.closed = false;
    this.state = 'connecting';
    this.serverMetadata = undefined;
    this.protocolVersion = undefined;
    this.sessionId = undefined;
    const controller = new AbortController();
    this.abortController = controller;
    const signal = controller.signal;
    const assertCurrent = (response?: Response): void => {
      if (this.abortController !== controller || signal.aborted || this.closed) {
        void response?.body?.cancel().catch(() => undefined);
        throw makeAbortError('connect');
      }
    };
    const startupTimer = setTimeout(() => controller.abort(), this.timeout);

    try {
      const modern =
        this.protocolMode !== 'legacy' && (await this.discoverModern(signal, assertCurrent));
      assertCurrent();
      if (!modern) {
        if (this.protocolMode === 'modern') {
          throw new MCPUnsupportedProtocolVersionError(
            this.name,
            MODERN_PROTOCOL_VERSION,
            `MCP "${this.name}" rejected modern stateless discovery (${MODERN_PROTOCOL_VERSION}) while protocolMode is "modern"`,
          );
        }
        const initializeId = this.genId();
        const initFetchOpts: RequestInit = {
          method: 'POST',
          headers: this.requestHeaders('initialize', undefined),
          body: JSON.stringify({
            jsonrpc: '2.0',
            id: initializeId,
            method: 'initialize',
            params: {
              protocolVersion: MCP_CONSTANTS.PROTOCOL_VERSION,
              // Client capabilities: elicitation when the host can ask its user
              // (`tools` is a server capability and never belongs here).
              capabilities: this.serverRequests.capabilities(),
              clientInfo: MCP_CONSTANTS.CLIENT_INFO,
            },
          }),
          signal,
        };
        this.applyTlsAgent(initFetchOpts);
        const initRes = await this.fetchWithAuthorization(this.url, initFetchOpts, signal);
        assertCurrent();

        if (!initRes.ok) {
          await initRes.body?.cancel().catch(() => undefined);
          throw new Error(`initialize HTTP ${initRes.status}: ${initRes.statusText}`);
        }

        let data = await this.readResponse(initRes, initializeId);

        assertCurrent();
        if (!data) {
          throw new Error('Could not parse initialize response');
        }
        data = assertMatchingJsonRpcResult(data, initializeId, 'initialize');

        if (data.error) {
          throw new Error(`initialize failed: ${data.error.message}`);
        }
        this.serverMetadata = parseServerMetadata(data.result);
        // Throws on a revision we do not implement: the catch below aborts the
        // connect controller and marks the transport failed, and MCPClient's
        // connect wrapper closes the transport — that is the disconnect the
        // 2024-11-05 lifecycle asks for.
        this.protocolVersion = assertSupportedServerProtocolVersion(
          this.name,
          this.serverMetadata.protocolVersion,
        );

        // MCP Streamable HTTP spec: the server assigns a session via the
        // `Mcp-Session-Id` response header, which the client must echo on every
        // subsequent request. (Header lookups are case-insensitive.)
        this.sessionId = initRes.headers.get('mcp-session-id') ?? undefined;
        await this.postRaw('notifications/initialized', {});
        assertCurrent();
      }

      const revision = this.toolCatalogRevision;
      const tools = this.filterModernTools(
        await listAllTools((params) => this.postRaw('tools/list', params)),
      );
      assertCurrent();
      if (revision === this.toolCatalogRevision) {
        this.tools.splice(
          0,
          this.tools.length,
          ...initialToolCatalog(
            tools,
            this.requireToolCatalog && !!this.serverMetadata?.capabilities.tools,
          ),
        );
      }

      this.state = 'connected';
      clearTimeout(startupTimer);
    } catch (err) {
      clearTimeout(startupTimer);
      if (this.abortController === controller && !this.closed) {
        this.state = 'failed';
      }
      controller.abort();
      throw err;
    }
  }

  private async postRaw(
    method: string,
    params: unknown,
    opts?: MCPRequestOptions,
    timeoutMs = this.requestTimeout,
  ): Promise<JsonRpcResult> {
    if (this.protocolVersion !== MODERN_PROTOCOL_VERSION)
      return this.postOnce(method, params, opts, timeoutMs);
    return modernRequest(
      method,
      params,
      (nextMethod, next, remaining, signal) =>
        this.postOnce(nextMethod, next, { ...opts, signal }, remaining),
      this.serverRequests,
      timeoutMs,
      this.abortController?.signal,
      opts,
      supportsTasks(this.serverMetadata),
    );
  }

  private async postOnce(
    method: string,
    params: unknown,
    opts?: MCPRequestOptions,
    timeoutMs = this.requestTimeout,
  ): Promise<JsonRpcResult> {
    const id = this.genId();
    const modern = this.protocolVersion === MODERN_PROTOCOL_VERSION;
    const body = encodeJsonRpcMessage(
      id,
      method,
      modern
        ? modernParams(
            params,
            taskCapabilities(
              this.serverRequests.capabilities(),
              method,
              this.serverMetadata,
              opts?.tasks !== false,
            ),
          )
        : params,
    );

    const external = opts?.signal;
    const parent =
      external && this.abortController
        ? AbortSignal.any([this.abortController.signal, external])
        : (external ?? this.abortController?.signal);
    const timeoutSignal = this.requestTimeoutSignal(parent, timeoutMs, !modern);
    const fetchOpts: RequestInit = {
      method: 'POST',
      headers: this.requestHeaders(method, params),
      body,
      signal: timeoutSignal.signal,
    };
    this.applyTlsAgent(fetchOpts);
    // fetch lives INSIDE the try so dispose() runs on every exit path — a
    // rejected fetch must not leak the timeout timer / abort listener.
    try {
      const res = await this.fetchWithAuthorization(this.url, fetchOpts, timeoutSignal.signal);
      if (!res.ok) {
        if ([401, 403, 410].includes(res.status)) this.markDisconnected();
        if (modern) {
          const response = await this.readResponse(res, id);
          if (response?.error) {
            if (res.status === 404 && response.error.code !== -32601) this.markDisconnected();
            return assertMatchingJsonRpcResult(response, id, method);
          }
        }
        if (StreamableHTTPTransport.SESSION_FATAL_HTTP_STATUSES.has(res.status)) {
          this.markDisconnected();
        }
        await res.body?.cancel().catch(() => undefined);
        throw new Error(`HTTP ${res.status}: ${res.statusText}`);
      }

      // Notifications get no JSON-RPC reply (the server returns 202 / empty body).
      if (method.startsWith('notifications/')) {
        // 202/empty in practice, but a hostile server can attach a huge body —
        // drain it through the cap instead of res.text().
        await readBodyCapped(res).catch(() => undefined);
        return { jsonrpc: '2.0', id };
      }

      const match = await this.readResponse(res, id);
      if (match) {
        const matched = assertMatchingJsonRpcResult(match, id, method);
        return matched;
      }
      throw new Error('Could not parse response as JSON-RPC');
    } catch (err) {
      if (external?.aborted && !method.startsWith('notifications/')) {
        // MCP spec cancellation: tell the server to stop the in-flight
        // request. Best-effort fire-and-forget.
        if (!modern)
          void this.postRaw('notifications/cancelled', {
            requestId: id,
            reason: 'client aborted',
          }).catch(() => {});
        throw makeAbortError(method);
      }
      throw err;
    } finally {
      timeoutSignal.dispose();
    }
  }

  /** Generic JSON-RPC request — used by MCPClient.request() for SSE/streamable-http transports. */
  async request(
    method: string,
    params: unknown,
    timeoutMs?: number,
    opts?: MCPRequestOptions,
  ): Promise<JsonRpcResponse> {
    if (opts?.signal?.aborted) throw makeAbortError(method);
    return this.postRaw(method, params, opts, timeoutMs ?? this.requestTimeout);
  }

  async callTool(name: string, input: unknown, opts?: MCPRequestOptions): Promise<ToolCallResult> {
    if (opts?.signal?.aborted) throw makeAbortError('tools/call');
    if (this.state !== 'connected') {
      throw new Error(`streamable-http transport not connected (state=${this.state})`);
    }
    // The progressToken opts the call into `notifications/progress` while it
    // runs (2024-11-05 progress utility) — a server MAY answer with progress
    // notifications carrying this token.
    const res = await this.postRaw(
      'tools/call',
      { name, arguments: input, _meta: { progressToken: this.nextProgressToken() } },
      opts,
    );
    return toToolCallResult(res, this.protocolVersion !== MODERN_PROTOCOL_VERSION);
  }

  async close(): Promise<void> {
    this.toolCatalogVersion++;
    this.releasePinnedDispatcher();
    // Keyed on `closed`, not state: after a session-fatal status the state is
    // already 'disconnected', and returning early left in-flight requests
    // running against a session the registry had abandoned.
    const alreadyClosed = this.closed;
    this.closed = true;
    this.state = 'disconnected';
    if (alreadyClosed) return;
    this.abortController?.abort();
    // Intentionally do NOT fire disconnect handlers — those trigger
    // reconnection in the registry, which would fight an explicit close().
    this.disconnectHandlers.splice(0, this.disconnectHandlers.length);
  }

  /**
   * HTTP statuses that mean the streamable-http session itself is gone
   * (auth rejected, session id unknown or expired). Only these tear the
   * connection down on the request path; transient faults (5xx, network
   * resets) surface as call errors and keep the session alive so the next
   * request can succeed — the contract pinned by http-fault-soak.test.ts.
   */
  private static readonly SESSION_FATAL_HTTP_STATUSES = new Set([401, 403, 404, 410]);

  private markDisconnected(): void {
    if (this.state === 'connected') {
      this.state = 'disconnected';
      this.notifyDisconnect();
    }
  }
}

/**
 * End of the last complete SSE event in `text` (just past its blank line), or
 * 0 when no event has completed yet.
 */
function completeEventsEnd(text: string): number {
  let start = 0;
  let end = 0;
  for (let idx = 0; idx < text.length; idx++) {
    const code = text.charCodeAt(idx);
    if (code !== 10 && code !== 13) continue;
    const empty = idx === start;
    if (code === 13 && text.charCodeAt(idx + 1) === 10) idx++;
    start = idx + 1;
    if (empty) end = start;
  }
  return end;
}
