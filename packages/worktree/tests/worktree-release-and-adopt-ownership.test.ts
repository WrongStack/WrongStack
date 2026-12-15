import { gitSafetyFixture } from './git-safety-fixture.js';
/**
 * Regression tests for WorktreeManager concurrent handle/slug ownership:
 * - F3095: release() must not delete handle.slug from usedSlugs while another
 *   live handle still owns that slug.
 * - F3096: adopt() must not overwrite a concurrent active handle or in-flight
 *   allocation registered while listManaged() is awaiting.
 */
import * as path from 'node:path';
import { describe, expect, it } from 'vitest';
import { WorktreeManager } from '../src/worktree-manager.js';
import type { WorktreeHandle } from '../src/worktree-types.js';

function makeHandle(dir: string, id: string, ownerId: string, slug: string): WorktreeHandle {
  return {
    id,
    ownerId,
    ownerLabel: ownerId,
    slug,
    dir,
    branch: `wstack/ap/${slug}`,
    baseBranch: 'main',
    status: 'active',
    createdAt: 1,
    updatedAt: 1,
    insertions: 0,
    deletions: 0,
    files: 0,
  };
}

describe('WorktreeManager release() and adopt() ownership (F3095, F3096)', () => {
  const projectRoot = path.resolve('/repo-worktree-ownership');
  const worktreesRoot = path.join(projectRoot, '.wrongstack', 'worktrees');

  it('preserves usedSlugs in release() when a replacement handle owns the slug (F3095)', async () => {
    const dir = path.join(worktreesRoot, 'feat');
    let entered!: () => void;
    const branchEntered = new Promise<void>((r) => {
      entered = r;
    });
    let releaseBranch!: () => void;
    const branchGate = new Promise<void>((r) => {
      releaseBranch = r;
    });

    const safety = gitSafetyFixture([['wstack/ap/feat', dir]]);
    const mgr = new WorktreeManager({
      projectRoot,
      run: async (args) => {
        const reply = safety(args);
        if (reply) return reply;
        if (args[0] === 'update-ref') {
          entered();
          await branchGate;
        }
        return { code: 0, stdout: '', stderr: '' };
      },
    });
    const handles = (mgr as unknown as { handles: Map<string, WorktreeHandle> }).handles;
    const usedSlugs = (mgr as unknown as { usedSlugs: Set<string> }).usedSlugs;
    const h1 = makeHandle(dir, 'h1', 'owner-1', 'feat');
    const h2 = makeHandle(dir, 'h2', 'owner-1', 'feat');
    handles.set('owner-1', h1);
    usedSlugs.add('feat');

    const releasePromise = mgr.release(h1);
    await branchEntered;
    handles.set('owner-1', h2);
    usedSlugs.add('feat');
    releaseBranch();
    await releasePromise;

    expect(handles.get('owner-1')).toBe(h2);
    expect(usedSlugs.has('feat')).toBe(true);
  });

  it('returns the concurrent handle instead of overwriting it in adopt() (F3096)', async () => {
    const savedDir = path.join(worktreesRoot, 'saved-slug');
    const savedBranch = 'wstack/ap/saved-slug';
    let entered!: () => void;
    const listEntered = new Promise<void>((r) => {
      entered = r;
    });
    let releaseList!: () => void;
    const listGate = new Promise<void>((r) => {
      releaseList = r;
    });

    const mgr = new WorktreeManager({
      projectRoot,
      run: async (args) => {
        if (args[0] === 'worktree' && args[1] === 'list') {
          entered();
          await listGate;
          return {
            code: 0,
            stdout: `worktree ${savedDir}\nbranch refs/heads/${savedBranch}\n\n`,
            stderr: '',
          };
        }
        return { code: 0, stdout: `${savedBranch}\n`, stderr: '' };
      },
    });
    const handles = (mgr as unknown as { handles: Map<string, WorktreeHandle> }).handles;

    const adoptPromise = mgr.adopt('owner-1', {
      dir: savedDir,
      branch: savedBranch,
      baseBranch: 'main',
    });
    await listEntered;

    const concurrent = makeHandle(
      path.join(worktreesRoot, 'concurrent-slug'),
      'concurrent-slug',
      'owner-1',
      'concurrent-slug',
    );
    handles.set('owner-1', concurrent);
    releaseList();

    const adopted = await adoptPromise;
    expect(adopted).toBe(concurrent);
    expect(handles.get('owner-1')).toBe(concurrent);
  });
});
