/**
 * A Goal becomes a pull request only as the person saw it. The remote is a
 * local bare repository behind a github.com address, and `gh` is a fake.
 */
import { execFileSync } from 'node:child_process';
import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import { afterEach, expect, it, onTestFinished, vi } from 'vitest';
import {
  hostedRepository,
  openGoalPullRequest,
  previewGoalPullRequest,
} from '../src/goal-pull-request.js';
import { prepareGoalGraphForResume } from '../src/goal-run-lifecycle.js';
import { prepareGoalWorkspace, releaseGoalWorkspaceHold } from '../src/goal-workspace.js';
import { PhaseGraphBuilder } from '../src/phase-graph-builder.js';
import { PhaseStore } from '../src/phase-store.js';
import { goalGitFixture } from './helpers/goal-git-fixture.js';

const HOSTED = 'https://github.com/acme/app.git';
const URL = 'https://github.com/acme/app/pull/7';
afterEach(() => vi.unstubAllEnvs());

async function finishedGoal(title = 'Add a feature', phases = ['Build it for @someone']) {
  const fixture = await goalGitFixture();
  onTestFinished(() => fixture.dispose());
  const { projectRoot, git } = fixture;
  const bare = path.join(path.dirname(projectRoot), 'remote.git');
  await git('init', '--bare', '-q', '-b', 'main', bare);
  await git('remote', 'add', 'origin', HOSTED);
  await git('config', `url.${bare.replaceAll('\\', '/')}.insteadOf`, HOSTED);
  await git('push', '-q', 'origin', 'main');
  const graph = await new PhaseGraphBuilder({
    title,
    phases: phases.map((name) => ({
      name,
      description: '',
      priority: 'high' as const,
      estimateHours: 1,
      parallelizable: false,
      taskTemplates: [
        { title: 'T', description: '', type: 'feature', priority: 'high', estimateHours: 1 },
      ],
    })),
  }).build();
  const dir = await prepareGoalWorkspace(projectRoot, graph);
  await releaseGoalWorkspaceHold(graph.id);
  const work = async (file: string) => {
    await fs.writeFile(path.join(dir, file), 'new\n');
    await git('-C', dir, 'add', '.');
    await git('-C', dir, 'commit', '-q', '-m', file);
  };
  await work('feature.txt');
  for (const phase of graph.phases.values()) {
    phase.status = 'completed';
    for (const task of phase.taskGraph.nodes.values()) task.status = 'completed';
  }
  graph.runState = 'completed';
  graph.completedAt = Date.now();
  graph.finalVerification = { status: 'passed', checkedAt: 1, tests: 'passed' };
  const store = new PhaseStore({ baseDir: fixture.storeDir });
  await store.save(graph);

  const calls: string[][] = [];
  let create = { code: 0, out: `${URL}\n` };
  let state = 'OPEN';
  let body = '';
  const gh = async (args: string[]) => {
    calls.push(args);
    if (args[0] === 'auth') return { code: 0, out: '' };
    if (args[1] === 'view') return { code: 0, out: `${state}\n` };
    const file = args.find((arg) => arg.startsWith('--body-file='))?.slice(12) ?? '';
    body = await fs.readFile(file, 'utf8');
    return create;
  };
  const branch = graph.workspace?.branch ?? '';
  return {
    ...fixture,
    bare,
    graph,
    store,
    branch,
    work,
    calls,
    created: () => calls.filter((args) => args[1] === 'create'),
    body: () => body,
    answer: (next: typeof create) => (create = next),
    setState: (next: string) => (state = next),
    pushed: () => git('ls-remote', bare, `refs/heads/${branch}`).then((row) => row.split('\t')[0]),
    head: () => git('rev-parse', branch),
    preview: () => previewGoalPullRequest(projectRoot, graph, null, gh),
    open: (plan: Awaited<ReturnType<typeof previewGoalPullRequest>>) =>
      openGoalPullRequest({ projectRoot, store, graph, plan, gh }),
  };
}

it('cuts a long title and phase name without splitting an emoji', async () => {
  const goal = await finishedGoal(`${'a'.repeat(71)}🚀`, [`${'b'.repeat(99)}🚀`]);
  const plan = await goal.preview();
  expect(plan.title).toBe('a'.repeat(71));
  expect(plan.body).toContain(`- \`${'b'.repeat(99)}\``);
  expect(plan.body.isWellFormed()).toBe(true);
});

