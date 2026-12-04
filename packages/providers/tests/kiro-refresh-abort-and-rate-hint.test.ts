import { crc32 } from 'node:zlib';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { KiroProvider, type KiroProviderCredentials } from '../src/kiro/index.js';

const PROFILE = 'arn:aws:codewhisperer:us-east-1:1:profile/X';
const request = {
  model: 'claude-sonnet-4.5',
  messages: [{ role: 'user', content: [{ type: 'text', text: 'hi' }] }],
} as never;

function emptyStreamFetch(): typeof fetch {
  return Object.assign(async () => new Response(new Uint8Array(0), { status: 200 }), {
    preconnect: () => undefined,
  }) as typeof fetch;
}

async function drain(provider: KiroProvider, signal: AbortSignal): Promise<string[]> {
  const types: string[] = [];
  for await (const event of provider.stream(request, { signal })) types.push(event.type);
  return types;
}

const realSetTimeout = globalThis.setTimeout;
const tick = () => new Promise((resolve) => realSetTimeout(resolve, 0));

afterEach(() => {
  vi.restoreAllMocks();
});

describe('Kiro shared credential refresh (F2750)', () => {
  function gatedProvider() {
    const gate: { release?: () => void; renewSignal?: AbortSignal } = {};
    const provider = new KiroProvider({
      credentials: {
        accessToken: 'oauth-token',
        expiresAt: Date.now() - 1,
        region: 'us-east-1',
        profileArn: PROFILE,
      },
      renewAccount: (signal) =>
        new Promise<KiroProviderCredentials>((resolve, reject) => {
          gate.renewSignal = signal;
          signal.addEventListener('abort', () => reject(signal.reason), { once: true });
          gate.release = () => resolve({ accessToken: 'fresh', expiresAt: Date.now() + 3_600_000 });
        }),
      fetchImpl: emptyStreamFetch(),
    });
    return { provider, gate };
  }

  it("does not fail a joined caller when the refresh's first caller is cancelled", async () => {
    const { provider, gate } = gatedProvider();
    const first = new AbortController();
    const firstRun = drain(provider, first.signal).catch((error: unknown) => error);
    await tick();
    const secondRun = drain(provider, new AbortController().signal);
    await tick();

    first.abort(new DOMException('first caller cancelled', 'AbortError'));
    await expect(firstRun).resolves.toMatchObject({ name: 'AbortError' });
    gate.release?.();

    await expect(secondRun).resolves.toEqual(['message_start', 'message_stop']);
  });

  it('cancels the shared refresh once every joined caller has cancelled', async () => {
    const { provider, gate } = gatedProvider();
    const first = new AbortController();
    const second = new AbortController();
    const runs = [
      drain(provider, first.signal).catch((error: unknown) => error),
      drain(provider, second.signal).catch((error: unknown) => error),
    ];
    await tick();
    first.abort();
    expect(gate.renewSignal?.aborted).toBe(false);
    second.abort();
    expect(gate.renewSignal?.aborted).toBe(true);
    await Promise.all(runs);
  });

  it('starts no refresh for a caller that is already aborted', async () => {
    const { provider, gate } = gatedProvider();
    vi.spyOn(process.stderr, 'write').mockImplementation(() => true);
    const aborted = new AbortController();
    aborted.abort();
    // refreshContextLimit has no abort pre-check of its own.
    await provider.refreshContextLimit('claude-sonnet-4.5', { signal: aborted.signal });
    expect(gate.renewSignal).toBeUndefined();
  });
});

