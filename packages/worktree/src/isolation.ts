import { access } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { runVcs } from '@wrongstack/core/vcs';

export type Isolation =
  /** Every task can get a worktree of its own. */
  | { state: 'ready' }
  /** No repository at all: there is nothing to branch from, and nothing to merge into. */
  | { state: 'no_repository' }
  /** A repository that cannot give out worktrees now. Work must not start. */
  | { state: 'unavailable'; reason: string };

// A busy machine can take seconds to start one process; giving up early here
// stops a run that would have worked.
const PROBE_TIMEOUT_MS = 30_000;

async function hasRepository(folder: string): Promise<boolean> {
  for (let dir = resolve(folder); ; dir = dirname(dir)) {
    const found = await access(join(dir, '.git')).then(
      () => true,
      () => false,
    );
    if (found) return true;
    if (dirname(dir) === dir) return false;
  }
}

/**
 * Whether tasks can work in worktrees of their own. "git did not answer" and
 * "this is no repository" are different answers: taking the first for the second
 * let tasks change the user's files directly, and still reported success.
 */
export async function probeIsolation(projectRoot: string): Promise<Isolation> {
  const git = async (...args: string[]): Promise<{ ok: boolean; text: string }> => {
    try {
      const out = await runVcs('git', args, projectRoot, {
        checkout: true,
        timeoutMs: PROBE_TIMEOUT_MS,
      });
      return { ok: out.code === 0, text: (out.code === 0 ? out.stdout : out.stderr).trim() };
    } catch (error) {
      return { ok: false, text: error instanceof Error ? error.message : String(error) };
    }
  };
  const inside = await git('rev-parse', '--is-inside-work-tree');
  if (!inside.ok || inside.text !== 'true') {
    if (!(await hasRepository(projectRoot))) return { state: 'no_repository' };
    const said = inside.ok ? 'this folder is not a git work tree' : inside.text.split('\n')[0];
    return { state: 'unavailable', reason: said || 'git could not be started' };
  }
  if (!(await git('rev-parse', '--verify', '--quiet', 'HEAD')).ok)
    return { state: 'unavailable', reason: 'the repository has no commit yet' };
  return { state: 'ready' };
}

/** What a host says when it does not start because of `reason`. */
export function isolationRefusal(reason: string, setting: string): string {
  return [
    `Not started: every task works in a git worktree of its own, and git cannot give one here: ${reason}.`,
    'Your files are unchanged. Repair this and start again.',
    `To let tasks change your folder directly, start WrongStack with ${setting}=0.`,
  ].join('\n');
}
