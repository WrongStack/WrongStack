import { execFileSync } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { defaultRun } from '../src/worktree-git.js';
import { WorktreeManager } from '../src/worktree-manager.js';

function git(cwd: string, ...args: string[]) {
  return execFileSync('git', args, { cwd, encoding: 'utf8', timeout: 15_000 }).trim();
}

let projectRoot: string;
const manager = () => new WorktreeManager({ projectRoot });

beforeEach(async () => {
  projectRoot = await mkdtemp(join(tmpdir(), 'wt safety-'));
  git(projectRoot, 'init', '-q', '-b', 'main');
  git(projectRoot, 'config', 'user.name', 'Test');
  git(projectRoot, 'config', 'user.email', 'test@example.com');
  git(projectRoot, 'commit', '-qm', 'init', '--allow-empty');
});
afterEach(async () => {
  await rm(projectRoot, { recursive: true, force: true, maxRetries: 5 });
});

async function workerCommit() {
  const h = await manager().allocate('worker');
  expect(h.status).toBe('active');
  await writeFile(join(h.dir, 'work'), 'independent');
  git(h.dir, 'add', 'work');
  git(h.dir, 'commit', '-qm', 'worker commit');
  return h;
}

describe('worktree safety across manager instances', () => {
  it('refuses a switched destination without switching it back or accepting an override', async () => {
    const h = await workerCommit();
    const initial = git(projectRoot, 'rev-parse', 'HEAD');
    git(projectRoot, 'switch', '-qc', 'unrelated');
    expect((await manager().mergeBranch(h.branch)).ok).toBe(false);
    expect((await manager().mergeBranch(h.branch, 'unrelated')).ok).toBe(false);
    expect((await manager().merge(h)).ok).toBe(false);
    expect(git(projectRoot, 'branch', '--show-current')).toBe('unrelated');
    expect(git(projectRoot, 'rev-parse', 'HEAD')).toBe(initial);
    expect(git(projectRoot, 'rev-parse', 'main')).toBe(initial);
  }, 180_000);

  it('blocks manual merge on untracked source work even with status.showUntrackedFiles=no', async () => {
    const h = await workerCommit();
    git(h.dir, 'config', 'status.showUntrackedFiles', 'no');
    await writeFile(join(h.dir, 'pending'), 'only copy');
    expect((await manager().mergeBranch(h.branch)).reason).toMatch(/uncommitted/);
    expect((await manager().merge(h)).ok).toBe(false);
    expect(git(projectRoot, 'log', '-1', '--format=%s')).toBe('init');
  }, 180_000);

  it('preserves independent commits, dirty checkouts and branch-only orphans on cleanup', async () => {
    const h = await workerCommit();
    const dirty = await manager().allocate('dirty');
    await writeFile(join(dirty.dir, 'pending'), 'only copy');
    const orphan = 'wstack/ap/orphan';
    git(projectRoot, 'branch', orphan, h.branch);
    expect((await manager().cleanupStale()).removed).toBe(0);
    expect((await manager().removeOne(h.dir, h.branch)).removed).toBe(false);
    expect((await manager().removeBranch(orphan)).removed).toBe(false);
    await manager().release(h);
    expect(await readFile(join(dirty.dir, 'pending'), 'utf8')).toBe('only copy');
    expect(git(h.dir, 'rev-parse', 'HEAD')).toBe(git(projectRoot, 'rev-parse', orphan));
  }, 180_000);

  it('recognizes work committed by a worker before commitAll', async () => {
    const h = await workerCommit();
    const wm = manager();
    const attached = await wm.adopt('worker', h);
    expect(await wm.commitAll(attached, 'no more changes')).toMatchObject({ committed: true });
    expect(attached.sha).toBe(git(h.dir, 'rev-parse', 'HEAD'));
    expect((await wm.merge(attached)).ok).toBe(true);
    await wm.release(attached);
    expect(await readFile(join(projectRoot, 'work'), 'utf8')).toBe('independent');
    expect((await manager().listManaged()).branches).not.toContain(h.branch);
  }, 180_000);

  it('refuses a detached source and keeps the checkout on cleanup', async () => {
    const h = await workerCommit();
    git(h.dir, 'switch', '-q', '--detach');
    await writeFile(join(h.dir, 'pending'), 'only copy');
    expect((await manager().mergeBranch(h.branch)).ok).toBe(false);
    expect((await manager().cleanupAllManaged()).removed).toBe(0);
    expect(await readFile(join(h.dir, 'pending'), 'utf8')).toBe('only copy');
  }, 180_000);

  it('requires an explicit matching target for a legacy branch', async () => {
    const h = await workerCommit();
    git(projectRoot, 'config', '--local', '--unset', `branch.${h.branch}.wrongstackBase`);
    expect((await manager().mergeBranch(h.branch)).ok).toBe(false);
    expect((await manager().mergeBranch(h.branch, 'main')).ok).toBe(true);
    expect(await readFile(join(projectRoot, 'work'), 'utf8')).toBe('independent');
    expect((await manager().cleanupAllManaged()).removed).toBe(1);
  }, 180_000);

  it('keeps ignored child worktrees when cleaning a parent workspace', async () => {
    await writeFile(join(projectRoot, '.gitignore'), '.wrongstack/\n');
    git(projectRoot, 'add', '.gitignore');
    git(projectRoot, 'commit', '-qm', 'ignore nested workspaces');
    const parent = await manager().allocate('parent');
    const child = await new WorktreeManager({ projectRoot: parent.dir }).allocate('child');
    await writeFile(join(child.dir, 'pending'), 'only copy');
    await manager().cleanupAllManaged();
    expect(await readFile(join(child.dir, 'pending'), 'utf8')).toBe('only copy');
  }, 180_000);

  it('keeps a branch advanced between the last check and Git deletion', async () => {
    const h = await workerCommit();
    const orphan = 'wstack/ap/advanced';
    git(projectRoot, 'branch', orphan, 'main');
    const wm = new WorktreeManager({
      projectRoot,
      run: async (args, cwd) => {
        if (args.includes(`refs/heads/${orphan}`) && args[0] === 'update-ref') {
          git(projectRoot, 'update-ref', `refs/heads/${orphan}`, h.branch);
        }
        return defaultRun('git', args, cwd);
      },
    });
    expect(await wm.removeBranch(orphan)).toEqual({ removed: false });
    expect(git(projectRoot, 'rev-parse', orphan)).toBe(git(h.dir, 'rev-parse', 'HEAD'));
  }, 180_000);

  it('only cleans the exact squash-merged revision, not later commits', async () => {
    const h = await workerCommit();
    expect((await manager().mergeBranch(h.branch)).ok).toBe(true);
    git(h.dir, 'commit', '-qm', 'later', '--allow-empty');
    expect((await manager().cleanupAllManaged()).removed).toBe(0);
    expect(git(h.dir, 'log', '-1', '--format=%s')).toBe('later');
  }, 180_000);
});
