import { resolveHttpBearerHeaders } from './client-process.js';

import type { MCPClientOptions, ToolsChangedListener } from './client-types.js';

import type { ConnectionState, MCPTool } from './contracts.js';

import type { ServerRequestResponder } from './elicitation.js';
import type {
  MCPLogMessageNotification,
  MCPProgressNotification,
  MCPServerMetadata,
} from './protocol.js';

import { type HttpTransportOptions, SSETransport, StreamableHTTPTransport } from './transport.js';

export interface ClientHttpConnectionHost {
  opts: MCPClientOptions;
  state: ConnectionState;
  sseTransport: SSETransport | undefined;
  disconnectListeners: Set<() => void>;
  _tools: MCPTool[];
  _toolsCache: MCPTool[] | undefined;
  readonly toolCatalogVersion: number;
  toolsChangedListeners: Set<ToolsChangedListener>;
  emitCapabilityChanged: (capability: 'resources' | 'prompts') => void;
  emitResourceUpdated: (uri: string) => void;
  emitProgress: (progress: MCPProgressNotification) => void;
  emitLogMessage: (log: MCPLogMessageNotification) => void;
  _serverMetadata: MCPServerMetadata | undefined;
  httpTransport: StreamableHTTPTransport | undefined;
  serverRequests: ServerRequestResponder;
}
export async function connectSSE(host: ClientHttpConnectionHost): Promise<void> {
  if (!host.opts.url) {
    host.state = 'failed';
    throw new Error('MCP SSE transport requires "url"');
  }
  const httpOpts: HttpTransportOptions = {
    requireToolCatalog: host.opts.requireToolCatalog,
    protocolMode: host.opts.protocolMode,
    name: host.opts.name,
    url: host.opts.url,
    headers: resolveHttpBearerHeaders(host.opts),
    startupTimeoutMs: host.opts.startupTimeoutMs,
    requestTimeoutMs: host.opts.requestTimeoutMs,
    authorizationProvider: host.opts.authorizationProvider,
    allowPrivateNetworks: host.opts.allowPrivateNetworks,
    serverRequests: host.serverRequests,
  };
  const transport = new SSETransport(httpOpts);
  host.sseTransport = transport;
  transport.onDisconnect(() => {
    if (host.sseTransport !== transport) return;
    host.state = 'disconnected';
    for (const cb of host.disconnectListeners) {
      try {
        cb();
      } catch {
        /* ignore */
      }
    }
  });
  transport.onToolsChanged((tools) => {
    if (host.sseTransport !== transport) return;
    const version = host.toolCatalogVersion;
    host._tools = tools;
    // Keep the reconnect-recovery cache in sync. Without this, an empty
    // tools update would leave `_toolsCache` pointing at the previous
    // non-empty list, and `listTools()` would serve the stale cache
    // (since it falls back to the cache when `_tools` is empty).
    host._toolsCache = tools;
    for (const cb of host.toolsChangedListeners) {
      if (version !== host.toolCatalogVersion) break;
      try {
        cb(host.opts.name, tools);
      } catch {
        /* ignore */
      }
    }
  });
  transport.onResourcesChanged(() => {
    if (host.sseTransport === transport) host.emitCapabilityChanged('resources');
  });
  transport.onResourceUpdated((uri) => {
    if (host.sseTransport === transport) host.emitResourceUpdated(uri);
  });
  transport.onPromptsChanged(() => {
    if (host.sseTransport === transport) host.emitCapabilityChanged('prompts');
  });
  transport.onProgress((progress) => {
    if (host.sseTransport === transport) host.emitProgress(progress);
  });
  transport.onLogMessage((log) => {
    if (host.sseTransport === transport) host.emitLogMessage(log);
  });
  try {
    await transport.connect();
  } catch (err) {
    // Tear down the partial transport deterministically: its SSE read
    // loop is async-running on a `ReadableStreamDefaultReader`, and its
    // `AbortController` is wired into the connect-time startup timer.
    // Without this close(), the reader can keep the response body alive
    // until GC. The transport is fresh (never reached the success
    // path), so close() is safe and idempotent.
    if (host.sseTransport === transport) {
      host.sseTransport = undefined;
    }
    await transport.close().catch(() => {
      /* best-effort cleanup */
    });
    if (host.state === 'connecting') {
      host.state = 'failed';
    }
    throw err;
  }
  if (host.state !== 'connecting' || host.sseTransport !== transport) {
    await transport.close().catch(() => {
      /* best-effort cleanup */
    });
    throw new Error(`MCP "${host.opts.name}" connection ended during SSE connect`);
  }
  host._tools = transport.listTools();
  host._toolsCache = host._tools;
  host._serverMetadata = transport.getServerMetadata();
  host.state = 'connected';
}

