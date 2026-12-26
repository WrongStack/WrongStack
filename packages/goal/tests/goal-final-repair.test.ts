/**
 * A failed final check gets the repair turns a phase has. The repair works in
 * its own checkout and reaches the Goal branch only after the check passes.
 */
import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import { WorktreeManager } from '@wrongstack/worktree';
import { expect, it, onTestFinished, vi } from 'vitest';
import type { GoalCheckoutVerification } from '../src/checkout-verifier.js';
import { GoalExecution } from '../src/goal-execution.js';
import { PhaseGraphBuilder } from '../src/phase-graph-builder.js';
import { PhaseOrchestrator } from '../src/phase-orchestrator.js';
import type { PhaseExecutionContext } from '../src/types.js';
import { goalGitFixture } from './helpers/goal-git-fixture.js';

let fixture: Awaited<ReturnType<typeof goalGitFixture>>;
/** Only the tests that merge need a repository; its git calls are the slow part. */
const useRepository = async () => {
  fixture = await goalGitFixture();
  onTestFinished(() => fixture.dispose());
};

const graphOf = async () => {
  const graph = await new PhaseGraphBuilder({
    title: 'Final repair',
    phases: [
      {
        name: 'Build',
        description: '',
        priority: 'high',
        estimateHours: 1,
        parallelizable: false,
        taskTemplates: [
          { title: 'T', description: '', type: 'feature', priority: 'high', estimateHours: 1 },
        ],
      },
    ],
  }).build();
  graph.worktrees = true;
  return graph;
};

/** The "tests": they pass once `value.txt` says good. */
const check = async (cwd: string): Promise<GoalCheckoutVerification> =>
  (await fs.readFile(path.join(cwd, 'value.txt'), 'utf8')).startsWith('good')
    ? { ok: true, tests: 'passed' }
    : { ok: false, tests: 'failed', output: 'Tests failed: value is bad' };

async function run(
  repairGoal: NonNullable<PhaseExecutionContext['repairGoal']>,
  verifyGoal: NonNullable<PhaseExecutionContext['verifyGoal']> = (_graph, env) =>
    check(env?.cwd ?? fixture.projectRoot),
) {
  await useRepository();
  const graph = await graphOf();
  await new PhaseOrchestrator({
    graph,
    worktrees: new WorktreeManager({ projectRoot: fixture.projectRoot }),
    ctx: {
      executeTask: async (_task, _phase, env) => {
        await fs.writeFile(path.join(env?.cwd ?? '', 'value.txt'), 'bad\n');
      },
      verifyGoal,
      repairGoal,
    },
  }).start();
  return graph;
}

const branches = async () => (await fixture.git('branch', '--list', '*final-check*')).trim();

it('merges a repair that passes, as a commit of the Goal', async () => {
  const seen: string[] = [];
  const graph = await run(async (failure, attempt, env) => {
    seen.push(`${attempt}:${failure}`);
    expect(env?.cwd).not.toBe(fixture.projectRoot);
    if (attempt === 2) await fs.writeFile(path.join(env?.cwd ?? '', 'value.txt'), 'good\n');
    else await fs.writeFile(path.join(env?.cwd ?? '', 'other.txt'), 'first try\n');
    return 'done';
  });
  expect(seen).toHaveLength(2);
  expect(seen[0]).toContain('value is bad');
  expect(graph.finalVerification).toMatchObject({ status: 'passed', tests: 'passed' });
  expect(graph.completedAt).toEqual(expect.any(Number));
  expect(await fs.readFile(path.join(fixture.projectRoot, 'value.txt'), 'utf8')).toMatch(/^good/);
  // Recorded, so reverting the Goal takes the repair back too.
  expect(graph.integrationCommits).toHaveLength(2);
  expect(graph.integrationCommits?.[1]).toBe(await fixture.git('rev-parse', 'HEAD'));
  // Whoever reads the published branch sees what was done.
  expect(await fixture.git('log', '-1', '--format=%B')).toBe(
    'Repair after the final check: Final repair',
  );
  expect(await fixture.git('log', '-1', '--format=%B', 'HEAD^')).toBe('Build: Final repair\n\n- T');
  expect(await fixture.git('status', '--porcelain')).toBe('');
  expect(await branches()).toBe('');
}, 120_000);

// Tests that write files left the Goal checkout dirty, and every merge of the
// repair or of the Goal was then refused.
it('keeps files that the check writes out of the Goal branch', async () => {
  const graph = await run(
    async (_failure, _attempt, env) => {
      await fs.writeFile(path.join(env?.cwd ?? '', 'value.txt'), 'good\n');
      return 'done';
    },
    async (_graph, env) => {
      const cwd = env?.cwd ?? fixture.projectRoot;
      const verdict = await check(cwd);
      await fs.writeFile(path.join(cwd, 'report.txt'), 'x');
      await fs.appendFile(path.join(cwd, 'base.txt'), 'rewritten by a test\n');
      return verdict;
    },
  );
  expect(graph.finalVerification).toMatchObject({ status: 'passed' });
  expect(await fixture.git('status', '--porcelain')).toBe('');
  expect(await fixture.git('show', '--stat', '--format=', 'HEAD')).not.toContain('report.txt');
  expect(await fixture.git('show', 'HEAD:base.txt')).toBe('unchanged');
  expect(await fixture.git('show', 'HEAD:value.txt')).toBe('good');
  expect(await branches()).toBe('');
}, 120_000);

