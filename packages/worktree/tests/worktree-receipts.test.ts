import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { defaultRun } from '../src/worktree-git.js';
import { WorktreeManager } from '../src/worktree-manager.js';

let projectRoot: string;
function git(cwd: string, ...args: string[]) {
  return execFileSync('git', args, { cwd, encoding: 'utf8', timeout: 15_000 }).trim();
}

beforeEach(async () => {
  projectRoot = await mkdtemp(join(tmpdir(), 'worktree receipts-'));
  git(projectRoot, 'init', '-q', '-b', 'main');
  git(projectRoot, 'config', 'user.name', 'Test');
  git(projectRoot, 'config', 'user.email', 'test@example.com');
  git(projectRoot, 'commit', '-qm', 'init', '--allow-empty');
});
afterEach(async () => {
  await rm(projectRoot, { recursive: true, force: true, maxRetries: 5 });
});

it.each(['exit', 'throw', 'dirty', 'advanced', 'locked'])(
  'handles %s during destination recording',
  async (mode) => {
    let checkout = '';
    const wm = new WorktreeManager({
      projectRoot,
      run: async (args, cwd) => {
        if (args[0] === 'worktree' && args[1] === 'add') checkout = args[4] ?? '';
        if (args[0] === 'config' && args[2]?.endsWith('.wrongstackBase')) {
          if (mode === 'throw') throw new Error('injected metadata failure');
          if (mode === 'dirty') await writeFile(join(checkout, 'pending'), 'only copy');
          if (mode === 'advanced') git(checkout, 'commit', '-qm', 'new work', '--allow-empty');
          if (mode === 'locked') git(projectRoot, 'worktree', 'lock', checkout);
          return { code: 1, stdout: '', stderr: 'injected metadata failure' };
        }
        return defaultRun('git', args, cwd);
      },
    });
    const handle = await wm.allocate('allocation');
    expect(handle.status).toBe('failed');
    expect(handle.dir).toBe(checkout);
    const kept = !['exit', 'throw'].includes(mode);
    expect(existsSync(checkout)).toBe(kept);
    expect(Boolean(git(projectRoot, 'branch', '--list', handle.branch))).toBe(kept);
    expect(
      git(projectRoot, 'worktree', 'list', '--porcelain').includes(`refs/heads/${handle.branch}`),
    ).toBe(kept);
    expect(handle.lastError).toContain('injected metadata failure');
    if (kept) expect(handle.lastError).toMatch(/cleanup/i);
    if (mode === 'dirty')
      expect(await readFile(join(checkout, 'pending'), 'utf8')).toBe('only copy');
  },
  60_000,
);

it('checks the squash subject and tip on the local destination, not a matching tag', async () => {
  const wm = new WorktreeManager({ projectRoot });
  const h = await wm.allocate('same-name');
  git(projectRoot, 'update-ref', 'refs/tags/main', 'HEAD');
  await writeFile(join(h.dir, 'new'), 'worker');
  git(h.dir, 'add', 'new');
  git(h.dir, 'commit', '-qm', 'worker');
  expect((await wm.merge(h, { message: 'phase landed' })).ok).toBe(true);
  const tip = git(projectRoot, 'rev-parse', 'HEAD');
  expect(await wm.baseHead(h, 'phase landed')).toBe(tip);
  expect(await wm.baseHead(h)).toBe(tip);
  expect(await wm.baseHead(h, 'init')).toBeNull();
}, 180_000);

