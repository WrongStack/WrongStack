import { describe, expect, it } from 'vitest';
import { retryAfterMsFromHeaders } from '../src/error-parse.js';
import { wrapWithHangDetection } from '../src/wire-stream-wrappers.js';

describe('providers Wave 3 regressions (F954, F956)', () => {
  it('never returns Infinity or 0 from retryAfterMsFromHeaders', () => {
    expect(retryAfterMsFromHeaders(new Headers({ 'retry-after': '1e308' }))).toBeUndefined();
    expect(retryAfterMsFromHeaders(new Headers({ 'retry-after': '0.0001' }))).toBe(1);
    expect(retryAfterMsFromHeaders(new Headers({ 'retry-after': '2' }))).toBe(2000);
  });

  it('releases upstream ReadableStream lock on EOF and cancel in wrapWithHangDetection', async () => {
    const src1 = new ReadableStream<Uint8Array>({
      start(c) {
        c.enqueue(new Uint8Array([1, 2]));
        c.close();
      },
    });
    const hang = { providerId: 'p', model: 'm', timeoutMs: 5000 };
    const r = (wrapWithHangDetection(src1, hang) as ReadableStream<Uint8Array>).getReader();
    await r.read();
    await r.read();
    expect(src1.locked).toBe(false);

    const src2 = new ReadableStream<Uint8Array>({
      pull() {
        return new Promise(() => {});
      },
    });
    await (wrapWithHangDetection(src2, hang) as ReadableStream<Uint8Array>).cancel('done');
    expect(src2.locked).toBe(false);
  });
});
