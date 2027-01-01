import { realpathSync } from 'node:fs';
import { basename, dirname, join, resolve, sep } from 'node:path';
import { deleteUnreservedBranch } from './worktree-branch-ownership.js';
import type { GitWorkspace } from './worktree-git.js';
import { isManagedWorktreeHeld } from './worktree-hold.js';

function canonicalPath(p: string): string {
  let cur = resolve(p);
  const tail: string[] = [];
  while (true) {
    try {
      const real = realpathSync(cur);
      return tail.length > 0 ? join(real, ...tail.reverse()) : real;
    } catch {
      const parent = dirname(cur);
      if (parent === cur) return resolve(p);
      tail.push(basename(cur));
      cur = parent;
    }
  }
}

export function managedPathKey(p: string): string {
  const abs = canonicalPath(p);
  return process.platform === 'win32' || process.platform === 'darwin' ? abs.toLowerCase() : abs;
}

const oid = /^(?:[a-f0-9]{40}|[a-f0-9]{64})$/;
const managed = /^wstack\/ap\/[a-zA-Z0-9_.-]+$/;

// Local branch config survives a manager restart, is shared by linked checkouts,
// and is removed by Git together with the branch. Never infer a merge target from HEAD.
export async function recordBase(ctx: GitWorkspace, branch: string, base: string) {
  return ctx.runGit(
    ['config', '--local', `branch.${branch}.wrongstackBase`, base],
    ctx.projectRoot,
  );
}

// No reliable destination metadata yet. Never force-remove a changed checkout.
export async function rollbackAllocation(
  ctx: GitWorkspace,
  commonDir: string,
  branch: string,
  base: string,
  dir: string,
) {
  const source = await sourceRef(ctx, branch);
  const start = await ctx.runGit(
    ['rev-parse', '--verify', '--end-of-options', `${base}^{commit}`],
    ctx.projectRoot,
  );
  if (
    !managed.test(branch) ||
    !source.dir ||
    managedPathKey(source.dir) !== managedPathKey(dir) ||
    start.code !== 0 ||
    source.sha !== start.stdout.trim()
  ) {
    throw new Error('Checkout or branch changed; kept for review');
  }
  const reason = await checkSource(ctx, branch, dir);
  if (reason) throw new Error(reason);
  const ignored = await ctx.runGit(
    ['ls-files', '--others', '--ignored', '--exclude-standard', '--directory'],
    dir,
  );
  if (ignored.code !== 0 || ignored.stdout)
    throw new Error('Cannot rule out ignored files; kept for review');
  const removed = await ctx.runGit(['worktree', 'remove', '--', dir], ctx.projectRoot);
  if (removed.code !== 0) throw new Error(removed.stderr || 'Cannot remove checkout');
  const current = await sourceRef(ctx, branch);
  if (current.dir || current.sha !== source.sha) throw new Error('Branch changed; kept for review');
  if (!(await deleteUnreservedBranch(ctx, commonDir, branch, source.sha))) {
    throw new Error('Cannot safely remove branch; kept for review');
  }
}

async function branchValue(ctx: GitWorkspace, branch: string, key: string) {
  const result = await ctx.runGit(
    ['config', '--local', '--no-includes', '--get-all', `branch.${branch}.${key}`],
    ctx.projectRoot,
  );
  if (result.code === 1 && !result.stderr) return undefined;
  const value = result.stdout.replace(/\r?\n$/, '');
  if (result.code !== 0 || !value || /[\r\n]/.test(value))
    throw new Error('Unreadable branch metadata');
  return value;
}

// Resolve the exact local ref and its registered checkout in one Git query. A
// branch-only orphan is distinct from a missing/unreadable registered checkout.
async function sourceRef(ctx: GitWorkspace, branch: string) {
  const ref = `refs/heads/${branch}`;
  const result = await ctx.runGit(
    ['for-each-ref', '--format=%(refname)%00%(objectname)%00%(worktreepath)', ref],
    ctx.projectRoot,
  );
  const [name, sha, dir, extra] = result.stdout.replace(/\r?\n$/, '').split('\0');
  if (
    result.code ||
    name !== ref ||
    !sha ||
    !oid.test(sha) ||
    dir === undefined ||
    extra !== undefined
  ) {
    throw new Error('Cannot verify worktree branch');
  }
  return { sha, dir };
}

async function checkSource(ctx: GitWorkspace, branch: string, dir: string) {
  const status = await ctx.runGit(
    ['status', '--porcelain', '--untracked-files=normal', '--ignore-submodules=none'],
    dir,
  );
  if (status.code !== 0) return 'could not read worktree status — kept for review';
  if (status.stdout) return `worktree ${branch} has uncommitted changes — kept for review`;
  if (await isManagedWorktreeHeld(ctx.worktreesRoot, dir))
    return 'worktree is held by a running task';
  return undefined;
}

