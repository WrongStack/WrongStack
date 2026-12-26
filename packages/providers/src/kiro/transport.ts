// Kiro native transport for WrongStack.
//
// Kiro is not an OpenAI/Anthropic/Google wire. It speaks an AWS event-stream
// protocol over `runtime.{region}.kiro.dev/generateAssistantResponse`, with
// profile-scoped credentials, strict user/assistant alternation, and tool
// results carried inside user turns. This module owns that wire end to end.

import { randomUUID } from 'node:crypto';
import type {
  Capabilities,
  Provider,
  ProviderContextLimit,
  Request,
  StreamEvent,
} from '@wrongstack/contracts/types';
import { ProviderError, ProviderError as ProviderErrorClass } from '@wrongstack/contracts/types';
import { toErrorMessage } from '@wrongstack/core/utils';
import type { ProviderLiveModel } from '../provider-account-types.js';
import { redactSensitiveText } from './debug.js';
import {
  getKiroEndpoints,
  getKiroRegionFromEndpoint,
  getKiroRegionFromProfileArn,
  resolveApiRegion,
} from './endpoints.js';
import { parseKiroEvent, parseKiroExceptionFrame } from './event-parser.js';
import { decodeKiroEventStream } from './event-stream.js';
import {
  invalidateKiroProfileArn,
  KiroManagementHttpError,
  resolveKiroProfileArn,
} from './management.js';
import { type KiroModel, kiroModels, loadKiroModels } from './models.js';
import { isApiKey, kiroAuthHeaders } from './oauth.js';
import type { KiroAuthMethod, KiroModelDescriptor } from './pi-compat.js';
import { refreshKiroGrant } from './refresh.js';
import { buildRequestBody, normalizeRequestMessages, reasoningFields } from './request.js';
import {
  exponentialBackoff,
  extractKiroReason,
  isCapacityError,
  isNonRetryableBodyError,
  isTooBigError,
  KIRO_REASON_CODES,
  MAX_RETRY_DELAY,
  parseRetryAfterMs,
  REQUEST_HEADER_TIMEOUT,
  resolveFirstTokenTimeout,
  resolveRequestRateRetryDelay,
  resolveStreamRetryDelay,
} from './retry.js';
import { KiroStreamState, streamErrorFromFrame } from './stream-state.js';

const MAX_RETRIES = 3;
const IDLE_TIMEOUT_MS = 300_000;
const API_KEY_REGION = 'us-east-1';

export interface KiroProviderCredentials {
  accessToken: string;
  refreshToken?: string | undefined;
  /** Epoch milliseconds. */
  expiresAt?: number | undefined;
  authMethod?: KiroAuthMethod | undefined;
  region?: string | undefined;
  profileArn?: string | undefined;
  clientId?: string | undefined;
  clientSecret?: string | undefined;
}

export interface KiroProviderOptions {
  id?: string | undefined;
  credentials: KiroProviderCredentials;
  fetchImpl?: typeof fetch | undefined;
  onRefresh?:
    | ((credentials: {
        accessToken: string;
        refreshToken?: string | undefined;
        expiresAt: number;
        region: string;
        profileArn?: string | undefined;
        authMethod: KiroAuthMethod;
        clientId?: string | undefined;
        clientSecret?: string | undefined;
      }) => void)
    | undefined;
  onModels?: ((models: ProviderLiveModel[]) => void) | undefined;
  capabilities?: Partial<Capabilities> | undefined;
  /** Maximum idle gap between body chunks. 0 disables it. */
  streamIdleTimeoutMs?: number | undefined;
  /** First-event deadline. Defaults to the model's known value or 90s. */
  firstTokenTimeoutMs?: number | undefined;
  /** Only the account-scoped host resolver, used for credentials managed by HQ. */
  renewAccount?: ((signal: AbortSignal) => Promise<KiroProviderCredentials>) | undefined;
}

export class KiroProvider implements Provider {
  readonly id: string;
  readonly capabilities: Capabilities;
  private credentials: KiroProviderCredentials;
  private readonly fetchImpl: typeof fetch;
  private readonly onRefresh: KiroProviderOptions['onRefresh'];
  private readonly onModels: KiroProviderOptions['onModels'];
  private readonly idleTimeoutMs: number;
  private readonly firstTokenTimeoutMs: number | undefined;
  private readonly renewAccount: KiroProviderOptions['renewAccount'];
  private catalog?: { fetchedAt: number; models: KiroModel[] };
  /**
   * The expiry refresh is shared by every caller that needs it. It runs on its
   * own controller, aborted only once every joined caller has aborted, so one
   * caller's cancellation never fails another caller's request.
   */
  private refreshInFlight:
    | { promise: Promise<void>; controller: AbortController; waiters: number }
    | undefined;

