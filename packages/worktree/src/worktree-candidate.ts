import { randomUUID } from 'node:crypto';
import { type Dirent, promises as fsp } from 'node:fs';
import { basename, join } from 'node:path';
import type { GitRunner } from './worktree-git.js';
import { holdManagedWorktree, managedHoldOwner } from './worktree-hold.js';

const PREFIX = '.integration-';
const OWNER = 'integration:';

/** A disposable checkout for a merge, held by this process until released. */
export async function holdCandidate(
  worktreesRoot: string,
  base: string,
): Promise<{ dir: string; release: () => Promise<void> }> {
  const dir = join(worktreesRoot, `${PREFIX}${randomUUID()}`);
  return { dir, release: await holdManagedWorktree(worktreesRoot, dir, `${OWNER}${base}`) };
}

export function isCandidate(dir: string): boolean {
  return basename(dir).startsWith(PREFIX);
}

/** Git may walk through a junction when it deletes; take the links out first. */
async function unlinkModules(dir: string): Promise<void> {
  const entries: Dirent[] = await fsp.readdir(dir, { withFileTypes: true }).catch(() => []);
  for (const entry of entries) {
    const at = join(dir, entry.name);
    if (entry.isSymbolicLink()) await fsp.unlink(at);
    else if (entry.isDirectory()) await unlinkModules(at);
  }
}

async function moduleFolders(dir: string): Promise<string[]> {
  const entries: Dirent[] = await fsp.readdir(dir, { withFileTypes: true }).catch(() => []);
  const found: string[] = [];
  for (const entry of entries) {
    if (!entry.isDirectory()) continue;
    const at = join(dir, entry.name);
    if (entry.name === 'node_modules') found.push(at);
    else found.push(...(await moduleFolders(at)));
  }
  return found;
}

/**
 * Collect the candidate of a merge whose process is gone. The caller checked
 * that nobody holds it. It holds nothing but a merge that can be made again,
 * unless a person worked in it: then something is not committed, or there is
 * more than the one commit of the merge. Without a record nothing is proven.
 */
export async function removeLeftoverCandidate(
  ctx: { runGit: GitRunner; projectRoot: string; worktreesRoot: string },
  dir: string,
): Promise<boolean> {
  const owner = await managedHoldOwner(ctx.worktreesRoot, dir);
  const base = owner?.startsWith(OWNER) ? owner.slice(OWNER.length) : '';
  if (!/^[a-f0-9]{40,64}$/.test(base)) return false;
  // A candidate is always detached; a checked-out branch means a person worked here.
  const detached = await ctx.runGit(['symbolic-ref', '--quiet', 'HEAD'], dir);
  if (detached.code !== 1) return false;
  const status = await ctx.runGit(
    ['status', '--porcelain', '--untracked-files=normal', '--ignore-submodules=none'],
    dir,
  );
  if (status.code !== 0 || status.stdout) return false;
  // HEAD must still be `base` or a single direct commit whose first parent is `base`.
  const parents = await ctx.runGit(['rev-list', '--parents', '-1', 'HEAD'], dir);
  const [head, firstParent] = parents.stdout.trim().split(' ');
  if (parents.code !== 0 || !head || (head !== base && firstParent !== base)) return false;
  for (const folder of await moduleFolders(dir)) await unlinkModules(folder);
  // Without --force: git refuses when something appeared meanwhile.
  const removed = await ctx.runGit(['worktree', 'remove', '--', dir], ctx.projectRoot);
  if (removed.code !== 0) return false;
  await (await holdManagedWorktree(ctx.worktreesRoot, dir, owner!))();
  return true;
}
