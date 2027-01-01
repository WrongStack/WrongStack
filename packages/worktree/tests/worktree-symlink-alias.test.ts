import { execFileSync } from 'node:child_process';
import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { describe, expect, it } from 'vitest';
import { holdManagedWorktree, isManagedWorktreeHeld } from '../src/worktree-hold.js';
import { WorktreeManager } from '../src/worktree-manager.js';

function git(cwd: string, args: string[]): string {
  return execFileSync('git', args, {
    cwd,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  }).trim();
}

describe('worktree symlink/junction alias equivalence', () => {
  it('recognizes an active same-process hold when queried via its physical path', async () => {
    const base = await fs.mkdtemp(path.join(os.tmpdir(), 'wt-hold-alias-'));
    const realRoot = path.join(base, 'real');
    const aliasRoot = path.join(base, 'alias');
    const realWorktrees = path.join(realRoot, '.wrongstack', 'worktrees');
    const aliasWorktrees = path.join(aliasRoot, '.wrongstack', 'worktrees');
    const realDir = path.join(realWorktrees, 'goal-1');
    const aliasDir = path.join(aliasWorktrees, 'goal-1');
    let release: (() => Promise<void>) | undefined;
    try {
      await fs.mkdir(realDir, { recursive: true });
      await fs.symlink(realRoot, aliasRoot, process.platform === 'win32' ? 'junction' : 'dir');

      release = await holdManagedWorktree(aliasWorktrees, aliasDir, 'goal:1');
      expect(await isManagedWorktreeHeld(aliasWorktrees, realDir)).toBe(true);
      await release();
      release = undefined;
      expect(await isManagedWorktreeHeld(aliasWorktrees, realDir)).toBe(false);
    } finally {
      if (release) await release();
      await fs.rm(base, { recursive: true, force: true }).catch(() => {});
    }
  });

  it('lists, merges, and releases managed worktrees when projectRoot is a symlink/junction alias', async () => {
    const base = await fs.mkdtemp(path.join(os.tmpdir(), 'wt-mgr-alias-'));
    const realRepo = path.join(base, 'real-repo');
    const aliasRepo = path.join(base, 'alias-repo');
    try {
      await fs.mkdir(realRepo, { recursive: true });
      git(realRepo, ['init', '-b', 'main']);
      git(realRepo, ['config', 'user.email', 'a@test']);
      git(realRepo, ['config', 'user.name', 'A']);
      git(realRepo, ['config', 'commit.gpgsign', 'false']);
      await fs.writeFile(path.join(realRepo, '.gitignore'), '.wrongstack/\n');
      await fs.writeFile(path.join(realRepo, 'a.txt'), 'v0\n');
      git(realRepo, ['add', '.']);
      git(realRepo, ['commit', '-m', 'init']);
      await fs.symlink(realRepo, aliasRepo, process.platform === 'win32' ? 'junction' : 'dir');

      const mgr = new WorktreeManager({ projectRoot: aliasRepo });
      const handle = await mgr.allocate('task-1');
      expect((await mgr.listManaged()).worktrees).toHaveLength(1);

      await fs.writeFile(path.join(handle.dir, 'b.txt'), 'from alias worktree\n');
      expect(await mgr.commitAll(handle, 'add b.txt')).toMatchObject({ committed: true });
      const merged = await mgr.merge(handle);
      expect(merged.ok).toBe(true);

      await mgr.release(handle);
      expect((await mgr.listManaged()).worktrees).toHaveLength(0);
    } finally {
      await fs.rm(base, { recursive: true, force: true }).catch(() => {});
    }
  });
});