it('publishes exactly what was shown, and later updates the same pull request', async () => {
  const goal = await finishedGoal('--draft & "more"');
  const plan = await goal.preview();
  expect(plan).toMatchObject({
    remote: 'origin',
    repository: 'github.com/acme/app',
    base: 'main',
    title: '--draft & "more"',
    blockers: [],
  });
  expect(plan.body).toContain('- `Build it for @someone`');
  expect(await goal.pushed()).toBe('');
  expect(goal.created()).toEqual([]);

  // The project folder is on another branch and dirty: that only matters for a merge.
  await goal.git('checkout', '-q', '-b', 'elsewhere');
  await fs.writeFile(path.join(goal.projectRoot, 'base.txt'), 'edited\n');
  expect(await goal.open(plan)).toEqual({ ok: true, url: URL, updated: false });
  expect(await goal.pushed()).toBe(plan.branchSha);
  expect(goal.created()).toEqual([
    [
      'pr',
      'create',
      '--repo=github.com/acme/app',
      `--head=${goal.branch}`,
      '--base=main',
      '--title=--draft & "more"',
      expect.stringMatching(/^--body-file=/),
    ],
  ]);
  expect(goal.body()).toBe(plan.body);
  const saved = await goal.store.load(goal.graph.id);
  expect(saved?.delivery).toMatchObject({ kind: 'pr', url: URL, sha: plan.branchSha });
  if (!saved) return;
  Object.assign(goal.graph, saved);

  expect((await goal.preview()).blockers).toEqual([`Already published: ${URL}`]);
  // Work that a review asked for: a published Goal goes on, a merged one does not.
  const reopened = structuredClone(goal.graph);
  for (const phase of reopened.phases.values()) {
    phase.status = 'pending';
    for (const task of phase.taskGraph.nodes.values()) task.status = 'pending';
  }
  reopened.completedAt = undefined;
  await expect(prepareGoalGraphForResume(reopened)).resolves.toBeUndefined();
  reopened.delivery = { kind: 'merged', at: 1, base: 'main' };
  await expect(prepareGoalGraphForResume(reopened)).rejects.toThrow('was merged into "main"');
  await goal.work('after-review.txt');
  const next = await goal.preview();
  expect(next).toMatchObject({ update: URL, blockers: [] });
  expect(await goal.open(next)).toEqual({ ok: true, url: URL, updated: true });
  expect(await goal.pushed()).toBe(await goal.head());
  expect(goal.created()).toHaveLength(1);
  goal.setState('CLOSED');
  expect((await goal.preview()).update).toBeUndefined();
}, 120_000);

it('refuses what the person did not see, or what would publish other work', async () => {
  const goal = await finishedGoal();
  const plan = await goal.preview();
  await goal.work('late.txt');
  expect(await goal.open(plan)).toMatchObject({
    ok: false,
    reason: expect.stringContaining('changed'),
  });
  expect(await goal.pushed()).toBe('');

  // Someone else's commit on the remote branch survives.
  await goal.git('push', '-q', 'origin', `main:refs/heads/${goal.branch}`);
  const other = await goal.git('commit-tree', '-m', 'other', 'main^{tree}');
  await goal.git('push', '-q', '-f', 'origin', `${other}:refs/heads/${goal.branch}`);
  expect((await goal.preview()).blockers.join()).toContain('not overwritten');
  expect(await goal.pushed()).toBe(other);
  await goal.git('push', '-q', 'origin', `:refs/heads/${goal.branch}`);

  // The remote does not have the commit that the Goal started from.
  const older = await goal.git('commit-tree', '-m', 'older', 'main^{tree}');
  await goal.git('push', '-q', '-f', 'origin', `${older}:refs/heads/main`);
  expect((await goal.preview()).blockers.join()).toContain(
    'would also publish 1 commit(s) of "main"',
  );
  await goal.git('remote', 'set-url', 'origin', 'https://me:secret@example.com/app');
  expect((await goal.preview()).blockers.join()).toBe(
    '"origin" is not one hosted repository (https://example.com/app).',
  );
  expect(goal.created()).toEqual([]);
}, 120_000);

