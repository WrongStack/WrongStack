import { LoomError } from '../errors.js';
import type { HttpClient, HttpRequest, HttpResponse } from '../ports.js';

const BODY_CAP = 1024 * 1024;

/**
 * fetch-based client for `http` nodes. Redirects are not followed (a redirect
 * could leave the node's allowHosts), and the body is capped. `assertPublic`
 * rejects loopback/private/link-local hosts unless the node allows them; the
 * host binds it to the shared SSRF guard.
 */
export class FetchHttpClient implements HttpClient {
  constructor(private readonly assertPublic: (hostname: string) => Promise<void>) {}

  async request(req: HttpRequest): Promise<HttpResponse> {
    if (req.signal.aborted) throw new LoomError('cancelled', 'Cancelled');
    const url = new URL(req.url);
    if (!req.allowPrivate) await this.assertPublic(url.hostname);
    if (!Number.isFinite(req.timeoutMs) || req.timeoutMs <= 0) {
      throw new LoomError('validation', 'HTTP request timeoutMs must be a positive finite number.');
    }
    const timeout = AbortSignal.timeout(Math.min(2_147_483_647, Math.floor(req.timeoutMs)));
    const signal = AbortSignal.any([req.signal, timeout]);
    try {
      const res = await fetch(url, {
        method: req.method,
        headers: req.headers,
        ...(req.body !== undefined ? { body: req.body } : {}),
        redirect: 'manual',
        signal,
      });
      const headers: Record<string, string> = {};
      res.headers.forEach((value, key) => {
        headers[key] = value;
      });
      // The body can stall or break after the headers: same errors as above it.
      return { status: res.status, headers, ...(await readBody(res)) };
    } catch (err) {
      if (req.signal.aborted) throw new LoomError('cancelled', 'Cancelled');
      if (timeout.aborted)
        throw new LoomError('node-failed', `HTTP request timed out after ${req.timeoutMs} ms`);
      throw new LoomError('node-failed', `HTTP request failed: ${(err as Error).message}`);
    }
  }
}

async function readBody(res: Response): Promise<{ body: string; truncated: boolean }> {
  const reader = res.body?.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  let truncated = false;
  if (reader) {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (size + value.byteLength > BODY_CAP) {
        chunks.push(value.subarray(0, BODY_CAP - size));
        truncated = true;
        await reader.cancel();
        break;
      }
      chunks.push(value);
      size += value.byteLength;
    }
  }
  return { body: new TextDecoder().decode(Buffer.concat(chunks)), truncated };
}