it('resets nothing above its checkout when a test removes the .git file there', async () => {
  let checkout = '';
  const graph = await run(
    async () => 'unused',
    async (_graph, env) => {
      checkout = env?.cwd ?? '';
      await fs.rm(path.join(env?.cwd ?? '/nowhere', '.git'));
      // The user's own edit, made while the check runs.
      await fs.writeFile(path.join(fixture.projectRoot, 'base.txt'), 'precious\n');
      await fs.writeFile(path.join(fixture.projectRoot, 'untracked.txt'), 'precious\n');
      return { ok: true, tests: 'passed' };
    },
  );
  expect(graph.finalVerification?.status).toBe('passed');
  expect(await fs.readFile(path.join(fixture.projectRoot, 'base.txt'), 'utf8')).toBe('precious\n');
  await fs.access(path.join(fixture.projectRoot, 'untracked.txt'));
  // Git no longer knows this folder, so the fixture could not remove it.
  await fs.rm(checkout, { recursive: true });
}, 120_000);

it('stops at the limit, keeps the attempts on a branch and the Goal branch as it was', async () => {
  const repair = vi.fn(
    async (_failure: string, attempt: number, env?: { cwd?: string | undefined }) => {
      await fs.writeFile(path.join(env?.cwd ?? '', 'value.txt'), `worse ${attempt}\n`);
      return 'tried';
    },
  );
  const graph = await run(repair);
  expect(repair).toHaveBeenCalledTimes(2);
  expect(graph.finalVerification?.status).toBe('failed');
  expect(graph.integrationCommits).toHaveLength(1);
  expect(await fs.readFile(path.join(fixture.projectRoot, 'value.txt'), 'utf8')).toMatch(/^bad/);
  const branch = /kept on branch (\S+)\./.exec(graph.finalVerification?.error ?? '')?.[1] ?? '';
  expect(await fixture.git('show', `${branch}:value.txt`)).toBe('worse 2');
}, 120_000);

it('ends after one turn that changed nothing, and reports what the agent said', async () => {
  const repair = vi.fn(async () => 'This test failed before the goal.');
  const verify = vi.fn(async () => check(fixture.projectRoot));
  const graph = await run(repair, verify);
  expect(repair).toHaveBeenCalledOnce();
  expect(verify).toHaveBeenCalledOnce();
  expect(graph.finalVerification?.error).toContain('This test failed before the goal.');
}, 120_000);

/** The same gate without git: the repair works in the combined tree itself. */
async function runInPlace(
  ctx: Pick<PhaseExecutionContext, 'verifyGoal' | 'repairGoal'>,
  budget?: { maxTasks: number },
) {
  const graph = await graphOf();
  graph.worktrees = false;
  if (budget) graph.budget = budget;
  await new GoalExecution(PhaseOrchestrator, graph, {
    ctx: { executeTask: async () => {}, ...ctx },
  }).start();
  return graph;
}

it('does not accept a repair after which the tests no longer run', async () => {
  let repaired = false;
  const graph = await runInPlace({
    repairGoal: async () => {
      repaired = true;
      return 'fixed';
    },
    verifyGoal: async () =>
      repaired
        ? { ok: true, tests: 'not_run', note: 'no test script' }
        : { ok: false, tests: 'failed', output: 'Tests failed' },
  });
  expect(graph.finalVerification?.status).toBe('failed');
  expect(graph.finalVerification?.error).toContain('no test script');
});

it('does not send an agent after a check that could not start', async () => {
  const repairGoal = vi.fn(async () => '');
  await runInPlace({
    repairGoal,
    verifyGoal: async () => ({ ok: false, blocked: true, output: 'refused' }),
  });
  await runInPlace({
    repairGoal,
    verifyGoal: async () => {
      throw new Error('spawn failed');
    },
  });
  expect(repairGoal).not.toHaveBeenCalled();
});

it('starts no repair once the Goal budget is used up', async () => {
  const repairGoal = vi.fn(async () => 'x');
  const graph = await runInPlace(
    { repairGoal, verifyGoal: async () => ({ ok: false, output: 'bad' }) },
    { maxTasks: 1 },
  );
  expect(repairGoal).not.toHaveBeenCalled();
  // The failure stays visible next to the reason for no repair.
  expect(graph.runState).toBe('failed');
  expect(graph.finalVerification?.error).toMatch(/^bad\n.*Budget reached/s);
});

it('counts a repair against the budget and saves the count before it starts', async () => {
  const saved = vi.fn(async () => {});
  const graph = await graphOf();
  graph.worktrees = false;
  graph.budget = { maxTasks: 2 };
  const repairGoal = vi.fn(async () => 'x');
  await new GoalExecution(PhaseOrchestrator, graph, {
    ctx: {
      executeTask: async () => {},
      verifyGoal: async () => ({ ok: false, output: 'bad' }),
      repairGoal,
      onTaskAdmission: saved,
    },
  }).start();
  // The task took one, the first repair the other; the second repair is refused.
  expect(repairGoal).toHaveBeenCalledOnce();
  expect(saved).toHaveBeenCalledTimes(2);
  expect(graph.budgetUsage?.tasks).toBe(2);
  expect(graph.runState).toBe('failed');
});

it('starts no repair under a cost limit when the host has no prices', async () => {
  const graph = await graphOf();
  graph.worktrees = false;
  const repairGoal = vi.fn(async () => 'x');
  await new GoalExecution(PhaseOrchestrator, graph, {
    ctx: {
      // Set after the only task was admitted; that gate would stop the run first.
      executeTask: async () => {
        graph.budget = { maxCostUsd: 5 };
      },
      verifyGoal: async () => ({ ok: false, output: 'bad' }),
      repairGoal,
    },
  }).start();
  expect(repairGoal).not.toHaveBeenCalled();
  expect(graph.finalVerification?.error).toContain('pricing is unavailable');
});
