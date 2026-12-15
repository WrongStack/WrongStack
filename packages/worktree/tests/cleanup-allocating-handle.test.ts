import { gitSafetyFixture } from './git-safety-fixture.js';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { WorktreeManager } from '../src/worktree-manager.js';

describe('WorktreeManager cleanupAllManaged allocating race (F3130)', () => {
  it('preserves in-flight allocating handles and their branches during cleanupAllManaged', async () => {
    const projectRoot = await mkdtemp(join(tmpdir(), 'wt-f3130-'));
    try {
      let addEntered!: () => void;
      const onAddEntered = new Promise<void>((r) => {
        addEntered = r;
      });
      let finishAdd!: () => void;
      const addGate = new Promise<void>((r) => {
        finishAdd = r;
      });
      const deletedBranches: string[] = [];

      const safety = gitSafetyFixture();
      const wm = new WorktreeManager({
        projectRoot,
        run: async (args) => {
          const reply = safety(args);
          if (reply) return reply;
          if (args[0] === 'worktree' && args[1] === 'add') {
            addEntered();
            await addGate;
            return { code: 0, stdout: '', stderr: '' };
          }
          if (args[0] === 'worktree' && args[1] === 'list') {
            return {
              code: 0,
              stdout: `worktree ${projectRoot}\nbranch refs/heads/main\n\n`,
              stderr: '',
            };
          }
          if (args[0] === 'branch' && args[1] === '--list') {
            const liveBranch = wm.list()[0]?.branch ?? '';
            return { code: 0, stdout: `${liveBranch}\nwstack/ap/orphan-1\n`, stderr: '' };
          }
          if (args[0] === 'update-ref' && args[2] === '-d') {
            deletedBranches.push(args[3]!.slice('refs/heads/'.length));
            return { code: 0, stdout: '', stderr: '' };
          }
          return { code: 0, stdout: '', stderr: '' };
        },
      });

      const alloc = wm.allocate('owner-live', { baseBranch: 'main', slugHint: 'live' });
      await onAddEntered;
      await wm.cleanupAllManaged();
      finishAdd();
      const handle = await alloc;

      expect(handle.status).toBe('active');
      expect(wm.get('owner-live')).toBe(handle);
      expect(deletedBranches).not.toContain(handle.branch);
      expect(deletedBranches).toContain('wstack/ap/orphan-1');
    } finally {
      await rm(projectRoot, { recursive: true, force: true });
    }
  });
});