  constructor(opts: KiroProviderOptions) {
    this.id = opts.id ?? 'kiro';
    this.credentials = { ...opts.credentials };
    this.fetchImpl = opts.fetchImpl ?? fetch;
    this.onRefresh = opts.onRefresh;
    this.onModels = opts.onModels;
    this.idleTimeoutMs = opts.streamIdleTimeoutMs ?? IDLE_TIMEOUT_MS;
    this.firstTokenTimeoutMs = opts.firstTokenTimeoutMs;
    this.renewAccount = opts.renewAccount;
    this.capabilities = {
      tools: true,
      parallelTools: true,
      vision: true,
      streaming: true,
      promptCache: false,
      systemPrompt: true,
      jsonMode: false,
      reasoning: true,
      maxContext: 0,
      cacheControl: 'none',
      topK: false,
      frequencyPenalty: false,
      presencePenalty: false,
      seed: false,
      structuredOutput: false,
      logprobs: false,
      audio: false,
      multipleCompletions: false,
      ...opts.capabilities,
    };
  }

  get accessToken(): string {
    return this.credentials.accessToken;
  }

  /** Current credential snapshot for callers that need region/profile metadata. */
  snapshot(): Readonly<KiroProviderCredentials> {
    return { ...this.credentials };
  }

  async refreshContextLimit(
    model: string,
    opts: { signal: AbortSignal },
  ): Promise<ProviderContextLimit | undefined> {
    const region = resolveApiRegion(this.credentials.region ?? API_KEY_REGION);
    if (!this.catalog || Date.now() - this.catalog.fetchedAt >= 3_600_000) {
      try {
        await this.ensureFreshCredential(opts.signal);
        const models = await loadKiroModels(
          this.credentials.accessToken,
          region,
          this.credentials.profileArn,
          this.fetchImpl,
        );
        this.catalog = { fetchedAt: Date.now(), models };
        this.onModels?.(
          models.map((entry) => ({
            id: entry.id,
            name: entry.name,
            maxContext: entry.contextWindow,
            vision: entry.input.includes('image'),
          })),
        );
      } catch (error) {
        process.stderr.write(`Kiro model list refresh failed: ${toErrorMessage(error)}\n`);
      }
    }
    const match = (this.catalog?.models ?? kiroModels).find(
      (entry) => entry.id === model || entry.kiroModelId === model,
    );
    return match ? { maxContext: match.contextWindow, source: 'provider' } : undefined;
  }

  async *stream(req: Request, opts: { signal: AbortSignal }): AsyncIterable<StreamEvent> {
    const model = this.resolveModel(req.model);
    const kiroModelId = model?.kiroModelId ?? req.model;
    const region = resolveApiRegion(
      this.credentials.region ??
        (model?.baseUrl ? getKiroRegionFromEndpoint(model.baseUrl) : undefined) ??
        API_KEY_REGION,
    );
    const modelDescriptor: KiroModelDescriptor = model ?? {
      id: req.model,
      name: req.model,
      api: 'kiro-api',
      provider: 'kiro',
      baseUrl: getKiroEndpoints(region).runtime,
      reasoning: true,
      input: ['text', 'image'],
      cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
      contextWindow: 200_000,
    };

    const messages = normalizeRequestMessages(req);
    const systemPrompt = (req.system ?? [])
      .map((block) => block.text)
      .filter(Boolean)
      .join('\n\n');
    const conversationId = req.cache?.sessionId ?? randomUUID();
    const effort = reasoningFields(req, kiroModelId, modelDescriptor);

    let lastError: unknown;
    for (let attempt = 0; attempt <= MAX_RETRIES; attempt++) {
      if (opts.signal.aborted) throw abortReason(opts.signal);
      const emitted = { value: false };
      try {
        await this.ensureFreshCredential(opts.signal);
        const profileArn = await this.resolveProfile(region, opts.signal);
        const runtimeRegion = getKiroRegionFromProfileArn(profileArn) ?? region;
        const endpoint = new URL(
          'generateAssistantResponse',
          getKiroEndpoints(runtimeRegion).runtime,
        ).toString();
        const requestBody = buildRequestBody({
          messages,
          systemPrompt,
          tools: req.tools ?? [],
          kiroModelId,
          conversationId,
          profileArn,
          contextWindow: modelDescriptor.contextWindow,
          effort,
        });
        const events = this.postAndDecode({
          endpoint,
          body: requestBody,
          model: modelDescriptor,
          signal: opts.signal,
          emitted,
        });
        for await (const event of events) {
          emitted.value = true;
          yield event;
        }
        return;
      } catch (error) {
        lastError = error;
        if (opts.signal.aborted) throw abortReason(opts.signal);
        if (emitted.value) throw error;
        const retry = await this.retryDecision(error, attempt, region, opts.signal);
        if (!retry.retry) throw error;
        await abortableDelay(retry.delayMs, opts.signal);
      }
    }
    throw lastError instanceof Error ? lastError : new Error(String(lastError));
  }

