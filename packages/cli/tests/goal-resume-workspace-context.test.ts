import { EventBus } from '@wrongstack/contracts/kernel';
import { expect, it, vi } from 'vitest';

vi.mock('@wrongstack/goal', async (original) => {
  const actual = await original<typeof import('@wrongstack/goal')>();
  class Store {
    load = vi.fn(async () => null);
    save = vi.fn(async () => {});
    acquireRunLease = vi.fn(async () => async () => {});
    acquireGoalRunLease = vi.fn(async () => async () => {});
  }
  return {
    ...actual,
    PhaseStore: Store,
    prepareGoalWorkspace: async (_root: string, graph: { workspace: { dir: string } }) =>
      graph.workspace.dir,
  };
});
const { PhaseGraphBuilder } = await import('@wrongstack/goal');
const { createGoalHost } = await import('../src/goal-host.js');

it('resumes a goal without phase worktrees in the owned goal checkout', async () => {
  const graph = await new PhaseGraphBuilder({
    title: 'Resume context',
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
  graph.workspace = { dir: '/owned-goal', branch: 'wstack/ap/goal', baseBranch: 'main' };
  graph.worktrees = false;
  graph.verifyTasks = false;
  const workingDirectories: string[] = [];
  const host = createGoalHost({
    storeDir: '/virtual-store',
    projectRoot: '/main-project',
    events: new EventBus(),
    getConfig: () => ({}) as never,
    multiAgentHost: {
      makeSubagentFactory: () => async (options: { cwd?: string }) => ({
        agent: {
          run: async () => {
            workingDirectories.push(options.cwd ?? '/main-project');
            return { status: 'done', finalText: 'done' };
          },
        },
      }),
    } as never,
  });
  expect((await host.onGoalResumeFromGraph(graph)).ok).toBe(true);
  await vi.waitFor(() => expect(host.getGoalRunner()).toBeNull());
  console.log('EXPECTED: owned goal checkout; ACTUAL:', workingDirectories);
  const next = await new PhaseGraphBuilder({
    title: 'Budgeted',
    phases: [
      {
        name: 'Next',
        description: '',
        priority: 'high',
        estimateHours: 1,
        parallelizable: false,
        taskTemplates: [
          {
            title: 'Do not execute',
            description: '',
            type: 'chore',
            priority: 'high',
            estimateHours: 1,
          },
        ],
      },
    ],
  }).build();
  next.worktrees = false;
  next.verifyTasks = false;
  next.budget = { maxTasks: 1 };
  next.budgetUsage = { tasks: 1, elapsedMs: 0 };
  next.runState = 'stopped';
  expect((await host.onGoalResumeFromGraph(next)).ok).toBe(true);
  await vi.waitFor(() => expect(host.getGoalRunner()).toBeNull());
  expect(next.runState).toBe('stopped');
  expect(next.runError).toContain('Budget reached');
  expect(workingDirectories).toEqual(['/owned-goal']);
});
