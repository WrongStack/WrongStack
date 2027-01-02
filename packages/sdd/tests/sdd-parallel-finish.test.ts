import { execFileSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { EventBus } from '@wrongstack/contracts/kernel';
import { DefaultTaskStore, TaskTracker } from '@wrongstack/core/tasking';
import { WorktreeManager } from '@wrongstack/worktree';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { SddParallelRun } from '../src/sdd-parallel-run.js';
import type { SddParallelRunOptions } from '../src/sdd-parallel-run-types.js';

let repo: string;
const git = (...args: string[]) =>
  execFileSync('git', args, { cwd: repo, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });

beforeEach(() => {
  repo = fs.mkdtempSync(path.join(os.tmpdir(), 'sdd-finish-'));
  git('init', '-b', 'main');
  git('config', 'user.name', 'T');
  git('config', 'user.email', 't@example.test');
  git('config', 'core.autocrlf', 'false');
  fs.writeFileSync(path.join(repo, '.gitignore'), '.wrongstack/\ndeps/\n');
  git('add', '-A');
  git('commit', '--no-verify', '-m', 'base');
});
afterEach(() => fs.rmSync(repo, { recursive: true, force: true, maxRetries: 5 }));

const has = (cwd: string, ...file: string[]) => fs.existsSync(path.join(cwd, ...file));

/** Independent tasks that finish together; each worker writes `<title>.txt`. */
async function run(
  titles: string[],
  verifyTask: NonNullable<SddParallelRunOptions['verifyTask']>,
  work: (cwd: string, title: string) => void = () => {},
) {
  const tracker = new TaskTracker({ store: new DefaultTaskStore() });
  const graph = await tracker.createGraph('spec', 'Feature');
  for (const title of titles)
    tracker.addNode({
      title,
      description: title,
      type: 'feature',
      priority: 'high',
      status: 'pending',
    });
  const attempts: string[] = [];
  let waiting: Array<() => void> = [];
  const together = () =>
    new Promise<void>((resolve) => {
      waiting.push(resolve);
      if (waiting.length < titles.length) return;
      for (const go of waiting) go();
      waiting = [];
    });
  const sdd = new SddParallelRun({
    tracker,
    graph,
    agent: { ctx: {} } as never,
    projectRoot: repo,
    sessionId: 'tab-1',
    parallelSlots: titles.length,
    maxRetries: 0,
    maxFailedRetrySweeps: 0,
    subagentFactory: (async (config: { cwd: string }) => ({
      agent: {
        run: async () => {
          const title = titles.find((name) => path.basename(config.cwd).startsWith(name)) ?? '?';
          attempts.push(title);
          fs.writeFileSync(path.join(config.cwd, `${title}.txt`), title);
          work(config.cwd, title);
          await together();
          return { status: 'done', finalText: 'done', iterations: 1 };
        },
      },
      events: new EventBus(),
    })) as never,
    worktrees: new WorktreeManager({ projectRoot: repo }),
    verifyTask,
  });
  await sdd.run();
  const statuses = Object.fromEntries(
    tracker.getAllNodes().map((node) => [node.title, node.status]),
  );
  return { attempts, statuses };
}
const slowly = () => new Promise((resolve) => setTimeout(resolve, 150));

describe('tasks that finish at the same time', () => {
  it('are all merged without a second attempt of the model', async () => {
    const checked: Array<{ title: string; others: boolean; own: boolean }> = [];
    const titles = ['alpha', 'beta'];
    const { attempts, statuses } = await run(titles, async ({ task, cwd }) => {
      await slowly();
      checked.push({
        title: task.title,
        own: has(cwd, `${task.title}.txt`),
        others: titles.some((title) => title !== task.title && has(cwd, `${title}.txt`)),
      });
      return { ok: true };
    });
    expect(statuses).toEqual({ alpha: 'completed', beta: 'completed' });
    expect([...attempts].sort()).toEqual(titles);
    expect(titles.every((title) => has(repo, `${title}.txt`))).toBe(true);
    // Once each in its worktree. The first merge publishes exactly that; the
    // other one is checked again together with what was merged before it.
    expect(checked.every((check) => check.own)).toBe(true);
    expect(checked.map((check) => check.others).sort()).toEqual([false, false, true]);
  }, 180_000);

  it('are checked where their dependencies are installed', async () => {
    const { statuses } = await run(
      ['alpha', 'beta'],
      async ({ cwd }) => {
        await slowly();
        return has(cwd, 'deps', 'installed')
          ? { ok: true }
          : { ok: false, reason: 'Cannot find module' };
      },
      (cwd) => {
        fs.mkdirSync(path.join(cwd, 'deps'));
        fs.writeFileSync(path.join(cwd, 'deps', 'installed'), '');
      },
    );
    expect(statuses).toEqual({ alpha: 'completed', beta: 'completed' });
  }, 180_000);

  it('still fail when the merged code is broken', async () => {
    const { statuses } = await run(['alpha', 'beta'], async ({ cwd }) => {
      await slowly();
      return has(cwd, 'alpha.txt') && has(cwd, 'beta.txt')
        ? { ok: false, reason: 'the two do not work together' }
        : { ok: true };
    });
    expect(Object.values(statuses).filter((status) => status === 'completed')).toHaveLength(1);
    expect(has(repo, 'alpha.txt') && has(repo, 'beta.txt')).toBe(false);
  }, 180_000);
});
