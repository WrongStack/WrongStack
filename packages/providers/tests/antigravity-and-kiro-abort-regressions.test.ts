import { describe, expect, it } from 'vitest';
import { AntigravityProvider } from '../src/google-antigravity.js';
import { decodeKiroEventStream } from '../src/kiro/event-stream.js';

function deferred<T>() {
  let resolve!: (v: T) => void;
  let reject!: (e: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function fakeStreamResponse() {
  const sse =
    'data: {"response":{"candidates":[{"content":{"role":"model","parts":[{"text":"ok"}]},"finishReason":"STOP"}],"usageMetadata":{"promptTokenCount":1,"candidatesTokenCount":1}}}\n\n';
  return new Response(sse, { status: 200, headers: { 'Content-Type': 'text/event-stream' } });
}

describe('providers Antigravity & Kiro abort/refresh regressions', () => {
  const req = { model: 'gemini-2.5-flash', messages: [{ role: 'user', content: 'hi' }] } as never;

  it('F51: AntigravityProvider preserves existing refreshToken when Google refresh omits refresh_token', async () => {
    const persisted: Array<{ refreshToken: string }> = [];
    const provider = new AntigravityProvider({
      credentials: {
        accessToken: 'stale',
        refreshToken: 'reg-f51-refresh',
        expiresAt: Date.now() - 10_000,
        project: 'proj-1',
      },
      refreshFn: async () => ({
        access: 'fresh-access',
        expires: Date.now() + 3_600_000,
        refresh: undefined,
      }),
      onRefresh: (payload) => persisted.push(payload),
      fetchImpl: (async () => fakeStreamResponse()) as typeof fetch,
    });

    await provider.complete(req, { signal: new AbortController().signal });
    expect(persisted[0]?.refreshToken).toBe('reg-f51-refresh');
  });

  it('F52: decodeKiroEventStream throws AbortError instead of clean EOF when AbortSignal fires', async () => {
    const pending = new ReadableStream<Uint8Array>({
      pull: () => new Promise<void>(() => {}),
    });
    const ac = new AbortController();
    const iter = decodeKiroEventStream(pending, ac.signal)[Symbol.asyncIterator]();
    const nextP = iter.next();
    ac.abort(new DOMException('user cancelled', 'AbortError'));
    await expect(nextP).rejects.toMatchObject({ name: 'AbortError' });
  });

  it('F53: AntigravityProvider.ensureProject isolates per-caller AbortSignal across concurrent callers', async () => {
    const gate = deferred<Response>();
    let bootstrapCalls = 0;
    const fetchImpl: typeof fetch = async (input, init) => {
      if (String(input).includes('loadCodeAssist')) {
        bootstrapCalls++;
        return new Promise<Response>((resolve, reject) => {
          init?.signal?.addEventListener('abort', () => reject(init.signal?.reason));
          void gate.promise.then(resolve, reject);
        });
      }
      return fakeStreamResponse();
    };

    const provider = new AntigravityProvider({
      credentials: { accessToken: 'tok' },
      fetchImpl,
    });
    const c1 = new AbortController();
    const c2 = new AbortController();
    const p1 = provider.complete(req, { signal: c1.signal });
    const p2 = provider.complete(req, { signal: c2.signal });
    for (let i = 0; i < 6; i++) await Promise.resolve();

    c1.abort(new DOMException('caller 1 cancelled', 'AbortError'));
    gate.resolve(Response.json({ cloudaicompanionProject: 'proj-1' }));

    const [r1, r2] = await Promise.allSettled([p1, p2]);
    expect(r1.status).toBe('rejected');
    expect(r2.status).toBe('fulfilled');
    expect(bootstrapCalls).toBe(1);
  });
});
