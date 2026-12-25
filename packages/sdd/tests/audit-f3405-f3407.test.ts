import { DefaultTaskStore, TaskTracker } from '@wrongstack/core/tasking';
import type { WorktreeHandle, WorktreeManager } from '@wrongstack/worktree';
import { describe, expect, it } from 'vitest';
import { SddParallelRun } from '../src/sdd-parallel-run.js';
import { integrateTaskWorktree } from '../src/sdd-worktree-integration.js';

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

function makeCoordinator(status: 'success' | 'failed') {
  return {
    spawn: async (c: { id: string }) => ({ subagentId: c.id }),
    assign: async () => {},
    awaitTasks: async (ids: string[]) =>
      ids.map((id) => ({
        subagentId: 's',
        taskId: id,
        status,
        error:
          status === 'failed'
            ? { kind: 'unknown' as const, message: 'worker failed', retryable: false }
            : undefined,
        iterations: 1,
        toolCalls: 1,
        durationMs: 1,
      })),
    stop: async () => {},
    stopAll: () => {},
  };
}

describe('SDD parallel execution audit regressions (F3405, F3406, F3407)', () => {
  it('does not commit or merge a failed task worktree when supervisor splits the task (F3405)', async () => {
    const tracker = new TaskTracker({ store: new DefaultTaskStore() });
    const graph = await tracker.createGraph('spec-1', 'Split Graph');
    const t1 = tracker.addNode({
      title: 'Broken task',
      description: 'Fails worker',
      type: 'feature',
      status: 'pending',
      priority: 'high',
    });
    let commitAllCalls = 0;
    let mergeCalls = 0;
    let releaseCalls = 0;
    const worktrees = {
      currentBase: async () => ({ branch: 'main', sha: 'base-sha' }),
      allocate: async (ownerId: string) => makeHandle(ownerId),
      commitAll: async () => {
        commitAllCalls++;
        return { committed: true };
      },
      merge: async () => {
        mergeCalls++;
        return { ok: true, publishedSha: 'bad-sha' };
      },
      baseHead: async () => 'base-sha',
      release: async () => {
        releaseCalls++;
      },
      list: () => [],
    } as unknown as WorktreeManager;

    const run = new SddParallelRun({
      tracker,
      graph,
      agent: {} as never,
      projectRoot: '/tmp/proj',
      sessionId: 'sess-f3405',
      worktrees,
      maxRetries: 0,
      superviseFailure: async () => ({
        action: 'split',
        subtasks: [{ title: 'Sub A', description: 'Do A' }],
      }),
    });
    (run as unknown as { coordinator: unknown }).coordinator = makeCoordinator('failed');

    await run.executeOne(t1);
    expect(commitAllCalls).toBe(0);
    expect(mergeCalls).toBe(0);
    expect(releaseCalls).toBe(1);
    expect(tracker.getNode(t1.id)?.status).toBe('completed');
    expect(graph.nodes.size).toBe(2);
  });

  it('fences stale cancelled attempts in verifyTask and refuses retry/delete/split until settled (F3406)', async () => {
    const tracker = new TaskTracker({ store: new DefaultTaskStore() });
    const graph = await tracker.createGraph('spec-1', 'Race Graph');
    const t1 = tracker.addNode({
      title: 'Task 1',
      description: 'Work',
      type: 'feature',
      status: 'pending',
      priority: 'high',
    });

    let verifyEntered!: () => void;
    const verifyEnteredP = new Promise<void>((r) => {
      verifyEntered = r;
    });
    let releaseVerify!: () => void;
    const verifyGate = new Promise<void>((r) => {
      releaseVerify = r;
    });
    let mergeCalls = 0;
    const worktrees = {
      currentBase: async () => ({ branch: 'main', sha: 'base-sha' }),
      allocate: async (ownerId: string) => makeHandle(ownerId),
      commitAll: async () => ({ committed: true }),
      merge: async () => {
        mergeCalls++;
        return { ok: true, publishedSha: 'stale-sha' };
      },
      baseHead: async () => 'base-sha',
      release: async () => undefined,
      list: () => [],
    } as unknown as WorktreeManager;

    const run = new SddParallelRun({
      tracker,
      graph,
      agent: {} as never,
      projectRoot: '/tmp/proj',
      sessionId: 'sess-f3406',
      worktrees,
      maxRetries: 0,
      verifyTask: async () => {
        verifyEntered();
        await verifyGate;
        return { ok: true };
      },
    });
    (run as unknown as { coordinator: unknown }).coordinator = makeCoordinator('success');

    const execP = run.executeOne(t1);
    await verifyEnteredP;

    expect(await run.cancelTask(t1.id)).toBe(true);
    expect(run.retryTask(t1.id)).toBe(false);
    expect(run.deleteTask(t1.id)).toBe(false);
    expect(run.splitTask(t1.id, [{ title: 'Sub', description: 'd' }])).toEqual([]);
    expect(run.retryAllFailed()).toBe(0);

    releaseVerify();
    const outcome = await execP;
    expect(outcome.success).toBe(false);
    expect(mergeCalls).toBe(0);
    expect(tracker.getNode(t1.id)?.status).toBe('failed');

    // Once settled, manual retry is allowed again.
    expect(run.retryTask(t1.id)).toBe(true);
    expect(tracker.getNode(t1.id)?.status).toBe('pending');
  });

  it('does not fail an already-published merge when post-publish wt.release rejects (F3407)', async () => {
    const tracker = new TaskTracker({ store: new DefaultTaskStore() });
    const graph = await tracker.createGraph('spec-1', 'Cleanup Graph');
    const t1 = tracker.addNode({
      title: 'Task 1',
      description: 'Work',
      type: 'feature',
      status: 'in_progress',
      priority: 'high',
    });
    const handle = makeHandle(t1.id);
    const state = {
      taskCwds: new Map([[t1.id, handle.dir]]),
      taskBranches: new Map([[t1.id, handle.branch]]),
      taskWorktrees: new Map([[t1.id, handle]]),
      mergedCommits: [] as Array<{ taskId: string; sha: string; title: string }>,
    };
    let releaseCalls = 0;
    const worktrees = {
      commitAll: async () => ({ committed: true }),
      baseHead: async () => 'base-before',
      merge: async () => ({ ok: true, publishedSha: 'published-sha-123' }),
      release: async () => {
        releaseCalls++;
        throw new Error('EBUSY');
      },
    } as unknown as WorktreeManager;

    const res = await integrateTaskWorktree({
      opts: { tracker, graph, agent: {} as never, projectRoot: '/tmp/proj', worktrees },
      state,
      task: t1,
      runId: 'run-1',
      emit: () => {},
      abortRun: () => {},
    });

    expect(res.ok).toBe(true);
    expect(releaseCalls).toBe(1);
    expect(state.mergedCommits).toHaveLength(1);
    expect(state.taskWorktrees.size).toBe(0);
  });
});