it('keeps the branch of a paused linked rebase even after the original commit landed', async () => {
  const wm = new WorktreeManager({ projectRoot });
  const fork = git(projectRoot, 'rev-parse', 'HEAD');
  await writeFile(join(projectRoot, 'work'), 'first');
  git(projectRoot, 'add', 'work');
  git(projectRoot, 'commit', '-qm', 'first');
  const h = await wm.allocate('paused');
  const source = git(h.dir, 'rev-parse', 'HEAD');
  git(projectRoot, 'switch', '-qc', 'divergent', fork);
  await writeFile(join(projectRoot, 'work'), 'second');
  git(projectRoot, 'add', 'work');
  git(projectRoot, 'commit', '-qm', 'second');
  git(projectRoot, 'switch', '-q', 'main');
  const result = await defaultRun('git', ['rebase', '--merge', 'divergent'], h.dir);
  expect(result.code).toBe(1);
  expect(git(h.dir, 'rev-parse', 'REBASE_HEAD')).toBe(source);
  expect(git(h.dir, 'branch', '--show-current')).toBe('');
  expect(await wm.removeBranch(h.branch)).toEqual({ removed: false });
  await wm.cleanupAllManaged();
  expect(git(projectRoot, 'rev-parse', '--verify', `refs/heads/${h.branch}`)).toBe(source);
  git(h.dir, 'rebase', '--abort');
  expect(git(h.dir, 'branch', '--show-current')).toBe(h.branch);
}, 180_000);

it('protects the bisect starting branch but allows cleanup of an unrelated orphan', async () => {
  const wm = new WorktreeManager({ projectRoot });
  for (const msg of ['middle', 'end']) git(projectRoot, 'commit', '-qm', msg, '--allow-empty');
  const h = await wm.allocate('bisecting');
  git(h.dir, 'bisect', 'start', 'HEAD', 'HEAD~2');
  expect(git(h.dir, 'branch', '--show-current')).toBe('');
  git(projectRoot, 'branch', 'wstack/ap/unused', 'HEAD');
  expect(await wm.removeBranch('wstack/ap/unused')).toEqual({ removed: true });
  expect(await wm.removeBranch(h.branch)).toEqual({ removed: false });
  git(h.dir, 'bisect', 'reset');
  expect(git(h.dir, 'branch', '--show-current')).toBe(h.branch);
}, 180_000);

it('restores a branch claimed by external Git between validation and deletion', async () => {
  const branch = 'wstack/ap/claimed';
  const checkout = join(projectRoot, 'claimed');
  const tip = git(projectRoot, 'rev-parse', 'HEAD');
  git(projectRoot, 'branch', branch, tip);
  const wm = new WorktreeManager({
    projectRoot,
    run: async (args, cwd) => {
      if (args[0] === 'update-ref' && args.includes('-d')) {
        git(projectRoot, 'worktree', 'add', '-q', checkout, branch);
      }
      return defaultRun('git', args, cwd);
    },
  });
  expect(await wm.removeBranch(branch)).toEqual({ removed: false });
  expect(git(checkout, 'rev-parse', '--verify', 'HEAD')).toBe(tip);
}, 180_000);

it('records exact integration proof for independently applied changes', async () => {
  const wm = new WorktreeManager({ projectRoot });
  const h = await wm.allocate('already-landed');
  for (const dir of [h.dir, projectRoot]) {
    await writeFile(join(dir, 'shared'), 'same patch');
    git(dir, 'add', 'shared');
    git(dir, 'commit', '-qm', dir === projectRoot ? 'independent' : 'worker');
  }
  const tip = git(projectRoot, 'rev-parse', 'HEAD');
  expect(git(h.dir, 'rev-parse', 'HEAD')).not.toBe(tip);
  expect((await wm.merge(h)).ok).toBe(true);
  expect(git(projectRoot, 'rev-parse', 'HEAD')).toBe(tip);
  await wm.release(h);
  expect(existsSync(h.dir)).toBe(false);
  expect(git(projectRoot, 'branch', '--list', h.branch)).toBe('');
}, 180_000);

it('does not trust nothing-to-commit text when the patch is not on base', async () => {
  const wm = new WorktreeManager({
    projectRoot,
    run: async (args, cwd) => {
      if (args.includes('commit')) return { code: 1, stdout: 'nothing to commit', stderr: '' };
      return defaultRun('git', args, cwd);
    },
  });
  const h = await wm.allocate('not-landed');
  await writeFile(join(h.dir, 'file'), 'new');
  git(h.dir, 'add', 'file');
  git(h.dir, 'commit', '-qm', 'worker');
  expect((await wm.merge(h)).ok).toBe(false);
  await wm.release(h);
  expect(await readFile(join(h.dir, 'file'), 'utf8')).toBe('new');
}, 180_000);
