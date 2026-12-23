/**
 * `/resume` across git worktrees. Every linked worktree of a repository
 * shares the main checkout's session store (`canonicalProjectRoot`), so one
 * listing already holds all of them; each session records the checkout it ran
 * in (`SessionSummary.checkout`). The picker tags sessions from another
 * worktree, and choosing one opens that checkout in a new process that resumes
 * it, so config, hooks, memory and skills are those of the right tree too.
 */
import * as path from 'node:path';
import type { SessionSummary } from '@wrongstack/contracts/types';
import type { GitWorktreeEntry } from '@wrongstack/worktree';
import type { ProjectSwitchRestart } from './tui-project-switch.js';

export interface WorktreeRef {
  root: string;
  name: string;
  branch?: string | undefined;
}

function samePath(a: string, b: string): boolean {
  const ra = path.resolve(a);
  const rb = path.resolve(b);
  return process.platform === 'win32' ? ra.toLowerCase() === rb.toLowerCase() : ra === rb;
}

/**
 * The other worktree a session belongs to, or undefined when it ran in the
 * current checkout, in a checkout git no longer lists (resuming it here is
 * the only option left), or before checkouts were recorded.
 */
export function worktreeOfSession(
  summary: Pick<SessionSummary, 'checkout'>,
  worktrees: readonly GitWorktreeEntry[],
): WorktreeRef | undefined {
  const checkout = summary.checkout;
  if (!checkout) return undefined;
  const wt = worktrees.find((w) => samePath(w.root, checkout));
  if (!wt || wt.current) return undefined;
  return {
    root: wt.root,
    name: path.basename(wt.root) || wt.root,
    ...(wt.branch ? { branch: wt.branch } : {}),
  };
}

/**
 * Wrap the resume callback: a session that belongs to another worktree (per
 * `lookup`, filled from the last listing) is resumed by a new process there,
 * and the result is the order to exit. A refusal rejects, which the picker
 * shows, and leaves the current project untouched.
 */
export function withWorktreeSwitch<A extends unknown[], R>(
  resume: (sessionId: string, ...rest: A) => Promise<R>,
  lookup: (sessionId: string) => WorktreeRef | undefined,
  leave: (target: WorktreeRef, sessionId: string) => Promise<string | ProjectSwitchRestart>,
): (sessionId: string, ...rest: A) => Promise<R | ProjectSwitchRestart> {
  return async (sessionId, ...rest) => {
    const target = lookup(sessionId);
    if (!target) return resume(sessionId, ...rest);
    const outcome = await leave(target, sessionId);
    if (typeof outcome === 'string') {
      throw new Error(`Could not switch to worktree ${target.name}: ${outcome}`);
    }
    return outcome;
  };
}
