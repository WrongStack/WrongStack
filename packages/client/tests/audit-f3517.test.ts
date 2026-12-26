import { describe, expect, it } from 'vitest';
import { createHttpClient } from '../src/http.js';

describe('Round 10 client audit regression (F3517)', () => {
  it('classifies unserializable request body as non-retryable protocol/serialize error', async () => {
    const http = createHttpClient({
      url: 'http://127.0.0.1:1',
      fetch: async () => new Response('{}'),
    });
    const body: Record<string, unknown> = {};
    body.self = body;

    let err: { kind?: string; code?: string; retryable?: boolean } | undefined;
    try {
      await http.messageSession('s1', body as never);
    } catch (e) {
      err = e as never;
    }
    expect(err?.kind).toBe('protocol');
    expect(err?.code).toBe('serialize');
    expect(err?.retryable).toBe(false);
  });
});
