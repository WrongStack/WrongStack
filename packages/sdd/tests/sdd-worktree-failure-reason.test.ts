import { describe, expect, it, vi } from 'vitest';
import { integrateTaskWorktree } from '../src/sdd-worktree-integration.js';

// F3210: a refused commit was reported as "has uncommitted changes" and a
// thrown git error as a merge conflict, so the task never named its cause.
async function integrate(worktrees: Record<string, unknown>) {
  const handle = { dir: '/wt/t1', branch: 'b1' };
  const release = vi.fn(async () => {});
  const merge = vi.fn(async () => ({ ok: false, stderr: 'has uncommitted changes' }));
  const result = await integrateTaskWorktree({
    opts: {
      projectRoot: '/repo',
      worktrees: { baseHead: async () => 'a', merge, release, ...worktrees },
    },
    state: {
      taskCwds: new Map(),
      taskBranches: new Map(),
      taskWorktrees: new Map([['t1', handle]]),
      mergedCommits: [],
    },
    task: { id: 't1', title: 'Task' },
    runId: 'run',
    emit: () => {},
    abortRun: () => {},
  } as never);
  return { result, release, merge, handle };
}

describe('reason of a failed worktree integration', () => {
  it('names what refused the commit and keeps the work', async () => {
    const { result, release, merge, handle } = await integrate({
      commitAll: async () => ({ committed: false, error: 'lint: 3 errors in a.txt\n' }),
    });
    expect(result.ok).toBe(false);
    expect(result.reason).toContain('lint: 3 errors in a.txt');
    expect(result.reason).toContain('/wt/t1');
    expect(merge).not.toHaveBeenCalled();
    expect(release).toHaveBeenCalledWith(handle, { keep: true });
  });

  it('names a thrown git error instead of calling it a conflict', async () => {
    const { result } = await integrate({
      commitAll: async () => {
        throw new Error('spawn git ENOENT');
      },
    });
    expect(result.reason).toContain('spawn git ENOENT');
  });
});
