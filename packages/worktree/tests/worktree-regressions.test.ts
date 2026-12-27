import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import { describe, expect, it } from 'vitest';
import { listGitWorktrees } from '../src/git-worktree-list.js';
import { assertSafePath, parseConflictPaths, WorktreeManager } from '../src/worktree-manager.js';
import { gitSafetyFixture } from './git-safety-fixture.js';
import { PROJ, stubRunner } from './manager-fixtures.js';

// gitSafetyFixture returns the original OID for rev-parse in the destination.
const destinationTree = 'b'.repeat(40);
it.each([undefined, destinationTree, 'd'.repeat(40)])(
  'only compares the candidate tree with a supplied baseline: %s',
  async (verifiedTree) => {
    const { run, calls } = stubRunner((args) => ({
      code: 0,
      stdout: args[0] === 'rev-parse' ? 'main' : '',
      stderr: '',
    }));
    const manager = new WorktreeManager({ projectRoot: PROJ, run });
    const handle = await manager.allocate('tree-check');
    let compared: boolean | undefined;
    const result = await manager.merge(handle, {
      ...(verifiedTree ? { verifiedTree } : {}),
      verify: async ({ unchanged }) => {
        compared = unchanged;
        return { ok: false, reason: 'stop before publication' };
      },
    });
    expect(result).toMatchObject({ ok: false, stderr: 'stop before publication' });
    expect(compared).toBe(verifiedTree === destinationTree);
    expect(calls.filter(({ args }) => args.some((arg) => arg.endsWith('^{tree}')))).toHaveLength(
      verifiedTree ? 1 : 0,
    );
  },
);

describe('parseConflictPaths', () => {
  it('extracts conflicted files from git merge stdout', () => {
    const output = [
      'Auto-merging seed.txt',
      'CONFLICT (content): Merge conflict in seed.txt',
      'Auto-merging dir/app.ts',
      'CONFLICT (add/add): Merge conflict in dir/app.ts',
      'Squash commit -- not updating HEAD',
    ].join('\n');
    expect(parseConflictPaths(output)).toEqual(['seed.txt', 'dir/app.ts']);
  });

  it('returns [] when there are no conflict lines', () => {
    expect(parseConflictPaths('Auto-merging x\nFast-forward')).toEqual([]);
  });

  it('dedupes repeated paths and trims trailing whitespace', () => {
    const output =
      'CONFLICT (content): Merge conflict in a.txt  \nCONFLICT (content): Merge conflict in a.txt';
    expect(parseConflictPaths(output)).toEqual(['a.txt']);
  });
});

describe('assertSafePath', () => {
  it('allows paths inside the root', () => {
    expect(() =>
      assertSafePath(path.join(PROJ, '.wrongstack', 'worktrees', 'x'), PROJ),
    ).not.toThrow();
  });
  it('rejects escapes', () => {
    expect(() => assertSafePath('/etc/evil', PROJ)).toThrow(/escapes project root/);
  });
});

