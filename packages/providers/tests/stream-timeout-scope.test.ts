import { afterEach, describe, expect, it } from 'vitest';
import {
  resetStreamTimeoutDefaults,
  setStreamTimeoutDefaults,
  streamTimeoutDefaults,
  withStreamTimeouts,
} from '../src/stream-timeouts.js';

describe('withStreamTimeouts', () => {
  afterEach(() => resetStreamTimeoutDefaults());

  it('applies a role override only while its provider is constructed', () => {
    setStreamTimeoutDefaults({ hangTimeoutMs: 90_000, headersTimeoutMs: 80_000 });
    const inside = withStreamTimeouts({ hangTimeoutMs: 5_000 }, () => streamTimeoutDefaults());
    expect(inside).toEqual({ hangTimeoutMs: 5_000, headersTimeoutMs: 80_000 });
    expect(streamTimeoutDefaults()).toEqual({ hangTimeoutMs: 90_000, headersTimeoutMs: 80_000 });
  });

  it('restores the host values when construction throws', () => {
    expect(() =>
      withStreamTimeouts({ hangTimeoutMs: 1 }, () => {
        throw new Error('no key');
      }),
    ).toThrow('no key');
    expect(streamTimeoutDefaults().hangTimeoutMs).toBe(60_000);
  });
});