export async function prepareMerge(
  ctx: GitWorkspace,
  branch: string,
  requested?: string,
  expectedDir?: string,
): Promise<{ reason: string } | { base: string; sha: string; dir: string }> {
  if (
    !branch.trim() ||
    branch.trim().startsWith('-') ||
    (requested !== undefined && (!requested.trim() || requested.trim().startsWith('-')))
  ) {
    return { reason: 'invalid ref' };
  }
  try {
    const recorded = await branchValue(ctx, branch, 'wrongstackBase');
    const base = recorded ?? requested;
    if (!base) return { reason: 'No recorded destination. Specify the target branch explicitly.' };
    if (base === branch || (requested && requested !== base))
      return { reason: `Invalid destination; recorded base is ${base}` };
    const { sha, dir } = await sourceRef(ctx, branch);
    if (
      (recorded && !dir) ||
      (expectedDir && (!dir || managedPathKey(dir) !== managedPathKey(expectedDir))) ||
      (managed.test(branch) &&
        dir &&
        managedPathKey(dir) !== managedPathKey(resolve(ctx.worktreesRoot, basename(branch))))
    ) {
      return { reason: 'source checkout does not match the managed worktree' };
    }
    if (dir) {
      const reason = await checkSource(ctx, branch, dir);
      if (reason) return { reason };
    }
    const status = await ctx.runGit(
      ['status', '--porcelain', '--untracked-files=no'],
      ctx.projectRoot,
    );
    if (status.code !== 0)
      return { reason: 'could not read working tree status — commit or stash first' };
    if (status.stdout)
      return { reason: 'working tree has uncommitted changes — commit or stash first' };
    const current = await ctx.runGit(['symbolic-ref', '--quiet', 'HEAD'], ctx.projectRoot);
    if (current.code !== 0 || current.stdout.trim() !== `refs/heads/${base}`) {
      return { reason: `Destination must already be on branch ${base}; no checkout was changed.` };
    }
    if (!recorded && managed.test(branch) && dir) {
      const saved = await recordBase(ctx, branch, base);
      if (saved.code !== 0) return { reason: 'Cannot record the requested destination' };
    }
    return { base, sha, dir };
  } catch {
    return { reason: 'Cannot verify worktree source or destination; kept for review' };
  }
}

// A squash does not make the worker an ancestor. Bind the exact merged source
// to the result commit, not a mutable status flag, branch name or commit subject.
export async function recordSquash(
  ctx: GitWorkspace,
  branch: string,
  base: string,
  sha: string,
  tip: string,
  noOp = false,
) {
  if (!managed.test(branch) && !noOp) return;
  const landed = await ctx.runGit(['rev-parse', '--verify', `refs/heads/${base}`], ctx.projectRoot);
  if (landed.code !== 0 || !oid.test(tip) || landed.stdout.trim() !== tip) return false;
  if (noOp) {
    // Hook output alone is not proof. Verify the merge of the immutable tips
    // leaves exactly the destination tree before issuing a cleanup receipt.
    const status = await ctx.runGit(
      ['status', '--porcelain', '--untracked-files=no'],
      ctx.projectRoot,
    );
    if (status.code !== 0 || status.stdout) return false;
    const ancestor = await ctx.runGit(['merge-base', '--is-ancestor', sha, tip], ctx.projectRoot);
    if (ancestor.code === 0) return true;
    if (ancestor.code !== 1) return false;
    const tree = await ctx.runGit(['rev-parse', '--verify', `${tip}^{tree}`], ctx.projectRoot);
    const merged = await ctx.runGit(['merge-tree', '--write-tree', tip, sha], ctx.projectRoot);
    if (
      tree.code !== 0 ||
      merged.code !== 0 ||
      !oid.test(tree.stdout.trim()) ||
      merged.stdout.trim() !== tree.stdout.trim()
    )
      return false;
    if (!managed.test(branch)) return true;
  }
  const saved = await ctx.runGit(
    ['config', '--local', `branch.${branch}.wrongstackLanded`, `${sha} ${tip}`],
    ctx.projectRoot,
  );
  return saved.code === 0;
}

/** Return only the exact tip it is safe to remove. */
export async function disposable(
  ctx: GitWorkspace,
  branch: string,
  dir?: string,
): Promise<string | false> {
  if (!managed.test(branch)) return false;
  try {
    const source = await sourceRef(ctx, branch);
    if (dir ? !source.dir || managedPathKey(source.dir) !== managedPathKey(dir) : source.dir)
      return false;
    const base = await branchValue(ctx, branch, 'wrongstackBase');
    if (base === branch) return false;
    const destination = base ? `refs/heads/${base}` : 'HEAD';
    const ancestor = (commit: string) =>
      ctx.runGit(['merge-base', '--is-ancestor', commit, destination], ctx.projectRoot);
    const reachable = await ancestor(source.sha);
    if (reachable.code !== 0) {
      if (reachable.code !== 1 || !base) return false;
      const receipt = await branchValue(ctx, branch, 'wrongstackLanded');
      const [merged, landed] = receipt?.split(' ') ?? [];
      if (
        merged !== source.sha ||
        !landed ||
        !oid.test(landed) ||
        (await ancestor(landed)).code !== 0
      )
        return false;
    }
    if (dir) {
      // Git may happily remove an ignored subdirectory containing a live child checkout.
      const nested = await ctx.runGit(['worktree', 'list', '--porcelain', '-z'], ctx.projectRoot);
      if (nested.code !== 0 || !nested.stdout.endsWith('\0')) return false;
      const prefix = managedPathKey(dir) + sep;
      if (
        nested.stdout
          .split('\0')
          .some(
            (field) =>
              field.startsWith('worktree ') && managedPathKey(field.slice(9)).startsWith(prefix),
          )
      )
        return false;
      if (await checkSource(ctx, branch, dir)) return false;
    } else {
      // Recheck immediately before the conditional delete: update-ref, unlike
      // branch -D, does not itself protect a newly checked-out branch.
      const current = await sourceRef(ctx, branch);
      if (current.dir || current.sha !== source.sha) return false;
    }
    return source.sha;
  } catch {
    return false;
  }
}
