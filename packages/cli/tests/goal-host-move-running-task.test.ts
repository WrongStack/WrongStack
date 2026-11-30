import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { EventBus } from '@wrongstack/contracts/kernel';
import type { PhaseGraph } from '@wrongstack/goal';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { removeProjectFixtureDirectory } from '../../core/tests/helpers/project-server-harness.js';
import { createGoalHost, type GoalHostDeps } from '../src/goal-host.js';

/**
 * Moving a task that a worker is still executing pulled it out of the phase
 * the worker reports back to: the worker's completion then hit a phase that no
 * longer had the task, and the whole phase — and the Goal — failed.
 */
function fakeHost(onTaskRun: () => Promise<void>): GoalHostDeps['multiAgentHost'] {
  const plan = ['A', 'B'].map((name) => ({
    name: `Phase ${name}`,
    description: `do ${name}`,
    priority: 'high',
    estimateHours: 1,
    parallelizable: false,
    tasks: [
      {
        title: `task ${name}`,
        description: '',
        type: 'feature',
        priority: 'high',
        estimateHours: 1,
      },
    ],
  }));
  const factory = async () => ({
    agent: {
      run: async (prompt: string) => {
        if (prompt.includes('You are executing one task')) {
          await onTaskRun();
          return { status: 'done', finalText: 'did the task' };
        }
        return { status: 'done', finalText: JSON.stringify(plan) };
      },
    },
    dispose: async () => {},
  });
  return { makeSubagentFactory: () => factory } as never as GoalHostDeps['multiAgentHost'];
}

describe('createGoalHost — moving a task during a live run', () => {
  let storeDir: string;
  let projectRoot: string;
  const prevVerify = process.env['WRONGSTACK_GOAL_VERIFY'];

  beforeEach(async () => {
    storeDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ap-move-store-'));
    projectRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'ap-move-root-'));
    process.env['WRONGSTACK_GOAL_VERIFY'] = '0';
  });

  afterEach(async () => {
    if (prevVerify === undefined) delete process.env['WRONGSTACK_GOAL_VERIFY'];
    else process.env['WRONGSTACK_GOAL_VERIFY'] = prevVerify;
    const rmOpts = { recursive: true, force: true, maxRetries: 5, retryDelay: 50 } as const;
    await removeProjectFixtureDirectory(storeDir, rmOpts);
    await removeProjectFixtureDirectory(projectRoot, rmOpts);
  });

  async function startHeldRun() {
    const events = new EventBus();
    const bus = events as unknown as { on(e: string, h: (p: unknown) => void): void };
    const terminal = new Promise<string>((resolve) => {
      bus.on('graph.completed', () => resolve('completed'));
      bus.on('graph.failed', () => resolve('failed'));
    });
    let release!: () => void;
    const held = new Promise<void>((r) => {
      release = r;
    });
    const host = createGoalHost({
      multiAgentHost: fakeHost(() => held),
      getConfig: () => ({}) as never,
      events,
      storeDir,
      projectRoot,
      worktrees: false,
    });
    const result = await host.onGoalStart({ goal: 'movable' });
    if (!result.ok) throw new Error(result.error);
    const graph: PhaseGraph = result.graph;
    const [phaseA, phaseB] = [...graph.phases.values()];
    const runningTask = [...phaseA!.taskGraph.nodes.values()][0]!;
    await vi.waitFor(() => expect(runningTask.status).toBe('in_progress'), { timeout: 5_000 });
    return { host, graph, phaseA: phaseA!, phaseB: phaseB!, runningTask, release, terminal };
  }

  it('keeps a task the worker is executing in its phase, so the Goal still completes', async () => {
    const run = await startHeldRun();

    const moved = run.host.onGoalMoveTask(run.runningTask.id, run.phaseB.id);
    run.release();

    await expect(run.terminal).resolves.toBe('completed');
    expect(run.phaseA.status).toBe('completed');
    expect(run.phaseA.taskGraph.nodes.get(run.runningTask.id)?.status).toBe('completed');
    expect(moved).toBe(false);
  });

  it('still moves a pending task into another phase during the run', async () => {
    const run = await startHeldRun();

    const added = run.host.onGoalAddTask(run.phaseB.id, { title: 'extra' });
    expect(added).toBeTruthy();
    const moved = run.host.onGoalMoveTask(added!, run.phaseA.id);
    run.release();

    await expect(run.terminal).resolves.toBe('completed');
    expect(moved).toBe(true);
    expect(run.phaseA.taskGraph.nodes.get(added!)?.status).toBe('completed');
    expect(run.phaseB.taskGraph.nodes.has(added!)).toBe(false);
  });
});