  async complete(req: Request, opts: { signal: AbortSignal }) {
    const { aggregateStream } = await import('../aggregate.js');
    return aggregateStream(this.stream(req, opts));
  }

  private resolveModel(modelId: string) {
    return [...(this.catalog?.models ?? []), ...kiroModels].find(
      (entry) => entry.id === modelId || entry.kiroModelId === modelId,
    );
  }

  private async resolveProfile(region: string, signal: AbortSignal): Promise<string> {
    if (this.credentials.profileArn) return this.credentials.profileArn;
    try {
      return await resolveKiroProfileArn(
        { accessToken: this.credentials.accessToken, region },
        undefined,
        this.fetchImpl,
      );
    } catch (error) {
      if (!(error instanceof KiroManagementHttpError) || error.status !== 403) throw error;
      const fresh = await this.refreshCredential(signal, true);
      if (!fresh) throw error;
      return resolveKiroProfileArn(
        { accessToken: this.credentials.accessToken, region },
        undefined,
        this.fetchImpl,
      );
    }
  }

  private async ensureFreshCredential(signal: AbortSignal): Promise<void> {
    if (isApiKey(this.credentials.accessToken)) return;
    if (this.credentials.authMethod === 'apikey') return;
    const inFlight = this.refreshInFlight;
    if (inFlight && !inFlight.controller.signal.aborted) return this.joinRefresh(inFlight, signal);
    const expiresAt = this.credentials.expiresAt;
    if (expiresAt !== undefined && Number.isFinite(expiresAt) && Date.now() < expiresAt - 60_000) {
      return;
    }
    // No waiter would ever count down, so a refresh started for a dead caller could not be cancelled.
    if (signal.aborted) throw abortReason(signal);
    const controller = new AbortController();
    const flight = {
      controller,
      waiters: 0,
      promise: this.refreshCredential(controller.signal, false)
        .then(() => {})
        .finally(() => {
          if (this.refreshInFlight === flight) this.refreshInFlight = undefined;
        }),
    };
    // Every waiter may have left; a failed refresh must not surface as an unhandled rejection.
    flight.promise.catch(() => undefined);
    this.refreshInFlight = flight;
    return this.joinRefresh(flight, signal);
  }

  private joinRefresh(
    flight: { promise: Promise<void>; controller: AbortController; waiters: number },
    signal: AbortSignal,
  ): Promise<void> {
    if (signal.aborted) return Promise.reject(abortReason(signal));
    flight.waiters++;
    return new Promise<void>((resolve, reject) => {
      const onAbort = () => {
        flight.waiters--;
        if (flight.waiters === 0) flight.controller.abort(abortReason(signal));
        reject(abortReason(signal));
      };
      signal.addEventListener('abort', onAbort, { once: true });
      flight.promise.then(resolve, reject).finally(() => {
        signal.removeEventListener('abort', onAbort);
      });
    });
  }

  /** Refresh the selected account only; there is no machine-wide fallback. */
  private async refreshCredential(signal: AbortSignal, force: boolean): Promise<boolean> {
    const current = this.credentials;
    if (current.authMethod === 'apikey' || isApiKey(current.accessToken)) return false;
    if (!force && current.expiresAt === undefined) return false;
    let next: KiroProviderCredentials;
    if (this.renewAccount) {
      next = await this.renewAccount(signal);
    } else if (current.refreshToken) {
      const refreshed = await refreshKiroGrant(
        {
          refreshToken: current.refreshToken,
          region: current.region,
          clientId: current.clientId,
          clientSecret: current.clientSecret,
        },
        signal,
        this.fetchImpl,
      );
      next = {
        accessToken: refreshed.access,
        refreshToken: refreshed.refresh,
        expiresAt: refreshed.expires,
      };
    } else {
      if (!force && current.expiresAt !== undefined && current.expiresAt <= Date.now()) {
        throw new ProviderError(
          'Kiro credential has expired; sign in again.',
          401,
          false,
          this.id,
          { kind: 'auth' },
        );
      }
      return false;
    }
    this.credentials = { ...current, ...next };
    this.onRefresh?.({
      ...this.credentials,
      authMethod: 'idc',
      region: this.credentials.region ?? API_KEY_REGION,
      expiresAt: this.credentials.expiresAt ?? Date.now() + 3_600_000,
    });
    return true;
  }

