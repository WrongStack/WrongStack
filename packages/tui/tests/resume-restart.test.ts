import { describe, expect, it, vi } from 'vitest';
import { createResumeRunner, type ResumeRunnerDeps } from '../src/hooks/app-resume-runner.js';

/** A session of another git worktree resumes in a new process, which starts once this one exits. */
describe('resuming a session of another worktree', () => {
  function setup(onResumeSession: () => Promise<unknown>) {
    const dispatch = vi.fn();
    const requestExit = vi.fn();
    const resumeRunRef = { current: 0 };
    const run = createResumeRunner({
      state: { status: 'idle' },
      dispatch,
      resumeRunRef,
      mountedRef: { current: true },
      onResumeSession,
      agent: { ctx: {} },
      setSuggestions: vi.fn(),
      requestExit,
    } as unknown as ResumeRunnerDeps);
    const entries = () => dispatch.mock.calls.filter(([action]) => action.type === 'addEntry');
    return { run, requestExit, resumeRunRef, entries };
  }

  it('exits, and shows neither a transcript nor an error', async () => {
    const h = setup(async () => ({ restart: true }));
    const onSettled = vi.fn();
    await h.run('sess_far', 'far', { onSettled });
    expect(h.requestExit).toHaveBeenCalledExactlyOnceWith(0);
    expect(h.entries()).toEqual([]);
    expect(onSettled).toHaveBeenCalledOnce();
  });

  it('ignores a restart from a superseded resume', async () => {
    const h = setup(async () => {
      h.resumeRunRef.current += 1;
      return { restart: true };
    });
    const onSettled = vi.fn();
    await h.run('sess_far', 'far', { onSettled });
    expect(h.requestExit).not.toHaveBeenCalled();
    expect(onSettled).toHaveBeenCalledOnce();
  });

  it('stays when the switch is refused', async () => {
    const h = setup(async () => {
      throw new Error('Could not switch to worktree wt: still running');
    });
    await h.run('sess_far', 'far');
    expect(h.requestExit).not.toHaveBeenCalled();
    expect(h.entries()[0]?.[0].entry.text).toContain('still running');
  });
});
