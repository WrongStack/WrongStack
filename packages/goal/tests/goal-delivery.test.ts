/** A finished Goal reaches the base branch in one checked step, or not at all. */
import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import { expect, it, onTestFinished, vi } from 'vitest';
import { goalBranchRefusal, mergeGoalDelivery, reviewGoalDelivery } from '../src/goal-delivery.js';
import { prepareGoalGraphForResume } from '../src/goal-run-lifecycle.js';
import { prepareGoalWorkspace, releaseGoalWorkspaceHold } from '../src/goal-workspace.js';
import { PhaseGraphBuilder } from '../src/phase-graph-builder.js';
import { PhaseStore } from '../src/phase-store.js';
import type { PhaseGraph } from '../src/types.js';
import { goalGitFixture } from './helpers/goal-git-fixture.js';

/** A repository with one completed Goal whose branch holds a commit. */
async function finishedGoal(change: Partial<PhaseGraph> = {}) {
  const fixture = await goalGitFixture();
  onTestFinished(() => fixture.dispose());
  const { projectRoot } = fixture;
  const store = new PhaseStore({ baseDir: fixture.storeDir });
  const graph = await new PhaseGraphBuilder({
    title: 'Add a feature',
    phases: [
      {
        name: 'Build it',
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
  const dir = await prepareGoalWorkspace(projectRoot, graph);
  await releaseGoalWorkspaceHold(graph.id);
  const inGoal = (...args: string[]) => fixture.git('-C', dir, ...args);
  await fs.writeFile(path.join(dir, 'feature.txt'), 'new\n');
  await inGoal('add', '.');
  await inGoal('commit', '-m', 'goal work');
  for (const phase of graph.phases.values()) {
    phase.status = 'completed';
    for (const task of phase.taskGraph.nodes.values()) task.status = 'completed';
  }
  graph.runState = 'completed';
  graph.completedAt = Date.now();
  graph.finalVerification = { status: 'passed', checkedAt: 1, tests: 'passed' };
  Object.assign(graph, change);
  await store.save(graph);
  const review = () => reviewGoalDelivery(projectRoot, graph);
  const has = (file: string) =>
    fs.access(path.join(projectRoot, file)).then(
      () => true,
      () => false,
    );
  return { ...fixture, store, graph, inGoal, dir, review, has };
}

const passes = async () => ({ ok: true, tests: 'passed' as const });

it('shows the change, squashes it after the check, and records it once', async () => {
  const goal = await finishedGoal();
  const { projectRoot, store, graph } = goal;
  const review = await goal.review();
  expect(review).toMatchObject({ base: 'main', baseAhead: 0, blockers: [] });
  expect(review.commits).toHaveLength(1);
  // The plain worktree tools leave a Goal branch alone, in any spelling.
  expect(await goalBranchRefusal(store, review.branch.toUpperCase())).toContain(
    `/goal merge ${graph.id}`,
  );
  expect(await goalBranchRefusal(store, 'wstack/ap/other')).toBeUndefined();
  expect(review.files).toEqual([{ path: 'feature.txt', insertions: 1, deletions: 0 }]);

  // Work that landed on main meanwhile is part of what gets checked.
  await fs.writeFile(path.join(projectRoot, 'other.txt'), 'main moved\n');
  await goal.git('add', '.');
  await goal.git('commit', '-m', 'main moved');
  const stale = await mergeGoalDelivery({ projectRoot, store, graph, review, verify: passes });
  expect(stale).toMatchObject({ ok: false, reason: expect.stringContaining('Review it again') });

  const seen: string[] = [];
  const save = vi.spyOn(store, 'save').mockRejectedValueOnce(new Error('disk full'));
  const merged = await mergeGoalDelivery({
    projectRoot,
    store,
    graph,
    review: await goal.review(),
    verify: async ({ cwd }) => {
      seen.push(...(await fs.readdir(cwd)));
      expect(await goal.has('feature.txt')).toBe(false);
      return passes();
    },
  });
  expect(merged).toMatchObject({ ok: true, base: 'main' });
  expect(seen).toEqual(expect.arrayContaining(['feature.txt', 'other.txt']));
  expect(await goal.has('feature.txt')).toBe(true);
  expect(await goal.git('status', '--porcelain')).toBe('');
  expect(await goal.git('log', '-1', '--format=%s%n%b')).toBe('Add a feature\n- Build it');

  // The record was lost; doing it again adds no commit and writes it.
  expect(merged).toMatchObject({ check: { note: expect.stringContaining('not recorded') } });
  const head = await goal.git('rev-parse', 'HEAD');
  save.mockRestore();
  const review2 = await goal.review();
  const repeat = await mergeGoalDelivery({
    projectRoot,
    store,
    graph,
    review: review2,
    verify: passes,
  });
  expect(repeat).toMatchObject({ ok: true, sha: null });
  expect(await goal.git('rev-parse', 'HEAD')).toBe(head);

  const saved = (await store.load(graph.id)) as PhaseGraph;
  expect(saved.delivery).toMatchObject({ kind: 'merged', base: 'main' });
  const again = await reviewGoalDelivery(projectRoot, saved);
  expect(again.blockers[0]).toContain('Already merged');
  await expect(prepareGoalGraphForResume(saved)).rejects.toThrow('was merged into "main"');
  expect(await store.goalRunOwner(saved)).toBeNull();
}, 120_000);

it('leaves the project alone when the combined result fails, conflicts or is unchecked', async () => {
  const goal = await finishedGoal();
  const { projectRoot, store, graph } = goal;
  const head = await goal.git('rev-parse', 'HEAD');
  const merge = async (verify: Parameters<typeof mergeGoalDelivery>[0]['verify']) =>
    mergeGoalDelivery({ projectRoot, store, graph, review: await goal.review(), verify });
  expect(await merge(async () => ({ ok: false, output: 'Tests failed' }))).toMatchObject({
    ok: false,
    reason: expect.stringContaining('Tests failed'),
  });
  const noVerdict = async () => ({ ok: true, skipped: true, note: 'took too long' });
  expect(await merge(noVerdict)).toMatchObject({ ok: false, unchecked: true });
  expect(await goal.git('rev-parse', 'HEAD')).toBe(head);
  expect(await goal.git('status', '--porcelain')).toBe('');

  await fs.writeFile(path.join(projectRoot, 'feature.txt'), 'theirs\n');
  await goal.git('add', '.');
  await goal.git('commit', '-m', 'same file');
  expect(await merge(passes)).toMatchObject({ ok: false, conflictFiles: ['feature.txt'] });
  expect(await fs.readFile(path.join(projectRoot, 'feature.txt'), 'utf8')).toMatch(/^theirs/);
  expect((await store.load(graph.id))?.delivery).toBeUndefined();
}, 120_000);

it('needs its own consent for an unchecked Goal, and says what blocks a merge', async () => {
  const goal = await finishedGoal({
    finalVerification: { status: 'passed', checkedAt: 1, skipped: true, note: 'no node_modules' },
  });
  const { projectRoot, store, graph } = goal;
  const review = await goal.review();
  expect(review.unchecked).toBe('no node_modules');
  const verify = vi.fn(async () => ({ ok: true, skipped: true, note: 'no node_modules' }));
  const options = { projectRoot, store, graph, review, verify };
  expect(await mergeGoalDelivery(options)).toMatchObject({ ok: false, unchecked: true });
  expect(verify).not.toHaveBeenCalled();

  await fs.writeFile(path.join(projectRoot, 'base.txt'), 'edited\n');
  expect((await goal.review()).blockers.join()).toMatch(/uncommitted changes \(\S+\)/);
  await goal.git('checkout', '--', 'base.txt');
  await goal.git('checkout', '-b', 'elsewhere');
  expect((await goal.review()).blockers.join()).toContain('Switch it to "main"');
  await goal.git('checkout', 'main');
  await fs.writeFile(path.join(goal.dir, 'left.txt'), 'x');
  expect((await goal.review()).blockers.join()).toMatch(/not committed \(\S+\)/);
  await fs.rm(path.join(goal.dir, 'left.txt'));
  graph.runState = 'failed';
  expect((await goal.review()).blockers.join()).toContain('The Goal is failed');
  graph.runState = 'completed';

  expect(await mergeGoalDelivery({ ...options, allowUnchecked: true })).toMatchObject({ ok: true });
  expect((await store.load(graph.id))?.delivery).toMatchObject({ kind: 'merged', unchecked: true });
}, 120_000);
