import { PassThrough } from 'node:stream';
import { describe, expect, it } from 'vitest';
import { decodeKiroEventStream, decodeKiroHeaders } from '../src/kiro/event-stream.js';

describe('Kiro event-stream abort and header bounds regressions', () => {
  it('rejects promptly when AbortSignal aborts a Node ReadableStream', async () => {
    const stream = new PassThrough();
    const ac = new AbortController();
    ac.abort(new Error('stop'));

    const iter = decodeKiroEventStream(stream, ac.signal)[Symbol.asyncIterator]();
    await expect(
      Promise.race([
        iter.next(),
        new Promise((_, reject) => setTimeout(() => reject(new Error('hung')), 200)),
      ]),
    ).rejects.toThrow('stop');
    stream.destroy();
  });

  it('rejects truncated header names, string values, and UUIDs instead of clamping', () => {
    expect(() => decodeKiroHeaders(new Uint8Array([1, 0x61, 7, 0, 10, 0x68, 0x69]))).toThrow(
      /Truncated/,
    );
    expect(() => decodeKiroHeaders(new Uint8Array([5, 0x61, 0x62]))).toThrow(/Truncated/);
    expect(() => decodeKiroHeaders(new Uint8Array([1, 0x61, 9, 1, 2, 3]))).toThrow(/Truncated/);
  });
});
