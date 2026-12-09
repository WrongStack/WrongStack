import { mkdtempSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { HQ_VAULT_AUDIT_FILE, HqVaultFileIO } from '../src/vault/store-model.js';

/**
 * The audit tail read starts at `size - tailBytes`, an arbitrary byte offset.
 * When that offset lands exactly on a record boundary the first line is
 * COMPLETE, so it must not be discarded as "a partial first line" — doing so
 * silently dropped the oldest entry the caller asked for.
 */
describe('HqVaultFileIO.readAudit tail boundary', () => {
  const LIMIT = 200; // tailBytes = max(64 KiB, LIMIT*512) = 102400
  const TAIL_BYTES = Math.max(64 * 1024, LIMIT * 512);

  function record(index: number, size: number): string {
    const head = JSON.stringify({
      at: `2026-01-01T00:00:${String(index % 60).padStart(2, '0')}.000Z`,
      kind: 'fetch',
      actor: 'dev',
      detail: '',
    });
    // After the replace the JSON is head.length - 2 + (2 + pad) bytes.
    const pad = size - 1 - head.length;
    const json = head.replace('"detail":""', `"detail":"${'d'.repeat(pad)}"`);
    expect(Buffer.byteLength(`${json}\n`, 'utf8')).toBe(size);
    return json;
  }

  async function readWindow(recordSize: number, count: number) {
    const dir = mkdtempSync(join(tmpdir(), 'ws-hq-audit-tail-'));
    try {
      const lines = Array.from({ length: count }, (_, i) => record(i, recordSize));
      const auditPath = join(dir, HQ_VAULT_AUDIT_FILE);
      writeFileSync(auditPath, `${lines.join('\n')}\n`, 'utf8');
      const size = statSync(auditPath).size;
      const start = Math.max(0, size - TAIL_BYTES);
      const entries = await new HqVaultFileIO(dir).readAudit(LIMIT);
      return { start, entries };
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }

  it('returns the oldest complete record when the window starts on a boundary', async () => {
    const R = 4096; // TAIL_BYTES is a multiple of R, so `start` is a boundary
    const { start, entries } = await readWindow(R, 60);
    expect(start % R).toBe(0);
    const expected = (60 * R - start) / R; // complete records in the window
    expect(expected).toBeLessThan(LIMIT); // the limit must not mask the drop
    expect(entries).toHaveLength(expected);
  });

  it('still drops a partial first line when the window starts mid-record', async () => {
    const R = 3000; // TAIL_BYTES % R !== 0, so `start` lands inside a record
    const { start, entries } = await readWindow(R, 60);
    expect(start % R).not.toBe(0);
    const partial = R - (start % R); // bytes of the torn first line
    expect(entries).toHaveLength((TAIL_BYTES - partial) / R);
    // Nothing torn survives: every entry parsed as a complete record.
    for (const entry of entries) {
      expect(typeof entry.at).toBe('string');
      expect(typeof entry.kind).toBe('string');
    }
  });
});
