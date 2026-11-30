import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { describe, expect, it } from 'vitest';
import { HqTimeseriesStore, scopeTimeseriesSamples } from '../src/persistence/timeseries-store.js';

describe('HqTimeseriesStore non-finite bucketMs and signal guards (F1848)', () => {
  it('falls back to valid defaults on bucketMs<=0/NaN and ignores NaN signal deltas', async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'hq-ts-nan-'));
    try {
      const store = new HqTimeseriesStore({
        dataDir: dir,
        bucketMs: 0,
        maxBuckets: Number.NaN,
      });
      store.record({ ts: 300_000, costUsd: 2.0, inputTokens: 50 });
      store.record({ ts: 300_000, costUsd: Number.NaN, inputTokens: Number.POSITIVE_INFINITY });
      store.record({ ts: Number.NaN, costUsd: 99 });

      const samples = await store.read();
      expect(samples).toHaveLength(1);
      expect(samples[0]?.ts).toBe(300_000);
      expect(samples[0]?.costUsd).toBe(2.0);
      expect(samples[0]?.inputTokens).toBe(50);
    } finally {
      await fs.rm(dir, { recursive: true, force: true });
    }
  });

  it('ignores non-finite usage deltas in scoped breakdowns', async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'hq-ts-scoped-nan-'));
    try {
      const store = new HqTimeseriesStore({ dataDir: dir, bucketMs: 1_000 });
      store.record({ ts: 1_000, costUsd: 2, inputTokens: 10, projectId: 'p', model: 'm' });
      store.record({ ts: 1_000, costUsd: 0.5, inputTokens: 5, projectId: 'p', model: 'm' });
      // A client can send 1e999; JSON.parse produces Infinity at the boundary.
      const overflow: number = JSON.parse('{"costUsd":1e999}').costUsd;
      store.record({
        ts: 1_000,
        costUsd: overflow,
        inputTokens: Number.POSITIVE_INFINITY,
        projectId: 'p',
        model: 'm',
      });
      store.record({ ts: Number.NaN, costUsd: 99, projectId: 'p' });

      const samples = await store.read();
      expect(samples).toHaveLength(1);
      expect(samples[0]?.costUsd).toBe(2.5);
      const scoped = scopeTimeseriesSamples(samples, { projectId: 'p' });
      expect(scoped[0]?.costUsd).toBe(2.5);
      expect(scoped[0]?.inputTokens).toBe(15);
    } finally {
      await fs.rm(dir, { recursive: true, force: true });
    }
  });
});
