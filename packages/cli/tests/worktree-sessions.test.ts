import * as path from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { withWorktreeSwitch, worktreeOfSession } from '../src/boot/worktree-sessions.js';

const main = path.resolve('/repo');
const feature = path.resolve('/repo-feature');
const worktrees = [
  { root: main, branch: 'main', current: true },
  { root: feature, branch: 'feature/x', current: false },
];

describe('worktreeOfSession', () => {
  it('tags a session that ran in another worktree of the repository', () => {
    expect(worktreeOfSession({ checkout: feature }, worktrees)).toEqual({
      root: feature,
      name: 'repo-feature',
      branch: 'feature/x',
    });
  });

  it('leaves this checkout, unknown checkouts and old sessions untagged', () => {
    expect(worktreeOfSession({ checkout: main }, worktrees)).toBeUndefined();
    expect(worktreeOfSession({ checkout: path.resolve('/gone') }, worktrees)).toBeUndefined();
    expect(worktreeOfSession({}, worktrees)).toBeUndefined();
  });
});

describe('withWorktreeSwitch', () => {
  const far = { root: '/wt', name: 'wt' };
  const lookup = (id: string) => (id === 'far' ? far : undefined);

  it('resumes here, or leaves for the worktree the session ran in', async () => {
    const resume = vi.fn(async (id: string) => id);
    const leave = vi.fn(async () => ({ restart: true as const }));
    const wrapped = withWorktreeSwitch(resume, lookup, leave);
    await expect(wrapped('near')).resolves.toBe('near');
    expect(leave).not.toHaveBeenCalled();
    await expect(wrapped('far')).resolves.toEqual({ restart: true });
    expect(leave).toHaveBeenCalledExactlyOnceWith(far, 'far');
    expect(resume).toHaveBeenCalledOnce();
  });

  it('rejects without resuming when it has to stay', async () => {
    const resume = vi.fn(async () => 'x');
    const wrapped = withWorktreeSwitch(resume, lookup, async () => 'agents are running');
    await expect(wrapped('far')).rejects.toThrow('Could not switch to worktree wt');
    expect(resume).not.toHaveBeenCalled();
  });
});
