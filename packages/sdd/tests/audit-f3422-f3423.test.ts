import { DefaultTaskStore, TaskTracker } from '@wrongstack/core/tasking';
import type { WorktreeHandle, WorktreeManager } from '@wrongstack/worktree';
import { describe, expect, it } from 'vitest';
import { SddParallelRun } from '../src/sdd-parallel-run.js';
import { computeDeadlockChains, recoverFailedBlockers } from '../src/sdd-task-recovery.js';

function makeHandle(id: string): WorktreeHandle {
  return {
    id,
    ownerId: `sdd-${id}`,
    ownerLabel: id,
    slug: id,
    dir: `/tmp/${id}`,
    branch: `wstack/ap/${id}`,
    baseBranch: 'main',
    status: 'active',
    createdAt: Date.now(),
    updatedAt: Date.now(),
    insertions: 0,
    deletions: 0,
    files: 0,
  };
}

describe('SDD Round 2 audit regressions (F3422, F3423)', () => {
  it('resets stopped workers to pending with keep:true without calling supervisor or burning retries (F3422)', async () => {
    const tracker = new TaskTracker({ store: new DefaultTaskStore() });
    const graph = await tracker.createGraph('spec-1', 'Stop Active');
    const t1 = tracker.addNode({
      title: 'T1',
      description: 'Work',
      type: 'feature',
      status: 'pending',
      priority: 'high',
    });

    let workerStarted!: () => void;
    const workerStartedP = new Promise<void>((r) => {
      workerStarted = r;
    });
    let releaseWorker!: () => void;
    const workerGate = new Promise<void>((r) => {
      releaseWorker = r;
    });
    let superviseCalls = 0;
    const releaseKeeps: Array<boolean | undefined> = [];

    const run = new SddParallelRun({
      tracker,
      graph,
      agent: {} as never,
      projectRoot: '/tmp/proj',
      sessionId: 'sess-f3422',
      worktrees: {
        currentBase: async () => ({ branch: 'main', sha: 'base-sha' }),
        allocate: async (ownerId: string) => makeHandle(ownerId),
        release: async (_h: WorktreeHandle, opts?: { keep?: boolean }) => {
          releaseKeeps.push(opts?.keep);
        },
        list: () => [],
      } as unknown as WorktreeManager,
      maxRetries: 2,
      superviseFailure: async () => {
        superviseCalls++;
        return { action: 'fail' };
      },
    });
    (run as unknown as { buildCoordinator(): void }).buildCoordinator = () => {
      (run as unknown as { coordinator: unknown }).coordinator = {
        spawn: async (c: { id: string }) => ({ subagentId: c.id }),
        assign: async () => {},
        awaitTasks: async (ids: string[]) => {
          workerStarted();
          await workerGate;
          return ids.map((id) => ({
            subagentId: 's',
            taskId: id,
            status: 'stopped',
            error: { kind: 'aborted_by_parent', message: 'stopped', retryable: false },
            iterations: 0,
            toolCalls: 0,
            durationMs: 1,
          }));
        },
        stop: async () => {},
        stopAll: () => releaseWorker(),
      };
    };

    const runP = run.run();
    await workerStartedP;
    run.stop();
    const res = await runP;

    expect(tracker.getNode(t1.id)?.status).toBe('pending');
    expect(tracker.getNode(t1.id)?.metadata?.retries).toBeUndefined();
    expect(res.totalFailed).toBe(0);
    expect(superviseCalls).toBe(0);
    expect(releaseKeeps).toEqual([true]);
  });

  it('treats review tasks as settled in computeDeadlockChains and recoverFailedBlockers (F3423)', async () => {
    const tracker = new TaskTracker({ store: new DefaultTaskStore() });
    const graph = await tracker.createGraph('spec-1', 'Review Settled');
    const t1 = tracker.addNode({
      title: 'Blocker',
      description: 'b',
      type: 'feature',
      status: 'failed',
      priority: 'high',
    });
    const t2 = tracker.addNode({
      title: 'Dependent',
      description: 'r',
      type: 'feature',
      status: 'review',
      priority: 'medium',
    });
    tracker.addDependency(t1.id, t2.id);

    const host = {
      opts: { tracker, graph, agent: {} as never, projectRoot: '/tmp/proj' },
      retryMap: new Map<string, number>(),
      persistRetries: () => {},
      cancelledTasks: new Set<string>(),
      emit: () => {},
      runId: 'run-1',
      maxRetries: 0,
    };

    expect(computeDeadlockChains(host)).toEqual([]);
    expect(recoverFailedBlockers(host)).toBe(false);
    expect(tracker.getNode(t1.id)?.status).toBe('failed');
  });
});