describe('F23 regressions — cleanupAllManaged survival, conflict resolution staging, linked subagent filtering', () => {
  it('cleanupAllManaged preserves handles and branches for checkouts whose removal failed', async () => {
    let lockedDir = '';
    let lockedBranch = '';
    let freeDir = '';
    let freeBranch = '';
    const deletedBranches: string[] = [];
    const releasedEvents: Array<Record<string, unknown>> = [];

    const safety = gitSafetyFixture();
    const wm = new WorktreeManager({
      projectRoot: PROJ,
      events: {
        emit: (name: string, payload: Record<string, unknown>) => {
          if (name === 'worktree.released') releasedEvents.push(payload);
        },
      } as never,
      run: async (args, cwd) => {
        const reply = safety(args, cwd);
        if (reply) return reply;
        if (args[0] === 'rev-parse') return { code: 0, stdout: 'main\n', stderr: '' };
        if (args[0] === 'worktree' && args[1] === 'list') {
          return {
            code: 0,
            stdout: [
              `worktree ${path.resolve(PROJ)}\nbranch refs/heads/main`,
              `worktree ${lockedDir}\nbranch refs/heads/${lockedBranch}`,
              `worktree ${freeDir}\nbranch refs/heads/${freeBranch}`,
            ].join('\n\n'),
            stderr: '',
          };
        }
        if (args[0] === 'worktree' && args[1] === 'remove') {
          if (args.at(-1) === lockedDir) {
            return { code: 128, stdout: '', stderr: 'fatal: locked worktree' };
          }
          return { code: 0, stdout: '', stderr: '' };
        }
        if (args[0] === 'branch' && args[1] === '--list') {
          return { code: 0, stdout: `${lockedBranch}\n${freeBranch}\n`, stderr: '' };
        }
        if (args[0] === 'update-ref' && args[2] === '-d') {
          deletedBranches.push(args[3]!.slice('refs/heads/'.length));
          return { code: 0, stdout: '', stderr: '' };
        }
        return { code: 0, stdout: '', stderr: '' };
      },
    });

    const hLocked = await wm.allocate('owner-locked', { slugHint: 'locked' });
    const hFree = await wm.allocate('owner-free', { slugHint: 'free' });
    lockedDir = hLocked.dir;
    lockedBranch = hLocked.branch;
    freeDir = hFree.dir;
    freeBranch = hFree.branch;

    const res = await wm.cleanupAllManaged();
    expect(res.removed).toBe(1);
    expect(wm.get('owner-locked')?.id).toBe(hLocked.id);
    expect(wm.get('owner-free')).toBeUndefined();
    expect(deletedBranches).toEqual([freeBranch]);
    expect(releasedEvents.at(-1)?.['kept']).toBe(true);
  });

  it('tryResolveConflict aborts when git add fails and forwards squash:false to worktree.merged', async () => {
    await fs.mkdir(PROJ, { recursive: true });
    await fs.writeFile(path.join(PROJ, 'seed.txt'), 'clean line\n', 'utf8');
    try {
      let failAdd = true;
      const mergedEvents: Array<Record<string, unknown>> = [];
      const safety = gitSafetyFixture();
      const wm = new WorktreeManager({
        projectRoot: PROJ,
        events: {
          emit: (name: string, payload: Record<string, unknown>) => {
            if (name === 'worktree.merged') mergedEvents.push(payload);
          },
        } as never,
        run: async (args, cwd) => {
          const reply = safety(args, cwd);
          if (reply) return reply;
          if (args[0] === 'rev-parse') return { code: 0, stdout: 'main\n', stderr: '' };
          if (args.includes('merge')) {
            return {
              code: 1,
              stdout: 'CONFLICT (content): Merge conflict in seed.txt\n',
              stderr: '',
            };
          }
          if (args[0] === 'add') {
            return failAdd
              ? { code: 128, stdout: '', stderr: 'fatal: index.lock' }
              : { code: 0, stdout: '', stderr: '' };
          }
          if (args.includes('commit')) {
            return { code: 1, stdout: 'nothing to commit, working tree clean\n', stderr: '' };
          }
          return { code: 0, stdout: '', stderr: '' };
        },
      });

      const hFail = await wm.allocate('owner-fail-add', { slugHint: 'fail-add' });
      const resFail = await wm.merge(hFail, { squash: true, resolve: async () => true });
      expect(resFail.ok).toBe(false);
      expect(resFail.conflict).toBe(true);
      expect(hFail.status).toBe('needs-review');

      failAdd = false;
      const hNoFf = await wm.allocate('owner-noff-res', { slugHint: 'noff-res' });
      const resNoFf = await wm.merge(hNoFf, { squash: false, resolve: async () => true });
      expect(resNoFf.ok).toBe(true);
      expect(resNoFf.resolved).toBe(true);
      expect(mergedEvents.at(-1)?.['squash']).toBe(false);
    } finally {
      await fs.rm(path.join(PROJ, 'seed.txt'), { force: true });
    }
  });

  it('listGitWorktrees filters subagent worktrees created under linked worktrees', async () => {
    const mainRepo = path.join(PROJ, 'main-repo');
    const linkedWt = path.join(PROJ, 'linked-wt');
    const subagentUnderLinked = path.join(linkedWt, '.wrongstack', 'worktrees', 'agent-1');
    const porcelain = [
      `worktree ${mainRepo}\nHEAD 11111111\nbranch refs/heads/main`,
      `worktree ${linkedWt}\nHEAD 22222222\nbranch refs/heads/feat-linked`,
      `worktree ${subagentUnderLinked}\nHEAD 33333333\nbranch refs/heads/wstack/ap/agent-1`,
    ].join('\n\n');

    const entries = await listGitWorktrees(linkedWt, async () => ({
      code: 0,
      stdout: porcelain,
      stderr: '',
    }));
    expect(entries).toEqual([
      { root: path.resolve(mainRepo), branch: 'main', current: false },
      { root: path.resolve(linkedWt), branch: 'feat-linked', current: true },
    ]);
  });

  it('release(oldHandle) after re-allocating for same ownerId retains active handle and frees slug, and adopt() replaces merged handle (F756)', async () => {
    const adoptedDir = path.join(PROJ, '.wrongstack', 'worktrees', 'adopted-phase');
    const safety = gitSafetyFixture();
    const wm = new WorktreeManager({
      projectRoot: PROJ,
      run: async (args, cwd) => {
        const reply = safety(args, cwd);
        if (reply) return reply;
        if (args[0] === 'rev-parse') return { code: 0, stdout: 'main\n', stderr: '' };
        if (args[0] === 'worktree' && args[1] === 'list') {
          return {
            code: 0,
            stdout: `worktree ${adoptedDir}\nbranch refs/heads/wstack/ap/adopted-phase\n\n`,
            stderr: '',
          };
        }
        return { code: 0, stdout: '', stderr: '' };
      },
    });
    const usedSlugs = (wm as unknown as { usedSlugs: Set<string> }).usedSlugs;
    const h1 = await wm.allocate('worker-1');
    expect((await wm.merge(h1)).ok).toBe(true);
    const h2 = await wm.allocate('worker-1');
    await wm.release(h1);
    expect(wm.get('worker-1')).toBe(h2);
    expect(usedSlugs.has(h1.slug)).toBe(false);
    expect(usedSlugs.has(h2.slug)).toBe(true);

    const p1 = await wm.allocate('phase-owner');
    expect((await wm.merge(p1)).ok).toBe(true);
    const adopted = await wm.adopt('phase-owner', {
      dir: adoptedDir,
      branch: 'wstack/ap/adopted-phase',
      baseBranch: 'main',
    });
    expect(adopted.status).toBe('active');
    expect(adopted.slug).toBe('adopted-phase');
    expect(wm.get('phase-owner')).toBe(adopted);
  });
});
