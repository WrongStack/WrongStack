/**
 * The final check of a WebUI Goal: it runs the project's tests, and obeys
 * WRONGSTACK_GOAL_VERIFY_CMD, which only the CLI host used to read.
 */
import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { configureGoalPolicy, type PhaseGraph, resetGoalPolicy } from '@wrongstack/goal';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { removeProjectFixtureDirectory } from '../../core/tests/helpers/project-server-harness.js';
import { type GoalRunHost, startGoalRun } from '../src/server/goal-run.js';

let dir: string;

beforeEach(async () => {
  dir = await fs.mkdtemp(path.join(os.tmpdir(), 'goal-final-check-'));
  vi.stubEnv('WRONGSTACK_GOAL_VERIFY_CMD', '');
  await fs.writeFile(path.join(dir, 'fail.cjs'), 'process.exitCode = 1;');
});

afterEach(async () => {
  vi.unstubAllEnvs();
  resetGoalPolicy();
  await removeProjectFixtureDirectory(dir, { maxRetries: 10, retryDelay: 100 });
});

async function run(
  repair: (prompt?: string) => Promise<string> = async () => '',
): Promise<PhaseGraph> {
  let settle!: () => void;
  const finished = new Promise<void>((resolve) => {
    settle = resolve;
  });
  const host = {
    goalId: undefined,
    abort: null,
    planPhases: async () => [],
    stopping: false,
    broadcast: () => {},
    runStatus: 'idle',
    logger: { info: () => {}, warn: () => {}, error: () => {}, debug: () => {} },
    graph: null,
    worktrees: null,
    runBase: null,
    events: undefined,
    projectRoot: dir,
    context: { session: { id: 'session-1' } },
    persistence: { save: async () => {} },
    runRepairPhase: async (
      _phase: unknown,
      _failure: string,
      _attempt: number,
      _env: unknown,
      prompt?: string,
    ) => repair(prompt),
    executeTaskWithAgent: async () => ({ ok: true }),
    runChimeraReview: async () => {},
    persistDetached: () => {},
    broadcastState: () => {},
    orchestrator: null,
    startBroadcast: () => {},
    runPromise: null,
    stopBroadcast: () => {},
    releaseActiveRunLease: async () => settle(),
  } as unknown as GoalRunHost;
  await startGoalRun(host, {
    goal: 'Checked goal',
    verifyTasks: true,
    worktrees: false,
    phases: [
      {
        name: 'Only',
        taskTemplates: [
          { title: 'T', description: '', type: 'feature', priority: 'medium', estimateHours: 1 },
        ],
      },
    ],
  });
  await finished;
  return host.graph as PhaseGraph;
}

it('fails when the project tests fail', async () => {
  await fs.writeFile(
    path.join(dir, 'package.json'),
    JSON.stringify({ scripts: { test: 'node fail.cjs' } }),
  );
  const graph = await run();
  expect(graph.runState).toBe('failed');
  expect(graph.finalVerification).toMatchObject({ status: 'failed', tests: 'failed' });
  expect(graph.finalVerification?.error).toContain('npm run test');
}, 60_000);

it('runs WRONGSTACK_GOAL_VERIFY_CMD in place of the built-in checks', async () => {
  const node = process.versions.bun ? 'bun' : 'node';
  configureGoalPolicy({ allow: [node] });
  vi.stubEnv('WRONGSTACK_GOAL_VERIFY_CMD', `${node} --version`);
  expect((await run()).finalVerification?.status).toBe('passed');

  configureGoalPolicy({ deny: [node] });
  // A refused command fails the first gate that needs it.
  expect((await run()).runState).toBe('failed');
}, 60_000);

it('lets an agent repair the failed final check, with the goal and the failure', async () => {
  await fs.writeFile(
    path.join(dir, 'package.json'),
    JSON.stringify({ scripts: { test: 'node fail.cjs' } }),
  );
  const prompts: (string | undefined)[] = [];
  const graph = await run(async (prompt) => {
    prompts.push(prompt);
    await fs.writeFile(path.join(dir, 'fail.cjs'), '');
    return 'fixed the test';
  });
  expect(prompts).toHaveLength(1);
  expect(prompts[0]).toContain('Overall goal: Checked goal');
  expect(prompts[0]).toContain('npm run test');
  expect(prompts[0]).toContain('change NOTHING');
  expect(graph.finalVerification).toMatchObject({ status: 'passed', tests: 'passed' });
}, 60_000);
