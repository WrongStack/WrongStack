import { gitStdout } from './git-process.js';

/**
 * List the commits on `branch` since `baseSha` (oldest → newest, the order they
 * landed). Used by `goal.revert` to feed WorktreeManager.revertCommits,
 * which reverses them. Inspection failures are not empty ranges.
 */
export async function commitsSince(
  cwd: string,
  baseSha: string,
  branch: string,
): Promise<string[]> {
  const output = await gitStdout(cwd, ['log', '--reverse', '--format=%H', `${baseSha}..${branch}`]);
  if (output === null) throw new Error('Unable to inspect Goal commit history.');
  return output
    .split('\n')
    .map((s) => s.trim())
    .filter(Boolean);
}
