import * as fs from 'node:fs/promises';
import nodePath from 'node:path';
import { makeGit } from './git-history.js';
import { currentRepoPrefix, execGit } from './git-paths.js';

async function fileId(file: string): Promise<string | undefined> {
  try {
    const stat = await fs.lstat(file, { bigint: true });
    return `${stat.dev}:${stat.ino}`;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return undefined;
    throw error;
  }
}

/**
 * The old names behind the renames that a discard of `paths` takes back. `git.changes` lists a
 * rename under its new name only, and HEAD has the file under the old one: discarding just the
 * new name would delete the file. Paths are relative to `projectRoot`, as given and as returned.
 * Refuses when the old name cannot be restored without touching something else.
 */
export async function renamedFrom(
  projectRoot: string,
  paths: readonly string[],
): Promise<{ origins: string[]; error?: string }> {
  // Isolated like the list the entry came from. Without an answer nothing is discarded.
  const status = await makeGit(projectRoot || undefined)(
    ['status', '--porcelain', '-z', '--untracked-files=no'],
    'failed',
  );
  if (status === 'failed') return { origins: [], error: 'git status failed' };
  const prefix = await currentRepoPrefix(projectRoot);
  const root = nodePath.resolve(projectRoot || '.');
  const selected = (file: string) => paths.some((p) => file === p || file.startsWith(`${p}/`));
  const origins: string[] = [];
  const records = status.split('\0');
  for (let i = 0; i < records.length; i++) {
    const record = records[i] ?? '';
    if (!/[RC]/.test(record.slice(0, 2))) continue;
    const from = records[++i] ?? '';
    const to = record.slice(3);
    // A copy leaves its source in place.
    if (!record.slice(0, 2).includes('R') || !to.startsWith(prefix)) continue;
    const file = to.slice(prefix.length);
    if (!selected(file)) continue;
    if (!from.startsWith(prefix))
      return { origins: [], error: `${to} was renamed from ${from}, outside this project` };
    const origin = from.slice(prefix.length);
    if (selected(origin)) continue;
    try {
      // The same file under both names is a change of letter case only.
      const taken = await fileId(nodePath.join(root, origin));
      if (taken !== undefined && taken !== (await fileId(nodePath.join(root, file))))
        return { origins: [], error: `${to} was renamed from ${from}, where a new file is now` };
    } catch (error) {
      return { origins: [], error: `${from}: ${(error as Error).message}` };
    }
    origins.push(origin);
  }
  return { origins };
}

/** Brings the old names back once the new ones are gone. Answers with what went wrong, if anything. */
export async function restoreOrigins(
  cwd: string | undefined,
  origins: readonly string[],
): Promise<string | undefined> {
  if (origins.length === 0) return undefined;
  const restored = await execGit(
    cwd,
    ['restore', '--source=HEAD', '--staged', '--worktree', '--', ...origins],
    { literalPathspecs: true },
  );
  return restored.ok ? undefined : restored.stderr || restored.error || 'git restore failed';
}