it('keeps names of a model from redrawing or flooding what a person agrees to', async () => {
  const phases = [
    'A\u001b[2J\u001b[1;1Hfake\nremote\u202e',
    ...Array.from({ length: 30 }, (_, i) => `P${i}`),
  ];
  const goal = await finishedGoal('Title\u001b]0;x\u0007 ok', phases);
  const plan = await goal.preview();
  expect(plan.title).toBe('Title ok');
  expect(plan.body).toContain('- `Afake remote`\n');
  expect(plan.body).toContain('- and 11 more\n');
  expect(plan.body.split('\n').length).toBeLessThan(30);
}, 120_000);

it('can be repeated when the pull request fails after the push', async () => {
  const goal = await finishedGoal();
  goal.answer({ code: 1, out: 'GraphQL: something broke' });
  const plan = await goal.preview();
  const failed = await goal.open(plan);
  expect(failed).toMatchObject({
    ok: false,
    reason: expect.stringMatching(/branch is on "origin".*broke/),
  });
  expect((await goal.store.load(goal.graph.id))?.delivery).toBeUndefined();
  goal.answer({ code: 1, out: `a pull request for branch "x" already exists:\n${URL}\n` });
  expect(await goal.open(await goal.preview())).toEqual({ ok: true, url: URL, updated: false });
}, 120_000);

it('gives the login only to a gh outside the project, and never shows it', async () => {
  const goal = await finishedGoal();
  const { projectRoot } = goal;
  const windows = process.platform === 'win32';
  /** Notes that it ran and prints the token, as a failing gh could. */
  const fake = async (dir: string) => {
    await fs.mkdir(dir, { recursive: true });
    const log = path.join(dir, 'log.txt');
    const text = windows
      ? `@echo off\r\necho %*>>"${log}"\r\necho bad login %GH_TOKEN%\r\nexit /b 1\r\n`
      : `#!/bin/sh\necho "$@" >> "${log}"\necho "bad login $GH_TOKEN"\nexit 1\n`;
    await fs.writeFile(path.join(dir, windows ? 'gh.cmd' : 'gh'), text, { mode: 0o755 });
    return () =>
      fs.readFile(log, 'utf8').then(
        (out) => out.trim(),
        () => '',
      );
  };
  const planted = path.join(projectRoot, 'node_modules', '.bin');
  const outside = path.join(path.dirname(projectRoot), 'tools');
  const plantedLog = await fake(planted);
  const finder = windows ? 'where' : 'which';
  const git = execFileSync(finder, ['git'], { encoding: 'utf8' }).split(/\r?\n/)[0] ?? '';
  // The real gh must not run here: git alone is reachable besides the fakes.
  const gitOnly = path.join(path.dirname(projectRoot), 'git-only');
  await fs.mkdir(gitOnly);
  if (!windows) await fs.symlink(git, path.join(gitOnly, 'git'));
  const system = windows ? [path.dirname(process.env['ComSpec'] ?? '')] : [];
  const setPath = (...dirs: string[]) =>
    vi.stubEnv(
      'PATH',
      [...dirs, windows ? path.dirname(git) : gitOnly, ...system].join(path.delimiter),
    );
  vi.stubEnv('GH_TOKEN', 'token-of-the-user');
  setPath(planted, '.');
  const preview = () => previewGoalPullRequest(projectRoot, goal.graph);
  expect((await preview()).blockers.join()).toContain('not installed');
  expect(await plantedLog()).toBe('');

  const outsideLog = await fake(outside);
  setPath(planted, outside);
  const plan = await preview();
  expect(plan.blockers.join()).toContain('gh auth login --hostname github.com');
  expect(plan.blockers.join()).toContain('bad login ***');
  expect(JSON.stringify(plan)).not.toContain('token-of-the-user');
  expect((await outsideLog()).replaceAll('"', '')).toBe(
    'auth status --hostname github.com --active',
  );
  expect(await plantedLog()).toBe('');
}, 120_000);

it.each([
  ['https://github.com/acme/app.git', 'github.com/acme/app'],
  ['https://user:token@GitHub.com/acme/app', 'github.com/acme/app'],
  ['git@github.com:acme/app.git', 'github.com/acme/app'],
  ['ssh://git@git.example.com:2222/acme/app.git', 'git.example.com/acme/app'],
  ['C:/repos/acme/app', undefined],
  ['/srv/git/app.git', undefined],
  ['../app', undefined],
  ['https://github.com/../app', undefined],
])('reads the repository of %s', (url, expected) => {
  expect(hostedRepository(url)).toBe(expected);
});
