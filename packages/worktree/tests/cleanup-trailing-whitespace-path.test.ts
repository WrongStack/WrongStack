import { gitSafetyFixture } from './git-safety-fixture.js';
/**
 * Regression test for cleanupAllManaged() and cleanupStale() porcelain path
 * parsing (F3097): preserve trailing Unicode whitespace such as U+00A0 verbatim
 * so holds and `git worktree remove` target the exact checkout path.
 */
import * as fsp from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { describe, expect, it } from 'vitest';
import { holdManagedWorktree } from '../src/worktree-hold.js';
import {
  cleanupAllManaged,
  cleanupStale,
  type ManagedOpsContext,
} from '../src/worktree-managed-ops.js';

describe('cleanupAllManaged / cleanupStale exact porcelain paths (F3097)', () => {
  it('removes unheld and protects held checkouts whose names end in U+00A0', async () => {
    const rootDir = await fsp.mkdtemp(path.join(os.tmpdir(), 'worktree-cleanup-nbsp-'));
    const worktreesRoot = path.join(rootDir, '.wrongstack', 'worktrees');
    const exactDir = path.join(worktreesRoot, 'checkout\u00a0');

    try {
      const removedPaths: string[] = [];
      const safety = gitSafetyFixture([['wstack/ap/example', exactDir]]);
      const ctx: ManagedOpsContext = {
        projectRoot: rootDir,
        worktreesRoot,
        handles: new Map(),
        usedSlugs: new Set(),
        emit: () => {},
        runGit: async (args) => {
          const reply = safety(args);
          if (reply) return reply;
          if (args[0] === 'worktree' && args[1] === 'list') {
            return {
              code: 0,
              stdout: `worktree ${exactDir}\r\nbranch refs/heads/wstack/ap/example\r\n\r\n`,
              stderr: '',
            };
          }
          if (args[0] === 'worktree' && args[1] === 'remove') {
            removedPaths.push(args[3]!);
            return { code: args[3] === exactDir ? 0 : 128, stdout: '', stderr: '' };
          }
          if (args[0] === 'branch' && args[1] === '--list') {
            return { code: 0, stdout: 'wstack/ap/example\n', stderr: '' };
          }
          return { code: 0, stdout: '', stderr: '' };
        },
      };

      // Held: protected from both cleanupStale and cleanupAllManaged.
      const releaseHold = await holdManagedWorktree(worktreesRoot, exactDir, 'live-owner');
      try {
        expect(await cleanupStale(ctx)).toEqual({ removed: 0, detected: 0 });
        expect(await cleanupAllManaged(ctx)).toEqual({ removed: 0 });
        expect(removedPaths).toEqual([]);
      } finally {
        await releaseHold();
      }

      // Unheld: detected and removed with the exact trailing-U+00A0 path.
      expect(await cleanupStale(ctx)).toEqual({ removed: 1, detected: 1 });
      expect(removedPaths).toEqual([exactDir]);
    } finally {
      await fsp.rm(rootDir, { recursive: true, force: true }).catch(() => undefined);
    }
  });
});
