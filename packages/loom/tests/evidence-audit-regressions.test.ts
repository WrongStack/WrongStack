import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { childLimits } from '../src/engine/run-budget.js';
import { LoomError } from '../src/errors.js';
import { RunStore } from '../src/journal/run-store.js';
import { FetchHttpClient } from '../src/shell/http-client.js';
import { FileShellRunner } from '../src/shell/shell-runner.js';
import { LoomScheduler } from '../src/triggers/scheduler.js';

describe('loom evidence-audit regressions (F892, F893, F894, F895, F899)', () => {
  it('F892: FileShellRunner clamps >32-bit timeoutMs instead of timing out in 1ms', async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'loom-f892-'));
    try {
      const runner = new FileShellRunner(() => ({
        bin: process.execPath,
        args: ['-e', 'setTimeout(() => console.log("ok"), 30)'],
      }));
      const res = await runner.run({
        command: 'echo ok',
        cwd: dir,
        env: {},
        timeoutMs: 2_147_483_648,
        signal: new AbortController().signal,
        outputFile: path.join(dir, 'out.txt'),
      });
      expect(res.timedOut).toBe(false);
      expect(res.exitCode).toBe(0);
    } finally {
      await fs.rm(dir, { recursive: true, force: true });
    }
  });

  it('F893: FetchHttpClient rejects pre-aborted signal before assertPublic and validates timeoutMs', async () => {
    let ssrfChecks = 0;
    const client = new FetchHttpClient(async () => {
      ssrfChecks++;
    });
    const ac = new AbortController();
    ac.abort();
    await expect(
      client.request({
        url: 'https://example.test',
        method: 'GET',
        headers: {},
        allowPrivate: false,
        timeoutMs: 1_000,
        signal: ac.signal,
      }),
    ).rejects.toMatchObject({ kind: 'cancelled' });
    expect(ssrfChecks).toBe(0);

    await expect(
      client.request({
        url: 'https://example.test',
        method: 'GET',
        headers: {},
        allowPrivate: true,
        timeoutMs: Number.NaN,
        signal: new AbortController().signal,
      }),
    ).rejects.toMatchObject({ kind: 'validation' });
  });

  it('F894: RunStore.prunePlan keeps all runs when before or keep is non-finite', async () => {
    const nowIso = new Date().toISOString();
    const store = Object.create(RunStore.prototype) as RunStore;
    Object.assign(store as unknown as Record<string, unknown>, {
      list: async () => [
        { runId: 'r1', status: 'succeeded', updatedAt: nowIso },
        { runId: 'r2', status: 'succeeded', updatedAt: nowIso },
      ],
      active: () => false,
      live: async () => false,
      hasActiveAncestor: async () => false,
    });
    expect((await store.prunePlan({ before: Number.NaN, keep: 1 })).remove).toHaveLength(0);
    expect(
      (await store.prunePlan({ before: Date.now() + 60_000, keep: Number.NaN })).remove,
    ).toHaveLength(0);
  });

  it('F895: childLimits throws LoomError on items <= 0 or non-finite usage', () => {
    expect(() => childLimits({ maxCostUsd: 10, maxWallMs: 60_000 }, 2, 1000, 0)).toThrow(LoomError);
    expect(() => childLimits({ maxCostUsd: 10, maxWallMs: 60_000 }, Number.NaN, 1000, 2)).toThrow(
      LoomError,
    );
    expect(childLimits({ maxCostUsd: 10, maxWallMs: 60_000 }, 2, 1000, 2)).toEqual({
      maxCostUsd: 4,
      maxWallMs: 59_000,
    });
  });

  it('F899: LoomScheduler.tickWatch falls back to default debounceMs on non-numeric config', async () => {
    let starts = 0;
    const sched = Object.create(LoomScheduler.prototype) as LoomScheduler;
    Object.assign(sched as unknown as Record<string, unknown>, {
      watcher: { changedAt: new Map([['p1', 1000]]) },
      driving: new Set(),
      lastRunEnd: 1000,
      now: () => 1000,
      notice: () => {},
      start: async () => {
        starts++;
        return 'run-1';
      },
    });
    await (sched as unknown as { tickWatch(a: unknown): Promise<void> }).tickWatch({
      key: 'p1',
      trigger: { config: { debounceMs: '2s' } },
    });
    expect(starts).toBe(0);
  });
});
