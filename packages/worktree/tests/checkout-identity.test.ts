import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { chmod, mkdir, mkdtemp, readFile, rename, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { WorktreeHandle } from '../src/index.js';
import { WorktreeManager } from '../src/worktree-manager.js';
import { GIT_ENV, makeRepo } from './manager-fixtures.js';

let root: string;
let elsewhere: string;
let wm: WorktreeManager;
let h: WorktreeHandle;
const git = (dir: string, ...args: string[]) =>
  execFileSync('git', args, { cwd: dir, env: GIT_ENV, encoding: 'utf8' }).trim();

/** The user has unsaved work here, and in another repository. */
beforeEach(async () => {
  root = await makeRepo();
  elsewhere = await mkdtemp(join(tmpdir(), 'wt-elsewhere-'));
  git(elsewhere, 'init', '-q', '-b', 'main');
  for (const dir of [root, elsewhere]) {
    await writeFile(join(dir, '.gitignore'), '.wrongstack/\n');
    await writeFile(join(dir, 'other.txt'), 'committed');
    git(dir, 'add', '-A');
    git(dir, 'commit', '-qm', 'base');
  }
  wm = new WorktreeManager({ projectRoot: root });
  h = await wm.allocate('task');
  await writeFile(join(h.dir, 'work.txt'), 'work');
});
afterEach(async () => {
  for (const dir of [root, elsewhere])
    await rm(dir, { force: true, recursive: true, maxRetries: 5 });
});

/** What a test or a command of the model can do to the folder it runs in. */
const attacks: Record<string, () => Promise<void>> = {
  'removes .git': () => rm(join(h.dir, '.git')),
  'points .git at the project': () => writeFile(join(h.dir, '.git'), `gitdir: ${root}/.git\n`),
  'points .git at another repository': () =>
    writeFile(join(h.dir, '.git'), `gitdir: ${elsewhere}/.git\n`),
  'replaces .git with a repository': async () => {
    await rm(join(h.dir, '.git'));
    git(h.dir, 'init', '-q');
  },
  'replaces the folder with a link': async () => {
    await rename(h.dir, `${h.dir}-moved`);
    await symlink(elsewhere, h.dir, process.platform === 'win32' ? 'junction' : 'dir');
  },
  'forges a circular gitdir targeting another repository (F3400)': async () => {
    const fakeGit = join(h.dir, '.fake-git');
    await mkdir(fakeGit, { recursive: true });
    await writeFile(join(fakeGit, 'gitdir'), `${join(h.dir, '.git')}\n`);
    await writeFile(join(fakeGit, 'HEAD'), 'ref: refs/heads/main\n');
    await writeFile(join(fakeGit, 'commondir'), `${join(elsewhere, '.git')}\n`);
    await writeFile(join(h.dir, '.git'), 'gitdir: .fake-git\n');
  },
};

async function dirty() {
  for (const dir of [root, elsewhere]) {
    await writeFile(join(dir, 'other.txt'), 'precious');
    await writeFile(join(dir, 'untracked.txt'), 'precious');
  }
  return [root, elsewhere].map((dir) => git(dir, 'rev-parse', 'HEAD'));
}

async function expectUntouched(heads: string[]) {
  for (const [index, dir] of [root, elsewhere].entries()) {
    expect(await readFile(join(dir, 'other.txt'), 'utf8')).toBe('precious');
    expect(await readFile(join(dir, 'untracked.txt'), 'utf8')).toBe('precious');
    expect(git(dir, 'branch', '--show-current')).toBe('main');
    expect(git(dir, 'rev-parse', 'HEAD')).toBe(heads[index]);
    expect(git(dir, 'diff', '--cached', '--name-only')).toBe('');
  }
}

describe.each(Object.keys(attacks))('a command in the worktree that %s', (name) => {
  it('does not make the commit of the task write anywhere else', async () => {
    await attacks[name]!();
    const heads = await dirty();
    expect(await wm.commitAll(h, 'task')).toMatchObject({
      committed: false,
      error: expect.any(String),
    });
    await expectUntouched(heads);
  }, 180_000);

  it('does not make the merge write anywhere else', async () => {
    expect((await wm.commitAll(h, 'task')).committed).toBe(true);
    await writeFile(join(root, 'moved.txt'), 'the base moved');
    git(root, 'add', 'moved.txt');
    git(root, 'commit', '-qm', 'moved');
    let heads: string[] = [];
    const result = await wm.merge(h, {
      verifyInWorktree: true,
      verify: async ({ cwd }) => {
        expect(cwd).toBe(h.dir);
        await attacks[name]!();
        heads = await dirty();
        return { ok: true };
      },
    });
    expect(heads).toHaveLength(2);
    expect(result.ok).toBe(false);
    await expectUntouched(heads);
    await wm.release(h, { keep: false });
    await expectUntouched(heads);
  }, 180_000);
});

it('checks the merge again when the commit is not what was checked', async () => {
  // A formatter in a pre-commit hook, for example.
  const hook = join(root, '.git', 'hooks', 'pre-commit');
  await mkdir(join(root, '.git', 'hooks'), { recursive: true });
  await writeFile(hook, '#!/bin/sh\nprintf formatted > work.txt\ngit add work.txt\n');
  await chmod(hook, 0o755);
  const verifiedTree = await wm.snapshotTree(h);
  expect(git(h.dir, 'diff', '--cached', '--name-only')).toBe('');
  expect((await wm.commitAll(h, 'task')).committed).toBe(true);
  const seen: unknown[] = [];
  const verify = async ({ cwd, unchanged }: { cwd: string; unchanged: boolean }) => {
    seen.push([unchanged, await readFile(join(cwd, 'work.txt'), 'utf8')]);
    return { ok: true };
  };
  expect((await wm.merge(h, { verifyInWorktree: true, verifiedTree, verify })).ok).toBe(true);
  expect(seen).toEqual([[false, 'formatted']]);
  expect(existsSync(join(root, 'work.txt'))).toBe(true);
}, 180_000);

it('knows a merge that is exactly what was checked, and assumes nothing without a proof', async () => {
  const verifiedTree = await wm.snapshotTree(h);
  await wm.commitAll(h, 'task');
  const seen: boolean[] = [];
  const verify = async ({ unchanged }: { unchanged: boolean }) => {
    seen.push(unchanged);
    return { ok: seen.length > 1 };
  };
  await wm.merge(h, { verify });
  await wm.merge(h, { verifiedTree, verify });
  expect(seen).toEqual([false, true]);
}, 180_000);
