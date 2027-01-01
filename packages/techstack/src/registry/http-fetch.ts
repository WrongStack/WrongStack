/** Shared dependency-service HTTP transport with cancellation and bounded retry. */

import type { IncomingHttpHeaders, IncomingMessage, RequestOptions } from 'node:http';
import { get as httpGet, request as httpRequest } from 'node:http';
import { get as httpsGet, request as httpsRequest } from 'node:https';
import type { Readable } from 'node:stream';
import { createBrotliDecompress, createGunzip, createInflate } from 'node:zlib';

export interface HttpResponse {
  readonly statusCode: number;
  readonly headers: IncomingHttpHeaders;
  readonly body: string;
}

export interface HttpRequestOptions {
  readonly hostname: string;
  /**
   * Non-default port. Omit for the registries this client normally talks to
   * (443 / 80). Required to reach anything local: the `isHttp` branch below
   * switches to plain HTTP for localhost, but a local server is never on port
   * 80, so without this the localhost path could not be used at all.
   */
  readonly port?: number | undefined;
  readonly path: string;
  readonly method?: 'GET' | 'POST' | undefined;
  readonly headers?: Readonly<Record<string, string>> | undefined;
  readonly body?: string | undefined;
  readonly signal?: AbortSignal | undefined;
  readonly timeoutMs?: number | undefined;
  readonly maxAttempts?: number | undefined;
  readonly baseBackoffMs?: number | undefined;
  /** Hard cap on the response body length; default 64 MiB. Guards against a
   * misbehaving or hostile registry streaming an unbounded body into memory. */
  readonly maxBodyBytes?: number | undefined;
}

/** Default response-body ceiling. Registry metadata for popular packages can be
 * several MB, so the cap is generous while still bounding host memory. */
const DEFAULT_MAX_BODY_BYTES = 64 * 1024 * 1024;

export function retryAfterMs(headers: IncomingHttpHeaders, now = Date.now()): number | undefined {
  const value = Array.isArray(headers['retry-after'])
    ? headers['retry-after'][0]
    : headers['retry-after'];
  const trimmed = value?.trim();
  if (!trimmed) return undefined;
  const seconds = Number(trimmed);
  if (Number.isFinite(seconds) && seconds >= 0) {
    const ms = seconds * 1_000;
    return Number.isFinite(ms) ? ms : undefined;
  }
  if (!Number.isFinite(now)) return undefined;
  const date = Date.parse(trimmed);
  return Number.isFinite(date) ? Math.max(0, date - now) : undefined;
}

const MAX_TIMER_DELAY_MS = 2_147_483_647;

