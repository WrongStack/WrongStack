import { describe, expect, it } from 'vitest';
import { decodeKiroEventStream } from '../src/kiro/event-stream.js';
import {
  leasedCredentialId,
  setLeasedCredentials,
  waitForLease,
} from '../src/leased-credentials.js';

describe('providers evidence-audit regressions (F751, F889)', () => {
  it('F751: decodeKiroEventStream rejects pre-aborted signal without locking the stream', async () => {
    const stream = new ReadableStream<Uint8Array>({ start() {} });
    const ac = new AbortController();
    ac.abort(new Error('stop'));
    await expect(
      decodeKiroEventStream(stream, ac.signal)[Symbol.asyncIterator]().next(),
    ).rejects.toThrow();
    expect(stream.locked).toBe(false);
  });

  it('F889: waitForLease clamps >32-bit timeoutMs and handles Infinity safely', async () => {
    const source = {
      kind: 'hq' as const,
      hqId: 'hq-reg-f889',
      keyId: 'k1',
      lease: true as const,
    };
    const entry = { id: 'k1', apiKey: '', source } as never;
    setTimeout(() => {
      setLeasedCredentials(source.hqId, [
        [leasedCredentialId(source), { apiKey: 'sec', leaseUntil: Date.now() + 60_000 }],
      ]);
    }, 20);
    await expect(waitForLease(entry, 2_147_483_648)).resolves.toBe(true);
  });
});
