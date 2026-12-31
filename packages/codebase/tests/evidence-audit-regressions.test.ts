import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { pageRank } from '../src/graph-rank.js';
import { callInline } from '../src/index-inline.js';

describe('codebase evidence-audit regressions (F843, F845)', () => {
  it('F843: pageRank normalizes non-finite restart and iterations to finite defaults', () => {
    const graph = {
      size: 2,
      offsets: new Uint32Array([0, 1, 2]),
      neighbours: new Uint32Array([1, 0]),
      weights: new Float32Array([1, 1]),
    } as never;
    const res = pageRank(graph, { restart: Number.NaN, iterations: Number.POSITIVE_INFINITY });
    expect(Number.isFinite(res[0])).toBe(true);
    expect(res[0]).toBeGreaterThan(0);
    expect(Number.isFinite(res[1])).toBe(true);
    expect(res[1]).toBeGreaterThan(0);
  });

  it('F845: callInline rejects immediately when AbortSignal is already aborted', async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'codebase-f845-'));
    try {
      const ac = new AbortController();
      ac.abort(new Error('cancelled'));
      await expect(
        callInline(
          'stats',
          { projectRoot: dir, indexDir: dir },
          { timeoutMs: 5_000, signal: ac.signal },
          false,
        ),
      ).rejects.toThrow('cancelled');
    } finally {
      await fs.rm(dir, { recursive: true, force: true });
    }
  });
});
