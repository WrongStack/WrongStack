/**
 * Started from a git hook or `git rebase --exec`, the process inherits
 * GIT_DIR and GIT_INDEX_FILE of the user's repository. Git obeys those before
 * the working directory, so work in a Goal checkout must not see them.
 */
import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import { expect, it, onTestFinished } from 'vitest';
import { reviewGoalDelivery } from '../src/goal-delivery.js';
import { PhaseGraphBuilder } from '../src/phase-graph-builder.js';
import { runFinalGate } from '../src/phase-orchestrator-final.js';
import type { IntegrationContext } from '../src/phase-orchestrator-integration.js';
import { runCaptured } from '../src/verify-command.js';
import { goalGitFixture } from './helpers/goal-git-fixture.js';

/** Both repositories are throwaway; the variables are set only around `run`. */
async function insideHookOf<T>(repository: string, run: () => Promise<T>): Promise<T> {
  const before = { dir: process.env['GIT_DIR'], index: process.env['GIT_INDEX_FILE'] };
  process.env['GIT_DIR'] = path.join(repository, '.git');
  process.env['GIT_INDEX_FILE'] = path.join(repository, '.git', 'index');
  try {
    return await run();
  } finally {
    if (before.dir === undefined) delete process.env['GIT_DIR'];
    else process.env['GIT_DIR'] = before.dir;
    if (before.index === undefined) delete process.env['GIT_INDEX_FILE'];
    else process.env['GIT_INDEX_FILE'] = before.index;
  }
}

async function repository() {
  const fixture = await goalGitFixture();
  onTestFinished(() => fixture.dispose());
  return fixture;
}

it('cleans the checkout of the final check, not the index of the user', async () => {
  const user = await repository();
  const dir = path.join(user.projectRoot, '.wrongstack', 'worktrees', 'final-check');
  await user.git('worktree', 'add', '-b', 'final-check', dir);
  await fs.writeFile(path.join(user.projectRoot, 'staged.txt'), 'work of the user\n');
  await user.git('add', 'staged.txt');
  const int = {
    graph: { id: 'g' },
    logger: { warn: () => {} },
    worktrees: {
      allocate: async () => ({ dir, branch: 'final-check', status: 'active' }),
      release: async () => {},
    },
    ctx: {
      verifyGoal: async () => {
        await fs.writeFile(path.join(dir, 'base.txt'), 'rewritten by a test\n');
        return { ok: true, tests: 'passed' };
      },
    },
  } as unknown as IntegrationContext;
  await insideHookOf(user.projectRoot, () => runFinalGate(int, 2, () => false));
  expect(await user.git('diff', '--cached', '--name-only')).toBe('staged.txt');
  expect(await user.git('-C', dir, 'status', '--porcelain')).toBe('');
}, 120_000);

it('reviews the project it was asked about', async () => {
  const project = await repository();
  await project.git('branch', 'goal');
  const graph = await new PhaseGraphBuilder({ title: 'Review', phases: [] }).build();
  graph.workspace = { dir: project.projectRoot, branch: 'goal', baseBranch: 'main' };
  const other = path.join(project.projectRoot, '..', 'other');
  const review = await insideHookOf(other, () => reviewGoalDelivery(project.projectRoot, graph));
  expect(review.branch).toBe('goal');
}, 120_000);

it('runs the tests of a checkout against that checkout', async () => {
  const user = await repository();
  const dir = path.join(user.projectRoot, '.wrongstack', 'worktrees', 'phase');
  await user.git('worktree', 'add', '-b', 'phase', dir);
  const result = await insideHookOf(user.projectRoot, () =>
    runCaptured('git', ['rev-parse', '--absolute-git-dir'], { cwd: dir, timeoutMs: 30_000 }),
  );
  expect(path.basename(result.out.trim())).toBe('phase');
}, 120_000);
