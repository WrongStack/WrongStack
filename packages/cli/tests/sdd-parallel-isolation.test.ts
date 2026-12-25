import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { runApprovedTasks } from '../src/services/sdd/parallel-run.js';
import { sddState } from '../src/services/sdd/state.js';
import { createSddHandlers } from '../src/wiring/sdd-handlers.js';
import { createMockTracker } from './helpers/sdd-test-helpers.js';

const { startSddRun } = vi.hoisted(() => ({ startSddRun: vi.fn() }));
vi.mock('@wrongstack/sdd', async (original) => ({
  ...(await original<typeof import('@wrongstack/sdd')>()),
  TaskGraphStore: class {
    load = async () => ({ id: 'g', nodes: new Map() });
  },
  startSddRun,
}));

let root = '';
beforeEach(async () => {
  root = await fs.mkdtemp(path.join(os.tmpdir(), 'sdd-cli-isolation-'));
  startSddRun.mockReset().mockReturnValue({
    runId: 'r',
    run: {},
    completion: Promise.resolve({
      totalWaves: 1,
      totalCompleted: 1,
      totalFailed: 0,
      totalDurationMs: 1,
      finalProgress: { review: 0 },
    }),
  });
});
afterEach(async () => {
  vi.unstubAllEnvs();
  sddState.clearTaskState();
  sddState.setBuilder(null);
  await fs.rm(root, { recursive: true, force: true });
});

async function run() {
  const written: string[] = [];
  const handlers = createSddHandlers({
    wpaths: { projectTaskGraphs: root, projectSddBoards: root, projectSpecs: root },
    projectRoot: root,
    events: {},
    sessionRef: { current: undefined },
    session: { id: 'session' },
    renderer: { write: (text: string) => written.push(text) },
    multiAgentHost: { makeSubagentFactory: () => vi.fn() },
    config: {},
    brain: {},
    agent: {},
    sddRunRegistry: {},
    getSddRuntimeState: async () => ({
      tracker: {},
      builder: { getSession: () => ({ phase: 'executing' }), setLastRunId: vi.fn() },
      graphId: 'g',
    }),
  });
  return { message: String(await handlers['onSddParallelRun']?.()), written: written.join('') };
}

it('runs no task when the repository cannot give out worktrees', async () => {
  await fs.mkdir(path.join(root, '.git'));
  expect((await run()).message).toContain('Your files are unchanged');
  expect(startSddRun).not.toHaveBeenCalled();

  // Turned off by the person: as before, and without a warning.
  vi.stubEnv('WRONGSTACK_SDD_WORKTREES', '0');
  const { message, written } = await run();
  expect(startSddRun).toHaveBeenCalledTimes(1);
  expect(message + written).not.toContain('not a git repository');
});

it('says before and after that a folder without git is changed directly', async () => {
  const { message, written } = await run();
  expect(startSddRun).toHaveBeenCalledTimes(1);
  expect(written).toContain('not a git repository');
  expect(message).toContain('nothing is committed');
});

it('leaves the task list in review after a refusal, and starts it once git works', async () => {
  createMockTracker([['a', 'First']]);
  const phases = ['task_review'];
  sddState.setBuilder({
    getPhase: () => phases.at(-1),
    approve: () => phases.push('executing'),
  } as never);
  await fs.mkdir(path.join(root, '.git'));
  await runApprovedTasks(async () => (await run()).message);
  expect(phases).toEqual(['task_review']);

  await fs.rmdir(path.join(root, '.git'));
  await runApprovedTasks(async () => (await run()).message);
  expect(startSddRun).toHaveBeenCalledTimes(1);
  expect(phases).toEqual(['task_review', 'executing']);
});
