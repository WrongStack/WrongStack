import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { GitWorkspace } from './worktree-safety.js';

function missing(error: unknown) {
  return error instanceof Error && 'code' in error && error.code === 'ENOENT';
}

async function marker(dir: string, file: string): Promise<string | undefined> {
  try {
    return (await readFile(join(dir, file), 'utf8')).trim();
  } catch (error) {
    if (!missing(error)) throw error;
    return undefined;
  }
}

// A detached HEAD has no %(worktreepath) on the original branch. Check Git's
// own per-checkout operation state, including the main checkout and linked
// checkouts whose working directories may no longer be accessible.
async function reserved(commonDir: string, branch: string): Promise<boolean> {
  const linked = join(commonDir, 'worktrees');
  const names = await readdir(linked).catch((error: unknown) => {
    if (!missing(error)) throw error;
    return [];
  });
  const ref = `refs/heads/${branch}`;
  for (const dir of [commonDir, ...names.map((name) => join(linked, name))]) {
    const [head, merge, apply, bisect, updates] = await Promise.all([
      marker(dir, 'HEAD'),
      marker(dir, 'rebase-merge/head-name'),
      marker(dir, 'rebase-apply/head-name'),
      marker(dir, 'BISECT_START'),
      marker(dir, 'rebase-merge/update-refs'),
    ]);
    if (
      head === `ref: ${ref}` ||
      merge === ref ||
      apply === ref ||
      bisect === branch ||
      bisect === ref ||
      updates?.split(/\r?\n/).includes(ref)
    )
      return true;
  }
  return false;
}

/** Caller holds the common repository lock shared by allocation and cleanup. */
export async function deleteUnreservedBranch(
  ctx: GitWorkspace,
  commonDir: string,
  branch: string,
  tip: string,
): Promise<boolean> {
  if (await reserved(commonDir, branch)) return false;
  const ref = `refs/heads/${branch}`;
  const result = await ctx.runGit(['update-ref', '--no-deref', '-d', ref, tip], ctx.projectRoot);
  if (result.code !== 0) return false;

  // External Git doesn't take WrongStack's lock. If a checkout appeared at
  // deletion, restore ONLY an absent ref, never a concurrently recreated tip.
  if (await reserved(commonDir, branch).catch(() => true)) {
    const restored = await ctx.runGit(
      ['update-ref', '--no-deref', ref, tip, '0'.repeat(tip.length)],
      ctx.projectRoot,
    );
    if (restored.code !== 0)
      throw new Error(`Could not restore ${branch} at ${tip} after a concurrent checkout`);
    return false;
  }
  return true;
}
