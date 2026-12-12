import { existsSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { withFileLock } from '../src/atomic-write.js';

describe('withFileLock stale lock immediate retry with timeoutMs: 0 (F3170)', () => {
  it('acquires immediately after breaking a stale lock even when timeoutMs is 0, while still timing out on a live lock', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'persist-stale-lock-'));
    const target = join(dir, 'state.json');
    const lockPath = join(dir, '.state.json.lock');
    try {
      writeFileSync(lockPath, '999999:stale');
      const past = new Date(Date.now() - 60_000);
      utimesSync(lockPath, past, past);

      const res = await withFileLock(target, async () => 'acquired', {
        timeoutMs: 0,
        staleMs: 1_000,
      });
      expect(res).toBe('acquired');
      expect(existsSync(lockPath)).toBe(false);

      // Fresh lock still times out immediately and is preserved.
      writeFileSync(lockPath, '999999:live');
      await expect(
        withFileLock(target, async () => 'nope', { timeoutMs: 0, staleMs: 60_000 }),
      ).rejects.toThrow(/Timed out waiting for file lock/i);
      expect(existsSync(lockPath)).toBe(true);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
