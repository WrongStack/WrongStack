import { spawnSync } from 'node:child_process';
import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import { describe, expect, it } from 'vitest';
import { WorktreeManager, type RunResult } from '../src/worktree-manager.js';
import { GIT_ENV, gitAvailable, makeRepo, PROJ } from './manager-fixtures.js';
describe.skipIf(!gitAvailable)('WorktreeManager (real repo)', () => {
  it('allocate → commitAll → squash-merge lands the change on base', async () => {
    const base = await makeRepo();
    try {
      const wm = new WorktreeManager({ projectRoot: base });
      const h = await wm.allocate('phase-1', { slugHint: 'feature' });
      expect(h.status).toBe('active');
      const dotGit = await fs.stat(path.join(h.dir, '.git'));
      expect(dotGit.isFile()).toBe(true);

      await fs.writeFile(path.join(h.dir, 'new.txt'), 'hello\n');
      const c = await wm.commitAll(h, 'feat: add new.txt');
      expect(c.committed).toBe(true);
      expect(h.files).toBeGreaterThanOrEqual(1);
      expect(h.insertions).toBeGreaterThanOrEqual(1);

      const m = await wm.merge(h, { squash: true });
      expect(m.ok).toBe(true);
      expect(h.status).toBe('merged');

      // file is present on the base branch working tree
      const onBase = await fs.readFile(path.join(base, 'new.txt'), 'utf8');
      expect(onBase.replace(/\r/g, '')).toBe('hello\n');

      await wm.release(h, { keep: false });
      // Removed from the registry (deterministic). The on-disk removal is
      // `git worktree remove --force`, whose timing is OS-dependent on Windows,
      // so we don't assert the directory is gone here.
      expect(wm.get('phase-1')).toBeUndefined();
    } finally {
      await fs.rm(base, { recursive: true, force: true });
    }
  }, 120_000);

  it('no-ff merge (squash:false) succeeds with no git identity configured', async () => {
    const base = await makeRepo();
    // Hide identity the way a fresh CI container looks: empty GIT_CONFIG_GLOBAL
    // + no system config + no GIT_AUTHOR_*/GIT_COMMITTER_* env. The manager's
    // git children inherit process.env via buildChildEnv, so this makes the
    // in-test manager identity-less. Restored in `finally` (vitest's default
    // forks pool = per-file process, so the mutation cannot leak across files).
    const saved = { ...process.env };
    const emptyGlobalConfig = path.join(base, 'empty-gitconfig');
    await fs.writeFile(emptyGlobalConfig, '', 'utf8');
    delete process.env['GIT_AUTHOR_NAME'];
    delete process.env['GIT_AUTHOR_EMAIL'];
    delete process.env['GIT_COMMITTER_NAME'];
    delete process.env['GIT_COMMITTER_EMAIL'];
    process.env['GIT_CONFIG_GLOBAL'] = emptyGlobalConfig;
    process.env['GIT_CONFIG_NOSYSTEM'] = '1';
    try {
      const wm = new WorktreeManager({ projectRoot: base });
      const h = await wm.allocate('p', { slugHint: 'noff-identity' });
      await fs.writeFile(path.join(h.dir, 'new.txt'), 'hello\n', 'utf8');
      const c = await wm.commitAll(h, 'feat: add new.txt');
      expect(c.committed).toBe(true);

      const m = await wm.merge(h, { squash: false });
      // Regression: `git merge --no-ff` creates its merge commit directly.
      // Without the identity fallback on the merge argv it failed with
      // "Committer identity unknown" and was misreported as
      // { conflict: true } with the handle parked needs-review.
      expect(m.ok).toBe(true);
      expect(m.conflict).not.toBe(true);
      expect(h.status).toBe('merged');
      const onBase = await fs.readFile(path.join(base, 'new.txt'), 'utf8');
      expect(onBase.replace(/\r/g, '')).toBe('hello\n');

      await wm.release(h, { keep: false });
      expect(wm.get('p')).toBeUndefined();
    } finally {
      process.env = saved;
      await fs.rm(base, { recursive: true, force: true });
    }
  }, 120_000);

  it('release({keep:false}) on a removal failure keeps the handle and reports kept:true', async () => {
    const base = await makeRepo();
    try {
      const events: Array<{ name: string; payload: any }> = [];
      const fakeBus = {
        emit: (name: string, payload: any) => events.push({ name, payload }),
      } as any;
      const wm = new WorktreeManager({ projectRoot: base, events: fakeBus });
      const h = await wm.allocate('p', { slugHint: 'locked-release' });
      await fs.writeFile(path.join(h.dir, 'work.txt'), 'precious\n', 'utf8');
      await wm.commitAll(h, 'feat: still on disk');

      // A locked worktree fails `worktree remove --force` on real git
      // ("cannot remove a locked working tree; use 'remove -f -f'"), so the
      // checkout, branch, and commits all remain on disk. Regression: the
      // handle used to be dropped and worktree.released reported kept:false
      // while nothing had actually been removed.
      spawnSync('git', ['-C', base, 'worktree', 'lock', h.dir], { stdio: 'ignore' });
      await wm.release(h, { keep: false });

      expect(wm.get('p')).toBeDefined();
      const rel = events.find((e) => e.name === 'worktree.released');
      expect(rel?.payload['kept']).toBe(true);
      expect(
        await fs
          .stat(h.dir)
          .then(() => true)
          .catch(() => false),
      ).toBe(true);
      // git refuses to delete a branch checked out in a registered worktree,
      // so the branch must survive a failed removal too.
      const ref = spawnSync(
        'git',
        ['-C', base, 'rev-parse', '--verify', '--quiet', `${h.branch}^{commit}`],
        { stdio: 'ignore' },
      );
      expect(ref.status).toBe(0);

      spawnSync('git', ['-C', base, 'worktree', 'unlock', h.dir], { stdio: 'ignore' });
    } finally {
      await fs.rm(base, { recursive: true, force: true });
    }
  }, 120_000);

  it('removeOne keeps the handle and branch when the removal fails (locked worktree)', async () => {
    const base = await makeRepo();
    try {
      const wm = new WorktreeManager({ projectRoot: base });
      const locked = await wm.allocate('locked', { slugHint: 'locked-rm' });
      spawnSync('git', ['-C', base, 'worktree', 'lock', locked.dir], { stdio: 'ignore' });

      const r = await wm.removeOne(locked.dir, locked.branch);
      expect(r.removed).toBe(false);
      expect(wm.get('locked')).toBeDefined();
      const ref = spawnSync(
        'git',
        ['-C', base, 'rev-parse', '--verify', '--quiet', `${locked.branch}^{commit}`],
        { stdio: 'ignore' },
      );
      expect(ref.status).toBe(0);

      // Control: an unlocked worktree is removed normally, handle dropped.
      const free = await wm.allocate('free', { slugHint: 'free-rm' });
      const ok = await wm.removeOne(free.dir, free.branch);
      expect(ok.removed).toBe(true);
      expect(wm.get('free')).toBeUndefined();

      spawnSync('git', ['-C', base, 'worktree', 'unlock', locked.dir], { stdio: 'ignore' });
    } finally {
      await fs.rm(base, { recursive: true, force: true });
    }
  }, 120_000);

  it('removeBranch deletes a branch-only orphan but not a checked-out branch', async () => {
    const base = await makeRepo();
    try {
      const wm = new WorktreeManager({ projectRoot: base });
      spawnSync('git', ['-C', base, 'branch', 'wstack/ap/leftover'], { stdio: 'ignore' });
      const held = await wm.allocate('held', { slugHint: 'held-br' });
      const hasRef = (b: string) =>
        spawnSync('git', ['-C', base, 'rev-parse', '--verify', '--quiet', `${b}^{commit}`], {
          stdio: 'ignore',
        }).status === 0;

      expect(await wm.removeBranch('wstack/ap/leftover')).toEqual({ removed: true });
      expect(hasRef('wstack/ap/leftover')).toBe(false);
      // git refuses a branch a worktree still has checked out.
      expect(await wm.removeBranch(held.branch)).toEqual({ removed: false });
      expect(hasRef(held.branch)).toBe(true);
    } finally {
      await fs.rm(base, { recursive: true, force: true });
    }
  }, 120_000);

  it('allocate after commitAll returns the same worktree (committing is a live state)', async () => {
    const base = await makeRepo();
    try {
      const wm = new WorktreeManager({ projectRoot: base });
      const h1 = await wm.allocate('p', { slugHint: 'idem' });
      await fs.writeFile(path.join(h1.dir, 'work.txt'), 'work\n', 'utf8');
      await wm.commitAll(h1, 'feat: committed, not yet merged');

      // Regression: 'committing' is a live, owned state (webui-server's
      // ACTIVE_STATUSES already includes it). Re-allocation used to fall
      // through the reuse guard and mint a duplicate checkout + branch while
      // the manager forgot the original — orphaning the committed-but-
      // unmerged first checkout until /worktree clean.
      const h2 = await wm.allocate('p', { slugHint: 'idem' });
      expect(h2.id).toBe(h1.id);
      expect(h2.dir).toBe(h1.dir);
      expect(h2.branch).toBe(h1.branch);
      expect(wm.get('p')?.id).toBe(h1.id);

      // Boundary: once the unit of work is merged, a repeat allocate mints a
      // fresh worktree — the merged one is complete.
      const m = await wm.merge(h1, { squash: true });
      expect(m.ok).toBe(true);
      const h3 = await wm.allocate('p', { slugHint: 'idem' });
      expect(h3.id).not.toBe(h1.id);
      expect(h3.status).toBe('active');
    } finally {
      await fs.rm(base, { recursive: true, force: true });
    }
  }, 120_000);

  it('gated concurrent allocate() for one owner shares a single checkout', async () => {
    // Regression: the reuse guard ran before the base-branch detection await,
    // so two concurrent allocate() calls for the same owner both passed it
    // and each minted its own worktree + branch — the first checkout/branch
    // orphaned on disk and invisible to release(). The guard re-runs after
    // the await, so the second caller adopts the in-flight handle.
    const calls: Array<{ args: string[]; cwd: string }> = [];
    let parked: (() => void) | undefined;
    const wm = new WorktreeManager({
      projectRoot: PROJ,
      run: async (args, cwd): Promise<RunResult> => {
        calls.push({ args, cwd });
        if (args[0] === 'rev-parse' && args[1] === '--abbrev-ref' && !parked) {
          // Park the first caller inside base-branch detection until the test
          // confirms the second call is in flight.
          await new Promise<void>((resolve) => {
            parked = resolve;
          });
        }
        return { code: 0, stdout: 'main', stderr: '' };
      },
    });
    const first = wm.allocate('owner', { slugHint: 'gated' });
    await new Promise((r) => setImmediate(r));
    expect(parked).toBeTypeOf('function');
    const second = wm.allocate('owner', { slugHint: 'gated' });
    await new Promise((r) => setImmediate(r));
    parked?.();
    const [h1, h2] = await Promise.all([first, second]);

    expect(h1.id).toBe(h2.id);
    const adds = calls.filter((c) => c.args[0] === 'worktree' && c.args[1] === 'add');
    expect(adds).toHaveLength(1);
    expect(wm.list()).toHaveLength(1);
    expect(wm.get('owner')?.status).toBe('active');
  });

  it('commitAll on a clean tree returns committed:false', async () => {
    const base = await makeRepo();
    try {
      const wm = new WorktreeManager({ projectRoot: base });
      const h = await wm.allocate('p', { slugHint: 'noop' });
      const c = await wm.commitAll(h, 'nothing');
      expect(c.committed).toBe(false);
    } finally {
      await fs.rm(base, { recursive: true, force: true });
    }
  }, 120_000);

  it('conflicting merge → needs-review, run not aborted, worktree kept', async () => {
    const base = await makeRepo();
    try {
      const wm = new WorktreeManager({ projectRoot: base });
      const h = await wm.allocate('p', { slugHint: 'conflict' });

      // Worktree edits line2.
      await fs.writeFile(path.join(h.dir, 'seed.txt'), 'line1\nWORKTREE\nline3\n');
      await wm.commitAll(h, 'edit on branch');

      // Base also edits line2 → conflict on squash-merge.
      await fs.writeFile(path.join(base, 'seed.txt'), 'line1\nBASE\nline3\n');
      spawnSync('git', ['-C', base, 'commit', '-aqm', 'edit on base'], {
        stdio: 'ignore',
        env: GIT_ENV,
      });

      const m = await wm.merge(h, { squash: true });
      // Critical semantics: the conflict is detected, the run is not aborted,
      // and the worktree is parked for review.
      expect(m.ok).toBe(false);
      expect(m.conflict).toBe(true);
      expect(h.status).toBe('needs-review');
      // Conflict-FILE listing is best-effort — git's machine-readable conflict
      // reporting varies by version/config/runner — so we only require it to
      // name seed.txt when it reported anything at all. (parseConflictPaths is
      // unit-tested separately for the documented output format.)
      if (m.conflictFiles && m.conflictFiles.length > 0) {
        expect(m.conflictFiles).toContain('seed.txt');
      }

      // release keeps a needs-review worktree on disk regardless of keep flag
      await wm.release(h, { keep: false });
      const stat = await fs.stat(h.dir);
      expect(stat.isDirectory()).toBe(true);
    } finally {
      await fs.rm(base, { recursive: true, force: true });
    }
  }, 120_000);

  it('resolve callback clears the conflict → merge lands on base (resolved)', async () => {
    const base = await makeRepo();
    try {
      const wm = new WorktreeManager({ projectRoot: base });
      const h = await wm.allocate('p', { slugHint: 'resolve-ok' });

      await fs.writeFile(path.join(h.dir, 'seed.txt'), 'line1\nWORKTREE\nline3\n');
      await wm.commitAll(h, 'edit on branch');
      await fs.writeFile(path.join(base, 'seed.txt'), 'line1\nBASE\nline3\n');
      spawnSync('git', ['-C', base, 'commit', '-aqm', 'edit on base'], {
        stdio: 'ignore',
        env: GIT_ENV,
      });

      let sawConflict: string[] | undefined;
      const m = await wm.merge(h, {
        squash: true,
        resolve: async ({ conflictFiles, cwd }) => {
          sawConflict = conflictFiles;
          // Resolve by combining both sides and removing every marker.
          await fs.writeFile(path.join(cwd, 'seed.txt'), 'line1\nBASE+WORKTREE\nline3\n');
          return true;
        },
      });

      expect(m.ok).toBe(true);
      expect(m.resolved).toBe(true);
      expect(h.status).toBe('merged');
      // `resolved: true` only comes from opts.resolve, so the callback ran.
      expect(sawConflict).toContain('seed.txt');
      const onBase = await fs.readFile(path.join(base, 'seed.txt'), 'utf8');
      expect(onBase.replace(/\r/g, '')).toBe('line1\nBASE+WORKTREE\nline3\n');
    } finally {
      await fs.rm(base, { recursive: true, force: true });
    }
  }, 120_000);

  it('baseHead + revertBaseTo undo a resolved squash-merge back to the captured tip', async () => {
    const base = await makeRepo();
    try {
      const wm = new WorktreeManager({ projectRoot: base });
      const h = await wm.allocate('p', { slugHint: 'revert-resolved' });

      await fs.writeFile(path.join(h.dir, 'seed.txt'), 'line1\nWORKTREE\nline3\n');
      await wm.commitAll(h, 'edit on branch');
      await fs.writeFile(path.join(base, 'seed.txt'), 'line1\nBASE\nline3\n');
      spawnSync('git', ['-C', base, 'commit', '-aqm', 'edit on base'], {
        stdio: 'ignore',
        env: GIT_ENV,
      });

      // Capture the base tip BEFORE the merge (the revert target).
      const preSha = await wm.baseHead(h);
      expect(preSha).toBeTruthy();

      const m = await wm.merge(h, {
        squash: true,
        resolve: async ({ cwd }) => {
          await fs.writeFile(path.join(cwd, 'seed.txt'), 'line1\nBASE+WORKTREE\nline3\n');
          return true;
        },
      });
      expect(m.ok).toBe(true);
      expect(m.resolved).toBe(true);
      // The squash-resolution commit advanced base.
      const after = spawnSync('git', ['-C', base, 'log', '-1', '--pretty=%H'], {
        encoding: 'utf8',
        env: GIT_ENV,
      });
      expect(after.stdout.trim()).not.toBe(preSha);

      // Revert undoes it: base tip + tree are back to the pre-merge state.
      expect(await wm.revertBaseTo(h, preSha!)).toBe(true);
      const reverted = spawnSync('git', ['-C', base, 'log', '-1', '--pretty=%H'], {
        encoding: 'utf8',
        env: GIT_ENV,
      });
      expect(reverted.stdout.trim()).toBe(preSha);
      const onBase = await fs.readFile(path.join(base, 'seed.txt'), 'utf8');
      expect(onBase.replace(/\r/g, '')).toBe('line1\nBASE\nline3\n');
    } finally {
      await fs.rm(base, { recursive: true, force: true });
    }
  }, 120_000);

  it('revertBaseTo restores the captured tip when only untracked files dirty the tree', async () => {
    // Post-merge verification writes an untracked artifact and then fails.
    // Untracked files survive `reset --hard`, so the rollback must still
    // restore the captured base SHA — and leave the artifact on disk for
    // inspection (the regression scenario the dirty-tree guard regressed on).
    const base = await makeRepo();
    try {
      const wm = new WorktreeManager({ projectRoot: base });
      const h = await wm.allocate('p', { slugHint: 'revert-untracked' });

      await fs.writeFile(path.join(h.dir, 'seed.txt'), 'line1\nWORKTREE\nline3\n');
      await wm.commitAll(h, 'edit on branch');
      await fs.writeFile(path.join(base, 'seed.txt'), 'line1\nBASE\nline3\n');
      spawnSync('git', ['-C', base, 'commit', '-aqm', 'edit on base'], {
        stdio: 'ignore',
        env: GIT_ENV,
      });

      const preSha = await wm.baseHead(h);
      expect(preSha).toBeTruthy();

      const m = await wm.merge(h, {
        squash: true,
        resolve: async ({ cwd }) => {
          await fs.writeFile(path.join(cwd, 'seed.txt'), 'line1\nBASE+WORKTREE\nline3\n');
          return true;
        },
      });
      expect(m.ok).toBe(true);
      expect(m.resolved).toBe(true);

      // Verification dirties the tree with an untracked artifact before failing.
      await fs.writeFile(path.join(base, 'verify-artifact.log'), 'regression evidence\n');
      expect(await wm.revertBaseTo(h, preSha!)).toBe(true);

      // Base tip is back at the captured pre-merge commit…
      const reverted = spawnSync('git', ['-C', base, 'log', '-1', '--pretty=%H'], {
        encoding: 'utf8',
        env: GIT_ENV,
      });
      expect(reverted.stdout.trim()).toBe(preSha);
      const onBase = await fs.readFile(path.join(base, 'seed.txt'), 'utf8');
      expect(onBase.replace(/\r/g, '')).toBe('line1\nBASE\nline3\n');
      // …while the untracked verification output is preserved.
      const artifact = await fs.readFile(path.join(base, 'verify-artifact.log'), 'utf8');
      expect(artifact).toContain('regression evidence');
    } finally {
      await fs.rm(base, { recursive: true, force: true });
    }
  }, 120_000);

  it('revertBaseTo refuses on tracked edits so verification output is never destroyed', async () => {
    // When verification MODIFIES a tracked file before failing, the hard reset
    // would silently destroy those edits — the guard must refuse (false), which
    // the SDD caller treats as a hard-stop, leaving the base tip untouched.
    const base = await makeRepo();
    try {
      const wm = new WorktreeManager({ projectRoot: base });
      const h = await wm.allocate('p', { slugHint: 'revert-tracked' });

      await fs.writeFile(path.join(h.dir, 'seed.txt'), 'line1\nWORKTREE\nline3\n');
      await wm.commitAll(h, 'edit on branch');
      await fs.writeFile(path.join(base, 'seed.txt'), 'line1\nBASE\nline3\n');
      spawnSync('git', ['-C', base, 'commit', '-aqm', 'edit on base'], {
        stdio: 'ignore',
        env: GIT_ENV,
      });

      const preSha = await wm.baseHead(h);
      expect(preSha).toBeTruthy();

      const m = await wm.merge(h, {
        squash: true,
        resolve: async ({ cwd }) => {
          await fs.writeFile(path.join(cwd, 'seed.txt'), 'line1\nBASE+WORKTREE\nline3\n');
          return true;
        },
      });
      expect(m.ok).toBe(true);

      // Verification edits a TRACKED file before failing — rollback must refuse.
      await fs.writeFile(path.join(base, 'seed.txt'), 'line1\nEDITED BY VERIFICATION\nline3\n');
      expect(await wm.revertBaseTo(h, preSha!)).toBe(false);

      // The base tip is NOT rolled back (the merge commit is still in place)
      // and the tracked edit survives untouched.
      const tip = spawnSync('git', ['-C', base, 'log', '-1', '--pretty=%H'], {
        encoding: 'utf8',
        env: GIT_ENV,
      });
      expect(tip.stdout.trim()).not.toBe(preSha);
      const onBase = await fs.readFile(path.join(base, 'seed.txt'), 'utf8');
      expect(onBase).toContain('EDITED BY VERIFICATION');
    } finally {
      await fs.rm(base, { recursive: true, force: true });
    }
  }, 120_000);
});
