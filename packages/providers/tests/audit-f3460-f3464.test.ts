import { EventEmitter } from 'node:events';
import { Readable } from 'node:stream';
import { describe, expect, it } from 'vitest';
import { parseKiroEventByShape } from '../src/kiro/event-parser.js';
import { decodeKiroEventStream } from '../src/kiro/event-stream.js';
import { KiroProvider } from '../src/kiro/index.js';
import { OpenAICompatibleProvider } from '../src/openai-compatible.js';
import { wrapWithHangDetection } from '../src/wire-stream-wrappers.js';

function crc32(bytes: Uint8Array): number {
  let c = 0xffffffff;
  for (const b of bytes) {
    c ^= b;
    for (let i = 0; i < 8; i++) c = (c >>> 1) ^ (c & 1 ? 0xedb88320 : 0);
  }
  return (c ^ 0xffffffff) >>> 0;
}

describe('Round 7 providers audit regressions (F3460-F3464)', () => {
  it('does not retry non-refreshable HTTP 403 in KiroProvider (F3460)', async () => {
    let calls = 0;
    const fetchImpl = (async () => {
      calls++;
      return new Response(JSON.stringify({ message: 'Forbidden' }), {
        status: 403,
        statusText: 'Forbidden',
      });
    }) as typeof globalThis.fetch;

    const p = new KiroProvider({
      credentials: {
        accessToken: 'ksk_test',
        profileArn: 'arn:aws:codewhisperer:us-east-1:123:profile/abc',
        authMethod: 'apikey',
      },
      fetchImpl,
    });

    await expect(
      (async () => {
        for await (const _ of p.stream(
          { model: 'claude-sonnet-4', messages: [{ role: 'user', content: 'hi' }] },
          { signal: new AbortController().signal },
        )) {
          // consume
        }
      })(),
    ).rejects.toThrow();
    expect(calls).toBe(1);
  });

  it('closes wrapped legacy Node readable cleanly on close event (F3461)', async () => {
    const legacy = Object.assign(new EventEmitter(), {
      readable: true,
      read: () => null,
      setEncoding() {
        return this;
      },
      pause() {
        return this;
      },
      resume() {
        return this;
      },
      isPaused: () => false,
      pipe<T>(dest: T) {
        return dest;
      },
      unpipe() {
        return this;
      },
      unshift() {},
      wrap() {
        return this;
      },
    }) as unknown as NodeJS.ReadableStream;

    const wrapped = wrapWithHangDetection(legacy, {
      providerId: 'p',
      model: 'm',
      timeoutMs: 200,
    });
    const timer = setTimeout(() => {
      (legacy as unknown as EventEmitter).emit('close');
    }, 10);
    try {
      for await (const _ of wrapped as AsyncIterable<unknown>) {
        // consume
      }
    } finally {
      clearTimeout(timer);
    }
  });

  it('aborts decodeKiroEventStream during frame-body reads before yielding (F3462)', async () => {
    const frame = new Uint8Array(16);
    const dv = new DataView(frame.buffer);
    dv.setUint32(0, 16);
    dv.setUint32(4, 0);
    dv.setUint32(8, crc32(frame.subarray(0, 8)));
    dv.setUint32(12, crc32(frame.subarray(0, 12)));

    const ac = new AbortController();
    let step = 0;
    const stream = new Readable({
      read() {
        if (step === 0) {
          step++;
          this.push(frame.subarray(0, 12));
          setImmediate(() => {
            ac.abort(new Error('USER_ABORT'));
            this.push(frame.subarray(12, 16));
            this.push(null);
          });
        }
      },
    });

    let yielded = false;
    await expect(
      (async () => {
        for await (const _ of decodeKiroEventStream(stream, ac.signal)) {
          yielded = true;
        }
      })(),
    ).rejects.toThrow('USER_ABORT');
    expect(yielded).toBe(false);
  });

  it('ignores non-string content in parseKiroEventByShape (F3463)', () => {
    expect(parseKiroEventByShape({ content: { nested: true } })).toBeNull();
    expect(parseKiroEventByShape({ content: 'hello' })).toEqual({
      type: 'content',
      data: 'hello',
    });
  });

  it('uses definitionId in suppressEffortForGatewayTools for aliased providers (F3464)', async () => {
    let sentBody: Record<string, unknown> | undefined;
    const fetchImpl = (async (_url: unknown, init?: RequestInit) => {
      if (typeof init?.body === 'string') {
        sentBody = JSON.parse(init.body) as Record<string, unknown>;
      }
      return new Response('data: [DONE]\n\n', {
        status: 200,
        headers: { 'content-type': 'text/event-stream' },
      });
    }) as typeof globalThis.fetch;

    const p = new OpenAICompatibleProvider({
      id: 'my-glm-account',
      definitionId: 'zai',
      apiKey: 'k',
      baseUrl: 'https://example.com/v1',
      quirks: { suppressEffortWithTools: true },
      fetchImpl,
    });

    for await (const _ of p.stream(
      {
        model: 'glm-5',
        messages: [{ role: 'user', content: 'hi' }],
        tools: [{ name: 't', description: 'd', parameters: { type: 'object', properties: {} } }],
        reasoning: { enabled: true, effort: 'high' },
      } as never,
      { signal: new AbortController().signal },
    )) {
      // consume
    }
    expect(sentBody?.reasoning_effort).toBe('high');
  });
});