  private async retryDecision(
    error: unknown,
    attempt: number,
    region: string,
    signal: AbortSignal,
  ): Promise<{ retry: boolean; delayMs: number }> {
    if (attempt >= MAX_RETRIES) return { retry: false, delayMs: 0 };
    if (error instanceof KiroManagementHttpError && error.status === 403) {
      const refreshed = await this.refreshCredential(signal, true);
      if (!refreshed) return { retry: false, delayMs: 0 };
      invalidateKiroProfileArn({ accessToken: this.credentials.accessToken, region });
      return { retry: true, delayMs: exponentialBackoff(attempt, 500, MAX_RETRY_DELAY) };
    }
    if (error instanceof ProviderErrorClass) {
      if (error.kind === 'context_overflow' || error.kind === 'quota_exhausted') {
        return { retry: false, delayMs: 0 };
      }
      if (error.status === 403) {
        const refreshed = await this.refreshCredential(signal, true);
        if (!refreshed) return { retry: false, delayMs: 0 };
        invalidateKiroProfileArn({ accessToken: this.credentials.accessToken, region });
        return { retry: true, delayMs: exponentialBackoff(attempt, 500, MAX_RETRY_DELAY) };
      }
      if (error.status === 429) {
        const reason = extractKiroReason(error.body?.raw ?? '');
        if (reason === KIRO_REASON_CODES.USER_REQUEST_RATE_EXCEEDED) {
          // Honor the server's window (capped); fall back only when it sent none.
          const hint = error.body?.retryAfterMs;
          return {
            retry: true,
            delayMs:
              hint !== undefined
                ? Math.min(hint, MAX_RETRY_DELAY)
                : resolveRequestRateRetryDelay(undefined).delayMs,
          };
        }
      }
      if (error.retryable || error.status === 408 || error.status >= 500) {
        // A server-stated window (a ThrottlingException frame's retryAfterMilliseconds, or a
        // Retry-After header) wins over the computed backoff; see resolveStreamRetryDelay.
        return {
          retry: true,
          delayMs: resolveStreamRetryDelay(
            error.body?.retryAfterMs,
            exponentialBackoff(attempt, 1000, MAX_RETRY_DELAY),
            MAX_RETRY_DELAY,
          ),
        };
      }
      return { retry: false, delayMs: 0 };
    }
    if (
      error instanceof Error &&
      /timeout|terminated|ECONNRESET|fetch failed/i.test(error.message)
    ) {
      return { retry: true, delayMs: exponentialBackoff(attempt, 1000, MAX_RETRY_DELAY) };
    }
    return { retry: false, delayMs: 0 };
  }

  private async *postAndDecode(args: {
    endpoint: string;
    body: Record<string, unknown>;
    model: KiroModelDescriptor;
    signal: AbortSignal;
    emitted: { value: boolean };
  }): AsyncIterable<StreamEvent> {
    const invocationId = randomUUID();
    const mid = randomUUID().replace(/-/g, '');
    const userAgent = `aws-sdk-rust/1.0.0 ua/2.1 os/other lang/rust api/codewhispererstreaming#1.28.3 m/E app/AmazonQ-For-CLI md/appVersion-1.28.3-${mid}`;
    const request = new AbortController();
    const signal = AbortSignal.any([args.signal, request.signal]);
    let iterator: AsyncIterator<import('./event-stream.js').KiroEventFrame> | undefined;
    try {
      const response = await withDeadline(
        this.fetchImpl(args.endpoint, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Accept: 'application/vnd.amazon.eventstream',
            ...kiroAuthHeaders(this.credentials.accessToken),
            'x-amzn-codewhisperer-optout': 'true',
            'amz-sdk-invocation-id': invocationId,
            'amz-sdk-request': 'attempt=1; max=1',
            'x-amzn-kiro-agent-mode': 'vibe',
            'x-amz-user-agent': userAgent,
            'user-agent': userAgent,
          },
          body: JSON.stringify(args.body),
          signal,
          redirect: 'error',
        }),
        REQUEST_HEADER_TIMEOUT,
        signal,
        'response headers',
      );
      if (!response.ok) {
        const text = redactSensitiveText(await response.text().catch(() => ''));
        throw this.httpError(response.status, response.statusText, text, response.headers);
      }
      if (!response.body) throw new Error('Kiro returned an empty response body');