export async function connectStreamableHTTP(host: ClientHttpConnectionHost): Promise<void> {
  if (!host.opts.url) {
    host.state = 'failed';
    throw new Error('MCP streamable-http transport requires "url"');
  }
  const httpOpts: HttpTransportOptions = {
    requireToolCatalog: host.opts.requireToolCatalog,
    protocolMode: host.opts.protocolMode,
    name: host.opts.name,
    url: host.opts.url,
    headers: resolveHttpBearerHeaders(host.opts),
    startupTimeoutMs: host.opts.startupTimeoutMs,
    requestTimeoutMs: host.opts.requestTimeoutMs,
    authorizationProvider: host.opts.authorizationProvider,
    allowPrivateNetworks: host.opts.allowPrivateNetworks,
    serverRequests: host.serverRequests,
  };
  const transport = new StreamableHTTPTransport(httpOpts);
  host.httpTransport = transport;
  transport.onDisconnect(() => {
    if (host.httpTransport !== transport) return;
    host.state = 'disconnected';
    for (const cb of host.disconnectListeners) {
      try {
        cb();
      } catch {
        /* ignore */
      }
    }
  });
  transport.onToolsChanged((tools) => {
    if (host.httpTransport !== transport) return;
    const version = host.toolCatalogVersion;
    host._tools = tools;
    // Same cache-sync reasoning as the SSE branch above — keep
    // `_toolsCache` in lockstep with `_tools` on every transport
    // update so the empty-list fallback in `listTools()` never serves
    // stale data.
    host._toolsCache = tools;
    for (const cb of host.toolsChangedListeners) {
      if (version !== host.toolCatalogVersion) break;
      try {
        cb(host.opts.name, tools);
      } catch {
        /* ignore */
      }
    }
  });
  transport.onResourcesChanged(() => {
    if (host.httpTransport === transport) host.emitCapabilityChanged('resources');
  });
  transport.onResourceUpdated((uri) => {
    if (host.httpTransport === transport) host.emitResourceUpdated(uri);
  });
  transport.onPromptsChanged(() => {
    if (host.httpTransport === transport) host.emitCapabilityChanged('prompts');
  });
  transport.onProgress((progress) => {
    if (host.httpTransport === transport) host.emitProgress(progress);
  });
  transport.onLogMessage((log) => {
    if (host.httpTransport === transport) host.emitLogMessage(log);
  });
  try {
    await transport.connect();
  } catch (err) {
    // Same teardown reasoning as the SSE branch — the partial transport's
    // `AbortController` and any in-flight header/state would otherwise
    // outlive this client instance until GC.
    if (host.httpTransport === transport) {
      host.httpTransport = undefined;
    }
    await transport.close().catch(() => {
      /* best-effort cleanup */
    });
    if (host.state === 'connecting') {
      host.state = 'failed';
    }
    throw err;
  }
  if (host.state !== 'connecting' || host.httpTransport !== transport) {
    await transport.close().catch(() => {
      /* best-effort cleanup */
    });
    throw new Error(`MCP "${host.opts.name}" connection ended during streamable-http connect`);
  }
  host._tools = transport.listTools();
  host._toolsCache = host._tools;
  host._serverMetadata = transport.getServerMetadata();
  host.state = 'connected';
}
