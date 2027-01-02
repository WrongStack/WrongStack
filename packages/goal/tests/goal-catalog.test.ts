import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { GoalExecution } from '../src/goal-execution.js';
import { claimedGoalGraph } from '../src/goal-run-lifecycle.js';
import { summarizeGoal } from '../src/goal-summary.js';
import { PhaseGraphBuilder } from '../src/phase-graph-builder.js';
import { PhaseOrchestrator } from '../src/phase-orchestrator.js';
import { PhaseStore } from '../src/phase-store.js';

async function graph() {
  return new PhaseGraphBuilder({
    title: 'Goal',
    phases: [
      {
        name: 'Build',
        description: '',
        priority: 'high',
        estimateHours: 1,
        parallelizable: false,
        taskTemplates: [
          { title: 'Build', description: '', type: 'chore', priority: 'high', estimateHours: 1 },
        ],
      },
    ],
  }).build();
}
const cleanup: Array<() => Promise<void>> = [];
afterEach(async () => {
  for (const dispose of cleanup.splice(0).reverse()) await dispose();
});

describe('project Goal catalog', () => {
  it('lists every saved goal beyond the 128-entry cache on both cold and warm reads', async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'goal-catalog-large-'));
    cleanup.push(() => fs.rm(root, { recursive: true, force: true }));
    // Goals live under `.wrongstack`, where Windows permissions are set once for
    // the folder. Anywhere else every save starts an `icacls` process.
    const baseDir = path.join(root, '.wrongstack', 'goals');
    const store = new PhaseStore({ baseDir });
    const template = await graph();
    const ids = Array.from({ length: 256 }, (_, i) => `sample-${i}`);
    for (const id of ids) await store.save({ ...template, id });
    for (let pass = 0; pass < 2; pass++) {
      const entries = await store.listGoals();
      expect(entries).toHaveLength(ids.length);
      expect(new Set(entries.map((entry) => entry.id))).toEqual(new Set(ids));
    }
  }, 180_000);

  it('refreshes cached catalog entries after an external write and removal', async () => {
    const baseDir = await fs.mkdtemp(path.join(os.tmpdir(), 'goal-cache-'));
    cleanup.push(() => fs.rm(baseDir, { recursive: true, force: true }));
    const writer = new PhaseStore({ baseDir });
    const reader = new PhaseStore({ baseDir });
    const item = await graph();
    await writer.save(item);
    expect((await reader.listGoals())[0]?.title).toBe('Goal');
    expect((await reader.list())[0]?.title).toBe('Goal');
    item.title = 'Updated title';
    await writer.save(item);
    expect((await reader.listGoals())[0]?.title).toBe(item.title);
    await fs.unlink(path.join(baseDir, item.id + '.json'));
    expect(await reader.listGoals()).toEqual([]);
  });
  it('refuses terminal execution and enforces persisted limits before admitting work', async () => {
    const item = await graph();
    item.runState = 'completed';
    let attempts = 0;
    const run = () =>
      new GoalExecution(PhaseOrchestrator, item, {
        ctx: {
          executeTask: async () => {
            attempts++;
          },
        },
      }).start();
    await expect(run()).rejects.toThrow('cannot start');
    item.runState = 'stopped';
    item.budget = { maxTasks: 1 };
    item.budgetUsage = { tasks: 1, elapsedMs: 1 };
    await run();
    expect(attempts).toBe(0);
    expect(item.runState).toBe('stopped');
    expect(item.runError).toContain('Budget reached');
  });
  it('rejects a stale graph without overwriting a later edit', async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'goal-catalog-'));
    cleanup.push(() => fs.rm(dir, { recursive: true, force: true }));
    const store = new PhaseStore({ baseDir: dir });
    const first = await graph();
    await store.save(first);
    const stale = await store.load(first.id);
    if (!stale) throw new Error('missing saved goal');
    first.title = 'Newer';
    await store.save(first);
    await expect(store.save(stale)).rejects.toThrow(/revision conflict/i);
    await expect(claimedGoalGraph(store, stale)).rejects.toThrow(/revision conflict/i);
    expect((await store.load(first.id))?.title).toBe('Newer');
  });
  it('tracks distinct isolated owners and refuses a duplicate owner of one goal', async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'goal-catalog-'));
    cleanup.push(() => fs.rm(dir, { recursive: true, force: true }));
    const store = new PhaseStore({ baseDir: dir });
    const first = await graph();
    const second = await graph();
    for (const saved of [first, second]) {
      saved.workspace = {
        dir: path.join(dir, saved.id),
        branch: `wstack/ap/${saved.id}`,
        baseBranch: 'main',
      };
      saved.runState = 'running';
      saved.sessionId = saved.id;
      await store.save(saved);
    }
    const releaseFirst = await store.acquireGoalRunLease(
      first.id,
      `test:${process.pid}:${first.id}`,
    );
    cleanup.push(releaseFirst);
    const releaseSecond = await store.acquireGoalRunLease(
      second.id,
      `test:${process.pid}:${second.id}`,
    );
    cleanup.push(releaseSecond);
    await expect(store.acquireGoalRunLease(first.id, 'duplicate')).rejects.toThrow(
      'Another Goal run',
    );
    expect((await store.listGoals()).map((goal) => goal.status)).toEqual(['running', 'running']);
    await releaseFirst();
    const summaries = await store.listGoals();
    expect(summaries.find((goal) => goal.id === first.id)?.status).toBe('stopped');
    expect(summaries.find((goal) => goal.id === second.id)?.status).toBe('running');
    expect((await store.load(first.id))?.workspace).toEqual(first.workspace);
  });

  it('does not confuse task progress with verified goal completion', async () => {
    const saved = await graph();
    const phase = [...saved.phases.values()][0]!;
    [...phase.taskGraph.nodes.values()][0]!.status = 'completed';
    expect(summarizeGoal(saved)).toMatchObject({
      percentComplete: 100,
      status: 'pending',
      reachability: 'unknown',
      verification: 'not_run',
    });
    phase.status = 'completed';
    saved.completedAt = 1;
    saved.finalVerification = { status: 'passed', checkedAt: 1, skipped: true };
    expect(summarizeGoal(saved)).toMatchObject({
      status: 'completed',
      reachability: 'unknown',
      verification: 'not_run',
    });
    saved.finalVerification = { status: 'passed', checkedAt: 2 };
    expect(summarizeGoal(saved).reachability).toBe('verified');
    phase.metadata = { integrationStatus: 'needs_review' };
    expect(summarizeGoal(saved)).toMatchObject({
      reachability: 'blocked',
      blockers: ['Build: integration needs review'],
    });
  });

  it('keeps zero-task goals unknown and failed goals visibly blocked', async () => {
    const empty = await new PhaseGraphBuilder({ title: 'Unplanned', phases: [] }).build();
    expect(summarizeGoal(empty)).toMatchObject({
      status: 'pending',
      percentComplete: null,
      reachability: 'unknown',
    });
    const saved = await graph();
    const phase = [...saved.phases.values()][0]!;
    phase.status = 'failed';
    [...phase.taskGraph.nodes.values()][0]!.status = 'failed';
    expect(summarizeGoal(saved)).toMatchObject({
      status: 'failed',
      reachability: 'blocked',
      blockers: ['Build: phase failed', 'Build: Build (failed)'],
    });
  });

  it('never reads 100% while a task is unfinished', async () => {
    const saved = await graph();
    const phase = [...saved.phases.values()][0]!;
    const template = [...phase.taskGraph.nodes.values()][0]!;
    phase.taskGraph.nodes.clear();
    for (let i = 0; i < 200; i++) {
      const id = `t${i}`;
      phase.taskGraph.nodes.set(id, { ...template, id, status: i < 199 ? 'completed' : 'pending' });
    }
    expect(summarizeGoal(saved)).toMatchObject({ completedTasks: 199, percentComplete: 99 });
    phase.taskGraph.nodes.get('t199')!.status = 'completed';
    expect(summarizeGoal(saved).percentComplete).toBe(100);
    for (const node of phase.taskGraph.nodes.values()) node.status = 'pending';
    phase.taskGraph.nodes.get('t0')!.status = 'completed';
    expect(summarizeGoal(saved).percentComplete).toBe(1);
  });

  it('reports persisted pause only for a live owner and stopped after owner exit', async () => {
    const saved = await graph();
    saved.runState = 'paused';
    expect(summarizeGoal(saved, 'owner').status).toBe('paused');
    expect(summarizeGoal(saved).status).toBe('stopped');
  });
});
