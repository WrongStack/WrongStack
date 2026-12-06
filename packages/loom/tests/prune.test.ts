import * as path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import type { RunMeta } from '../src/journal/events.js';
import { RunStore } from '../src/journal/run-store.js';
import { acquireLease } from '../src/locks/pid-lease.js';
import { type Sandbox, sandbox } from './helpers.js';

let box: Sandbox | undefined;

afterEach(() => {
  box?.cleanup();
  box = undefined;
});

function meta(runId: string, updatedAt: string, status: RunMeta['status'] = 'success'): RunMeta {
  return {
    runId,
    pipelineId: 'p',
    pipelineRef: null,
    revision: 'r',
    pipelineText: 'loom: 1',
    tier: 'user',
    projectRoot: '/p',
    inputs: {},
    trigger: { kind: 'manual' },
    status,
    createdAt: updatedAt,
    updatedAt,
  };
}

async function seed(entries: readonly RunMeta[]): Promise<RunStore> {
  box = sandbox();
  const runs = new RunStore(path.join(box.stateRoot, 'runs'));
  for (const entry of entries) await runs.create(entry);
  return runs;
}

describe('run retention', () => {
  it('plans only settled runs past the cutoff, keeping the newest N', async () => {
    const day = (n: number) => new Date(Date.UTC(2026, 0, n, 12)).toISOString();
    const runs = await seed([
      meta('lr_20260101000000_aaaaaa', day(1)),
      meta('lr_20260102000000_bbbbbb', day(2)),
      meta('lr_20260103000000_cccccc', day(3)),
      meta('lr_20260104000000_dddddd', day(4)),
      meta('lr_20260105000000_eeeeee', new Date().toISOString()),
    ]);
    const cutoff = Date.UTC(2026, 0, 3, 12);
    const plan = await runs.prunePlan({ before: cutoff, keep: 1 });
    // Newest eligible run (Jan 3) survives `keep`; Jan 1–2 are removable.
    expect(plan.remove.map((r) => r.runId)).toEqual([
      'lr_20260102000000_bbbbbb',
      'lr_20260101000000_aaaaaa',
    ]);
    expect(plan.kept.map((r) => r.runId).sort()).toEqual([
      'lr_20260103000000_cccccc',
      'lr_20260104000000_dddddd',
      'lr_20260105000000_eeeeee',
    ]);
  });

  it('never plans a running or waiting run', async () => {
    const old = new Date(Date.UTC(2026, 0, 1)).toISOString();
    const runs = await seed([
      meta('lr_20260101000000_aaaaaa', old, 'running'),
      meta('lr_20260102000000_bbbbbb', old, 'waiting'),
      meta('lr_20260103000000_cccccc', old, 'failure'),
    ]);
    const plan = await runs.prunePlan({ before: Date.now(), keep: 0 });
    expect(plan.remove.map((r) => r.runId)).toEqual(['lr_20260103000000_cccccc']);
  });

  it('never plans a run whose lease is held by a live process', async () => {
    const runs = await seed([meta('lr_20260101000000_aaaaaa', new Date(0).toISOString())]);
    const release = await acquireLease(runs.lockFile('lr_20260101000000_aaaaaa'), 'test-engine');
    try {
      const plan = await runs.prunePlan({ before: Date.now(), keep: 0 });
      expect(plan.remove).toEqual([]);
      expect(plan.kept.map((r) => r.runId)).toEqual(['lr_20260101000000_aaaaaa']);
    } finally {
      await release();
    }
  });

  it('deletes only the runs the caller planned', async () => {
    const old = new Date(Date.UTC(2026, 0, 1)).toISOString();
    const runs = await seed([
      meta('lr_20260101000000_aaaaaa', old),
      meta('lr_20260102000000_bbbbbb', old),
    ]);
    const plan = await runs.prunePlan({ before: Date.now(), keep: 0 });
    expect(plan.remove).toHaveLength(2);
    // A dry plan leaves both directories in place.
    await expect(runs.readMeta('lr_20260101000000_aaaaaa')).resolves.toBeTruthy();

    // The printed plan is the authority: a run that joined it later is untouched.
    const result = await runs.prune({ before: Date.now(), keep: 0 }, ['lr_20260101000000_aaaaaa']);
    expect(result.failed).toEqual([]);
    expect(result.removed.map((r) => r.runId)).toEqual(['lr_20260101000000_aaaaaa']);
    await expect(runs.readMeta('lr_20260101000000_aaaaaa')).rejects.toThrow();
    await expect(runs.readMeta('lr_20260102000000_bbbbbb')).resolves.toBeTruthy();
  });

  it('keeps a run whose lease a live process holds', async () => {
    const runs = await seed([meta('lr_20260101000000_aaaaaa', new Date(0).toISOString())]);
    const release = await acquireLease(runs.lockFile('lr_20260101000000_aaaaaa'), 'test-engine');
    try {
      const result = await runs.prune({ before: Date.now(), keep: 0 }, [
        'lr_20260101000000_aaaaaa',
      ]);
      expect(result.removed).toEqual([]);
      expect(result.failed[0]?.reason).toContain('lease');
      await expect(runs.readMeta('lr_20260101000000_aaaaaa')).resolves.toBeTruthy();
    } finally {
      await release();
    }
  });

  it('keeps a run that updated after the plan was shown', async () => {
    const runs = await seed([
      meta('lr_20260101000000_aaaaaa', new Date(Date.UTC(2026, 0, 1)).toISOString()),
    ]);
    const before = Date.now() - 86_400_000;
    const plan = await runs.prunePlan({ before, keep: 0 });
    expect(plan.remove.map((r) => r.runId)).toEqual(['lr_20260101000000_aaaaaa']);
    await runs.updateMeta('lr_20260101000000_aaaaaa', { status: 'success' });

    const result = await runs.prune({ before, keep: 0 }, ['lr_20260101000000_aaaaaa']);
    expect(result.removed).toEqual([]);
    expect(result.failed[0]?.reason).toContain('updated after the cutoff');
    await expect(runs.readMeta('lr_20260101000000_aaaaaa')).resolves.toBeTruthy();
  });
});
