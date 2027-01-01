import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { ChroniclePartitionRangeCache } from '../src/partition-range-cache.js';
import { parseArgs } from '../src/project-server-options.js';

describe('Wave 5 chronicle regressions (F995, F997)', () => {
  it('F995: parseArgs falls back on fractional (0, 1) --max-events and --max-bytes', () => {
    const res = parseArgs([
      '--project-root',
      '/p',
      '--global-root',
      '/g',
      '--project-id',
      'id',
      '--project-dir',
      '/d',
      '--workspace-id',
      'w',
      '--max-events',
      '0.5',
      '--max-bytes',
      '0.9',
    ]);
    expect(res.maxEvents).toBeGreaterThan(0);
    expect(res.maxBytes).toBeGreaterThan(0);
  });

  it('F997: ChroniclePartitionRangeCache does not resurrect pruned entries on flush before load', async () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'ws-f997-test-'));
    try {
      const oldFile = path.join(dir, 'old.jsonl');
      const keepFile = path.join(dir, 'keep.jsonl');
      writeFileSync(
        path.join(dir, 'range-cache.json'),
        JSON.stringify({
          version: 1,
          entries: {
            'old.jsonl': {
              size: 10,
              empty: false,
              minOccurredAt: '2026-01-01T00:00:00.000Z',
              maxOccurredAt: '2026-01-01T00:00:00.000Z',
            },
          },
        }),
      );
      const cache = new ChroniclePartitionRangeCache(dir);
      cache.set(keepFile, { size: 5, empty: true });
      cache.prune([keepFile]);
      await cache.flush();
      expect(await cache.get(oldFile, 10)).toBeUndefined();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
