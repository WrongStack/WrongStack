import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { pruneSessionFiles } from '../src/storage/session-store/prune-helpers.js';

const tempDirs: string[] = [];
afterEach(async () => {
  while (tempDirs.length > 0) {
    const d = tempDirs.pop();
    if (d) await fs.rm(d, { recursive: true, force: true }).catch(() => {});
  }
});

describe('Wave 15E core regressions (F1293)', () => {
  it('F1293: pruneSessionFiles returns 0 without deleting sessions when maxAgeDays is NaN', async () => {
    const base = await fs.mkdtemp(path.join(os.tmpdir(), 'w15e-f1293-'));
    tempDirs.push(base);
    const shard = path.join(base, '2026-01-01');
    await fs.mkdir(shard, { recursive: true });
    await fs.writeFile(path.join(shard, 'sess_fresh.jsonl'), '{}\n', 'utf8');

    const deleted: string[] = [];
    const count = await pruneSessionFiles(base, Number.NaN, async (id) => {
      deleted.push(id);
    });
    expect(count).toBe(0);
    expect(deleted).toEqual([]);
  });
});