      const state = new KiroStreamState(args.model, args.model.id);
      let started = false;
      const decoder = decodeKiroEventStream(response.body, signal);
      iterator = decoder[Symbol.asyncIterator]();
      let first = true;
      const firstTokenMs =
        this.firstTokenTimeoutMs ??
        resolveFirstTokenTimeout(
          kiroModels.find((model) => model.id === args.model.id)?.firstTokenTimeout,
        );
      while (true) {
        if (args.signal.aborted) throw abortReason(args.signal);
        const next = await withDeadline(
          iterator.next(),
          first ? firstTokenMs : this.idleTimeoutMs,
          signal,
          first ? 'first token' : 'stream idle',
        );
        first = false;
        if (next.done) break;
        const frame = next.value;
        const messageType = frame.headers[':message-type'];
        const key = frame.headers[':event-type'] ?? frame.headers[':exception-type'] ?? '';
        let payload: Record<string, unknown> = {};
        if (frame.payload.length > 0) {
          try {
            payload = JSON.parse(new TextDecoder().decode(frame.payload)) as Record<
              string,
              unknown
            >;
          } catch {
            payload = {};
          }
        }
        if (messageType === 'exception' || messageType === 'error') {
          const data = parseKiroExceptionFrame(key, payload) ?? {
            error: key || 'KiroStreamError',
            kind: 'unknown' as const,
            ...(typeof payload['message'] === 'string' ? { message: payload['message'] } : {}),
          };
          throw streamErrorFromFrame(data, this.id);
        }
        const event = parseKiroEvent(key, payload);
        if (!event || event.type === 'ignored') continue;
        for (const canonical of state.consume(event)) {
          if (!started) {
            started = true;
            yield { type: 'message_start', model: args.model.id };
          }
          args.emitted.value = true;
          yield canonical;
        }
      }
      if (!started) yield { type: 'message_start', model: args.model.id };
      for (const canonical of state.finish()) {
        args.emitted.value = true;
        yield canonical;
      }
    } finally {
      request.abort();
      // Do not wait on a misbehaving body after the request is cancelled.
      void iterator?.return?.().catch(() => undefined);
    }
  }

  private httpError(
    status: number,
    statusText: string,
    body: string,
    headers: Headers,
  ): ProviderError {
    const reason = extractKiroReason(body);
    const message = isTooBigError(status, body)
      ? `Kiro API error: context_length_exceeded (${status} ${body})`
      : `Kiro API error: ${status} ${statusText} ${body}`;
    const kind = isTooBigError(status, body)
      ? 'context_overflow'
      : isNonRetryableBodyError(body)
        ? 'quota_exhausted'
        : isCapacityError(body)
          ? 'overloaded'
          : status === 401 || status === 403
            ? 'auth'
            : status === 429
              ? 'rate_limit'
              : status === 408
                ? 'timeout'
                : status >= 500
                  ? 'server'
                  : 'invalid_request';
    const retryable =
      kind === 'overloaded' ||
      kind === 'server' ||
      kind === 'timeout' ||
      (kind === 'rate_limit' && reason === KIRO_REASON_CODES.USER_REQUEST_RATE_EXCEEDED);
    const retryAfterMs = parseRetryAfterMs(headers);
    return new ProviderError(message, status, retryable, this.id, {
      body: {
        message: body.slice(0, 500),
        raw: body.slice(0, 2000),
        ...(reason ? { code: reason } : {}),
        ...(retryAfterMs !== undefined ? { retryAfterMs } : {}),
      },
      kind,
    });
  }
}

function abortReason(signal: AbortSignal): unknown {
  return signal.reason ?? new DOMException('The operation was aborted', 'AbortError');
}

function abortableDelay(ms: number, signal: AbortSignal): Promise<void> {
  if (signal.aborted) return Promise.reject(abortReason(signal));
  return new Promise((resolve, reject) => {
    const onAbort = () => {
      clearTimeout(timer);
      signal.removeEventListener('abort', onAbort);
      reject(abortReason(signal));
    };
    const timer = setTimeout(() => {
      signal.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    signal.addEventListener('abort', onAbort, { once: true });
  });
}

async function withDeadline<T>(
  promise: Promise<T>,
  ms: number,
  signal: AbortSignal,
  label: string,
): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let onAbort: (() => void) | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<never>((_, reject) => {
        if (ms > 0) {
          timer = setTimeout(() => reject(new Error(`Kiro ${label} timeout`)), ms);
        }
        onAbort = () => reject(abortReason(signal));
        if (signal.aborted) onAbort();
        else signal.addEventListener('abort', onAbort, { once: true });
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
    if (onAbort) signal.removeEventListener('abort', onAbort);
  }
}

export { KiroManagementHttpError, parseKiroEvent };