describe('Kiro request-rate retry delay (F2751)', () => {
  async function retryDelays(headers: Record<string, string>): Promise<number[]> {
    const delays: number[] = [];
    const spy = vi.spyOn(globalThis, 'setTimeout').mockImplementation(((
      fn: () => void,
      ms?: number,
    ) => {
      if ((ms ?? 0) >= 1) delays.push(ms as number);
      return realSetTimeout(fn, 0);
    }) as typeof setTimeout);
    let calls = 0;
    const provider = new KiroProvider({
      credentials: { accessToken: 'ksk_test', region: 'us-east-1', profileArn: PROFILE },
      firstTokenTimeoutMs: 0,
      streamIdleTimeoutMs: 0,
      fetchImpl: Object.assign(
        async () => {
          calls++;
          if (calls === 1) {
            return new Response(JSON.stringify({ reason: 'USER_REQUEST_RATE_EXCEEDED' }), {
              status: 429,
              headers,
            });
          }
          return new Response(new Uint8Array(0), { status: 200 });
        },
        { preconnect: () => undefined },
      ) as typeof fetch,
    });
    try {
      await drain(provider, new AbortController().signal);
    } finally {
      spy.mockRestore();
    }
    expect(calls).toBe(2);
    return delays.filter((ms) => ms !== 90_000);
  }

  it('waits the server-advertised window instead of the fallback', async () => {
    expect(await retryDelays({ 'retry-after-ms': '1500' })).toEqual([1500]);
    expect(await retryDelays({ 'retry-after': '2' })).toEqual([2000]);
  });

  it('caps a long advertised window and falls back when none is sent', async () => {
    expect(await retryDelays({ 'retry-after': '120' })).toEqual([10_000]);
    expect(await retryDelays({})).toEqual([10_000]);
  });
});

describe('Kiro stream throttling retry delay (F2752)', () => {
  function frame(headers: Record<string, string>, payload: object): Uint8Array {
    const bytes: number[] = [];
    for (const [name, value] of Object.entries(headers)) {
      const n = new TextEncoder().encode(name);
      const v = new TextEncoder().encode(value);
      bytes.push(n.length, ...n, 7, (v.length >> 8) & 0xff, v.length & 0xff, ...v);
    }
    const head = Uint8Array.from(bytes);
    const body = new TextEncoder().encode(JSON.stringify(payload));
    const total = 12 + head.length + body.length + 4;
    const out = new Uint8Array(total);
    const view = new DataView(out.buffer);
    view.setUint32(0, total);
    view.setUint32(4, head.length);
    view.setUint32(8, crc32(Buffer.from(out.subarray(0, 8))) >>> 0);
    out.set(head, 12);
    out.set(body, 12 + head.length);
    view.setUint32(total - 4, crc32(Buffer.from(out.subarray(0, total - 4))) >>> 0);
    return out;
  }

  async function throttledDelays(payload: object): Promise<number[]> {
    const delays: number[] = [];
    const spy = vi.spyOn(globalThis, 'setTimeout').mockImplementation(((
      fn: () => void,
      ms?: number,
    ) => {
      if ((ms ?? 0) >= 1) delays.push(ms as number);
      return realSetTimeout(fn, 0);
    }) as typeof setTimeout);
    let calls = 0;
    const provider = new KiroProvider({
      credentials: { accessToken: 'ksk_test', region: 'us-east-1', profileArn: PROFILE },
      firstTokenTimeoutMs: 0,
      streamIdleTimeoutMs: 0,
      fetchImpl: Object.assign(
        async () =>
          ++calls === 1
            ? new Response(
                frame(
                  { ':message-type': 'exception', ':exception-type': 'ThrottlingException' },
                  payload,
                ),
                { status: 200 },
              )
            : new Response(new Uint8Array(0), { status: 200 }),
        { preconnect: () => undefined },
      ) as typeof fetch,
    });
    try {
      await drain(provider, new AbortController().signal);
    } finally {
      spy.mockRestore();
    }
    expect(calls).toBe(2);
    return delays.filter((ms) => ms !== 90_000);
  }

  it('waits the delay a ThrottlingException frame states', async () => {
    expect(await throttledDelays({ message: 'slow', retryAfterMilliseconds: 3000 })).toEqual([
      3000,
    ]);
  });

  it('caps the stated delay and backs off when none is stated', async () => {
    expect(await throttledDelays({ message: 'slow', retryAfterMilliseconds: 600_000 })).toEqual([
      10_000,
    ]);
    expect(await throttledDelays({ message: 'slow' })).toEqual([1000]);
  });
});
