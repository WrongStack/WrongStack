import { gitSafetyFixture } from './git-safety-fixture.js';
import * as path from 'node:path';
import { describe, expect, it } from 'vitest';
import { type ManagedOpsContext, removeOne } from '../src/worktree-managed-ops.js';
import type { WorktreeHandle } from '../src/worktree-types.js';

describe('removeOne slug ownership', () => {
  it('preserves usedSlugs when a replacement handle is registered concurrently', async () => {
    const projectRoot = path.resolve('/repo');
    const worktreesRoot = path.join(projectRoot, '.wrongstack', 'worktrees');
    const dir = path.join(worktreesRoot, 'feat');

    const makeHandle = (id: string): WorktreeHandle => ({
      id,
      ownerId: 'owner-1',
      ownerLabel: 'Owner 1',
      slug: 'feat',
      dir,
      branch: 'wstack/ap/feat',
      baseBranch: 'main',
      status: 'active',
      createdAt: 1,
      updatedAt: 1,
      insertions: 0,
      deletions: 0,
      files: 0,
    });

    const h1 = makeHandle('h1');
    const h2 = makeHandle('h2');
    const handles = new Map([['owner-1', h1]]);
    const usedSlugs = new Set(['feat']);

    let branchEnteredResolve!: () => void;
    const branchEntered = new Promise<void>((resolve) => {
      branchEnteredResolve = resolve;
    });
    let releaseBranch!: () => void;

    const safety = gitSafetyFixture([['wstack/ap/feat', dir]]);
    const ctx: ManagedOpsContext = {
      projectRoot,
      worktreesRoot,
      handles,
      usedSlugs,
      emit: () => {},
      runGit: async (args) => {
        const reply = safety(args);
        if (reply) return reply;
        if (args[0] === 'update-ref') {
          branchEnteredResolve();
          await new Promise<void>((resolve) => {
            releaseBranch = resolve;
          });
        }
        return { code: 0, stdout: '', stderr: '' };
      },
    };

    const p = removeOne(ctx, dir);
    await branchEntered;
    handles.set('owner-1', h2);
    usedSlugs.add('feat');
    releaseBranch();
    await p;

    expect(handles.get('owner-1')).toBe(h2);
    expect(usedSlugs.has('feat')).toBe(true);
  });
});