function delay(ms: number, signal?: AbortSignal): Promise<void> {
  if (signal?.aborted) return Promise.reject(new DOMException('Request aborted', 'AbortError'));
  return new Promise((resolve, reject) => {
    let remaining = ms;
    let timer: ReturnType<typeof setTimeout>;
    const onAbort = () => {
      clearTimeout(timer);
      reject(new DOMException('Request aborted', 'AbortError'));
    };
    // Node clamps a larger setTimeout to 1ms, which would retry before Retry-After.
    const schedule = (): void => {
      const chunk = Number.isFinite(remaining)
        ? Math.min(remaining, MAX_TIMER_DELAY_MS)
        : remaining;
      timer = setTimeout(() => {
        remaining -= chunk;
        if (remaining > 0) {
          schedule();
          return;
        }
        // Remove the abort listener on normal completion, not only via { once }.
        signal?.removeEventListener('abort', onAbort);
        resolve();
      }, chunk);
    };
    schedule();
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

export function _delayForTesting(ms: number, signal?: AbortSignal): Promise<void> {
  return delay(ms, signal);
}

/**
 * The body without its Content-Encoding. Some registries compress whatever the
 * client accepts: NuGet's `registration5-gz-semver2` always answers in gzip.
 */
function decodedBody(response: IncomingMessage): Readable {
  // A revalidation (304) repeats the header without a body; there is nothing to decode.
  const empty = response.statusCode === 304 || response.headers?.['content-length'] === '0';
  if (empty) return response;
  switch (String(response.headers?.['content-encoding'] ?? '').toLowerCase()) {
    case 'gzip':
    case 'x-gzip':
      return response.pipe(createGunzip());
    case 'deflate':
      return response.pipe(createInflate());
    case 'br':
      return response.pipe(createBrotliDecompress());
    default:
      return response;
  }
}

function requestOnce(options: HttpRequestOptions): Promise<HttpResponse> {
  return new Promise((resolve, reject) => {
    const method = options.method ?? 'GET';
    const requestOptions: RequestOptions = {
      hostname: options.hostname,
      ...(options.port !== undefined ? { port: options.port } : {}),
      path: options.path,
      method,
      headers: options.headers,
      signal: options.signal,
      timeout: options.timeoutMs ?? 15_000,
    };
    const isHttp = options.hostname === 'localhost' || options.hostname === '127.0.0.1';
    const maxBodyBytes = options.maxBodyBytes ?? DEFAULT_MAX_BODY_BYTES;
    const callback = (response: IncomingMessage): void => {
      let body = '';
      let bodyBytes = 0;
      const stream = decodedBody(response);
      stream.setEncoding?.('utf8');
      // After headers arrive, socket failures belong to the response stream.
      // Reject the attempt so the retry loop owns them instead of EventEmitter.
      response.on('error', reject);
      if (stream !== response) stream.on('error', reject);
      stream.on('data', (chunk: string | Buffer) => {
        body += chunk.toString();
        bodyBytes += Buffer.byteLength(chunk);
        if (bodyBytes > maxBodyBytes) {
          // Stop reading and fail loudly rather than growing the buffer without
          // bound (also defeats a slow-drip stream that never trips the idle
          // timeout). destroy() ends the socket; the retry loop treats it as a
          // transport error.
          response.destroy();
          if (stream !== response) stream.destroy();
          reject(
            new Error(
              `Response body exceeded ${maxBodyBytes} bytes for ${options.hostname}${options.path}`,
            ),
          );
        }
      });
      stream.on('end', () =>
        resolve({
          statusCode: response.statusCode ?? 0,
          headers: response.headers,
          body,
        }),
      );
    };
    const request =
      method === 'GET'
        ? (isHttp ? httpGet : httpsGet)(requestOptions, callback)
        : (isHttp ? httpRequest : httpsRequest)(requestOptions, callback);
    request.on('error', reject);
    request.on('timeout', () => {
      request.destroy();
      reject(new Error(`Request timeout for ${options.hostname}${options.path}`));
    });
    if (options.body) request.write(options.body);
    request.end();
  });
}

export async function requestWithRetry(options: HttpRequestOptions): Promise<HttpResponse> {
  // A malformed attempt count must fall back to the default: NaN makes the loop
  // condition false, so the request would fail without ever being attempted.
  const maxAttempts =
    typeof options.maxAttempts === 'number' && Number.isFinite(options.maxAttempts)
      ? Math.max(1, Math.floor(options.maxAttempts))
      : 3;
  let lastError: Error | undefined;
  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    try {
      const response = await requestOnce(options);
      // Cancellation can win the handoff even after the response stream ends.
      options.signal?.throwIfAborted();
      const retryable = response.statusCode === 429 || response.statusCode >= 500;
      if (!retryable || attempt === maxAttempts - 1) return response;
      const serverDelay = retryAfterMs(response.headers);
      const exponential = (options.baseBackoffMs ?? 1_000) * 2 ** attempt;
      await delay(serverDelay ?? exponential, options.signal);
    } catch (error) {
      if (options.signal?.aborted || (error instanceof DOMException && error.name === 'AbortError'))
        throw error;
      lastError = error instanceof Error ? error : new Error(String(error));
      if (attempt < maxAttempts - 1) {
        await delay((options.baseBackoffMs ?? 1_000) * 2 ** attempt, options.signal);
      }
    }
  }
  throw lastError ?? new Error(`Request failed for ${options.hostname}${options.path}`);
}

export function parseJsonResponse<T>(response: HttpResponse, source: string): T {
  try {
    return JSON.parse(response.body) as T;
  } catch {
    throw new Error(`Invalid JSON response from ${source}`);
  }
}
