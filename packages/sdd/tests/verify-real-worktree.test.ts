import { execFileSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { EventBus } from '@wrongstack/contracts/kernel';
import { DefaultTaskStore, TaskTracker } from '@wrongstack/core/tasking';
import { WorktreeManager } from '@wrongstack/worktree';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { SddParallelRun } from '../src/sdd-parallel-run.js';
import { makeAcceptanceCriteriaVerifier } from '../src/verify-task.js';

let repo: string;
const git = (...args: string[]) =>
  execFileSync('git', args, { cwd: repo, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });

beforeEach(() => {
  repo = fs.mkdtempSync(path.join(os.tmpdir(), 'sdd-real-'));
  git('init', '-b', 'main');
  git('config', 'user.name', 'T');
  git('config', 'user.email', 't@example.test');
  git('config', 'core.autocrlf', 'false');
  fs.writeFileSync(path.join(repo, '.gitignore'), '.wrongstack/\n');
  git('add', '-A');
  git('commit', '--no-verify', '-m', 'base');
});
afterEach(() => fs.rmSync(repo, { recursive: true, force: true, maxRetries: 5 }));

/** One task through the real run, with a judge that keeps what it was shown. */
async function run(opts: { worktrees: boolean; work?: (cwd: string) => void }) {
  const tracker = new TaskTracker({ store: new DefaultTaskStore() });
  const graph = await tracker.createGraph('spec', 'Feature');
  const node = tracker.addNode({
    title: 'Add the exporter',
    description: 'Do it\n\n**Acceptance Criteria:**\n- exporter exists',
    type: 'feature',
    priority: 'high',
    status: 'pending',
  });
  const shown: Array<{ prompt: string; cwd: string }> = [];
  const agentFor = (cwd: string) => ({
    run: async () => {
      opts.work?.(cwd);
      return { status: 'done', finalText: 'I added the exporter.', iterations: 1 };
    },
  });
  const sdd = new SddParallelRun({
    tracker,
    graph,
    agent: { ctx: {} } as never,
    projectRoot: repo,
    sessionId: 'tab-1',
    maxRetries: 0,
    maxFailedRetrySweeps: 0,
    subagentFactory: (async (config: { cwd?: string }) => ({
      agent: agentFor(config.cwd ?? repo),
      events: new EventBus(),
    })) as never,
    ...(opts.worktrees ? { worktrees: new WorktreeManager({ projectRoot: repo }) } : {}),
    verifyTask: makeAcceptanceCriteriaVerifier({
      run: async (prompt: string, info?: { cwd: string }) => {
        shown.push({ prompt, cwd: info?.cwd ?? '' });
        return prompt.includes('+export const exporter') ||
          prompt.includes('\nexport const exporter')
          ? 'VERDICT: PASS'
          : 'VERDICT: FAIL — no exporter';
      },
    }),
  });
  await sdd.run();
  return { shown, status: tracker.getNode(node.id)?.status };
}
const addExporter = (cwd: string) =>
  fs.writeFileSync(path.join(cwd, 'exporter.ts'), 'export const exporter = 1;\n');

it('shows the judge the change, once when the merge adds nothing to it', async () => {
  const { shown, status } = await run({ worktrees: true, work: addExporter });
  expect(status).toBe('completed');
  expect(shown).toHaveLength(1);
  expect(shown[0]?.prompt).toContain('exporter.ts (new)');
  expect(fs.existsSync(path.join(repo, 'exporter.ts'))).toBe(true);
}, 180_000);

it('shows the judge the merge again when the commit rewrote what was checked', async () => {
  // A formatter in a pre-commit hook, for example.
  const hook = path.join(repo, '.git', 'hooks', 'pre-commit');
  fs.mkdirSync(path.dirname(hook), { recursive: true });
  fs.writeFileSync(
    hook,
    "#!/bin/sh\nprintf 'export const exporter = 2;\\n' > exporter.ts\ngit add exporter.ts\n",
    { mode: 0o755 },
  );
  const { shown } = await run({ worktrees: true, work: addExporter });
  expect(shown.map(({ prompt }) => /exporter = \d/.exec(prompt)?.[0])).toEqual([
    'exporter = 1',
    'exporter = 2',
  ]);
}, 180_000);

it('shows the merged candidate when the base moved while the task ran', async () => {
  const { shown, status } = await run({
    worktrees: true,
    work: (cwd) => {
      addExporter(cwd);
      fs.writeFileSync(path.join(repo, 'other.ts'), 'export {};\n');
      git('add', 'other.ts');
      git('commit', '--no-verify', '-m', 'other');
    },
  });
  expect(status).toBe('completed');
  expect(shown).toHaveLength(2);
  // Only the change of this task, not what the base gained meanwhile.
  expect(shown[1]?.prompt).toContain('exporter.ts (+1 -0)');
  expect(shown[1]?.prompt).not.toContain('other.ts');
  expect(shown.every((entry) => entry.cwd !== repo && entry.cwd !== '')).toBe(true);
}, 180_000);

it('does not complete a code task that only claims to be done', async () => {
  const { shown, status } = await run({ worktrees: true });
  expect(shown[0]?.prompt).toContain('CHANGES: none');
  expect(status).toBe('failed');
}, 180_000);

it('works on the shared folder and does not take the edits of the user for the task', async () => {
  fs.writeFileSync(path.join(repo, 'draft.ts'), 'export const exporter = "user draft";\n');
  const idle = await run({ worktrees: false });
  expect(idle.shown[0]?.prompt).toContain('CHANGES: none');
  expect(idle.status).toBe('failed');
  const done = await run({ worktrees: false, work: addExporter });
  expect(done.shown[0]?.prompt).toContain('This folder is shared');
  expect(done.status).toBe('completed');
}, 180_000);
