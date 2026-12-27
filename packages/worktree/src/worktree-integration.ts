import { existsSync } from 'node:fs';
import { open, readFile, rename, unlink } from 'node:fs/promises';
import { isAbsolute, resolve } from 'node:path';
import { holdCandidate } from './worktree-candidate.js';
import type { GitWorkspace } from './worktree-git.js';
import { withIntegrationLock } from './worktree-hold.js';
import { prepareMerge, recordSquash } from './worktree-safety.js';
import type { MergeOpts, MergeResult } from './worktree-types.js';

const oid = /^(?:[a-f0-9]{40}|[a-f0-9]{64})$/;

async function head(ctx: GitWorkspace, cwd: string) {
  const result = await ctx.runGit(['rev-parse', '--verify', 'HEAD'], cwd);
  const sha = result.stdout.trim();
  if (result.code !== 0 || !oid.test(sha)) throw new Error('Cannot verify integration HEAD');
  return sha;
}

async function checkCandidate(ctx: GitWorkspace, dir: string, tip: string) {
  const detached = await ctx.runGit(['symbolic-ref', '--quiet', 'HEAD'], dir);
  const status = await ctx.runGit(
    ['status', '--porcelain', '--untracked-files=no', '--ignore-submodules=none'],
    dir,
  );
  if (detached.code !== 1 || status.code !== 0 || status.stdout || (await head(ctx, dir)) !== tip) {
    throw new Error('Integration candidate changed or could not be verified');
  }
}

async function tree(ctx: GitWorkspace, commit: string) {
  const result = await ctx.runGit(['rev-parse', '--verify', `${commit}^{tree}`], ctx.projectRoot);
  if (result.code !== 0) throw new Error('Cannot compare the candidate with its source');
  return result.stdout.trim();
}

/**
 * Show the candidate in the worktree while it is checked. Its own work is
 * committed (prepareMerge refuses anything else), so whatever is there
 * afterwards was made by the check.
 */
async function checkInWorktree<T>(
  { runGit }: GitWorkspace,
  dir: string,
  branch: string,
  tip: string,
  check: () => Promise<T>,
  elsewhere: () => Promise<T>,
): Promise<T> {
  // Refuses when an ignored or untracked file is in the way; nothing changed then.
  const shown = await runGit(['checkout', '--no-overwrite-ignore', '--detach', tip, '--'], dir);
  if (shown.code !== 0) return elsewhere();
  const restore = async () => {
    const restored = await runGit(['checkout', '--force', branch, '--'], dir);
    if (restored.code !== 0) throw new Error(restored.stderr || 'Cannot restore the worktree');
    await runGit(['clean', '-fd'], dir);
  };
  let result: T;
  try {
    result = await check();
  } catch (error) {
    await restore();
    throw error;
  }
  await restore();
  return result;
}

/** Keep ordinary checkout/switch out while preparing the replacement index. The
 * named compare-and-swap, not the current HEAD, decides which ref can move. */
async function publish(ctx: GitWorkspace, base: string, original: string, tip: string) {
  const { projectRoot, runGit } = ctx;
  const location = await runGit(
    ['rev-parse', '--path-format=absolute', '--git-path', 'index'],
    projectRoot,
  );
  const index = location.stdout.replace(/\r?\n$/, '');
  if (location.code !== 0 || !isAbsolute(index)) throw new Error('Cannot locate checkout index');
  const lock = `${index}.lock`;
  const file = await open(lock, 'wx');
  const ref = `refs/heads/${base}`;
  let published = false;
  try {
    try {
      await file.writeFile(await readFile(index));
    } finally {
      await file.close();
    }
    const branch = await runGit(['symbolic-ref', '--quiet', 'HEAD'], projectRoot);
    if (
      branch.code !== 0 ||
      branch.stdout.trim() !== ref ||
      (await head(ctx, projectRoot)) !== original
    )
      throw new Error('Destination changed before publication; retry the merge');
    const status = await runGit(
      ['status', '--porcelain', '--untracked-files=no'],
      projectRoot,
      lock,
    );
    if (status.code !== 0 || status.stdout) throw new Error('Destination is no longer clean');

    // Two-tree checkout refuses collisions. Never reset a user's working tree.
    const checkout = (from: string, to: string) =>
      runGit(['read-tree', '-m', '-u', from, to], projectRoot, lock);
    const applied = await checkout(original, tip);
    if (applied.code !== 0) throw new Error(applied.stderr || 'Cannot apply integration tree');
    try {
      const update = await runGit(['update-ref', '--no-deref', ref, tip, original], projectRoot);
      if (update.code !== 0) throw new Error(update.stderr || 'Destination ref changed');
      published = true;
    } catch (error) {
      const restored = await checkout(tip, original);
      if (restored.code !== 0)
        throw new Error('Publication failed; inspect checkout before retrying', { cause: error });
      throw error;
    }
    // On installation failure retain the prepared index for recovery. After a
    // successful rename the lock path can immediately belong to another writer.
    await rename(lock, index);
  } finally {
    if (!published) await unlink(lock);
  }
}

/** Prepare independently. Only the final revision checks, fast-forward and receipt share a lock. */
export async function integrateIsolated(
  ctx: GitWorkspace,
  branch: string,
  source: { base: string; sha: string; dir: string },
  opts: MergeOpts,
  build: (dir: string) => Promise<MergeResult>,
): Promise<MergeResult> {
  const { projectRoot, runGit } = ctx;
  const original = await head(ctx, projectRoot);
  const { dir, release } = await holdCandidate(ctx.worktreesRoot, original);
  try {
    const add = await runGit(['worktree', 'add', '--detach', '--', dir, original], projectRoot);
    if (add.code !== 0)
      throw new Error(add.stderr || 'Cannot create detached integration checkout');
    const result = await build(dir);
    if (!result.ok) return result;
    const tip = await head(ctx, dir);
    const noop = tip === original;
    if (!noop) {
      const parents = await runGit(['rev-list', '--parents', '-1', tip], dir);
      const expected =
        opts.squash === false ? `${tip} ${original} ${source.sha}` : `${tip} ${original}`;
      if (parents.code !== 0 || parents.stdout.trim() !== expected)
        throw new Error('Unexpected integration commit parents');
    }
    await checkCandidate(ctx, dir, tip);
    if (opts.verify) {
      const verify = opts.verify;
      const unchanged =
        opts.verifiedTree !== undefined && (await tree(ctx, tip)) === opts.verifiedTree;
      const check = (cwd: string) =>
        verify({ cwd, resolved: result.resolved === true, base: original, unchanged });
      const verdict =
        opts.verifyInWorktree && !unchanged
          ? await checkInWorktree(
              ctx,
              source.dir,
              branch,
              tip,
              // Git prints forward slashes, also on Windows.
              () => check(resolve(source.dir)),
              () => check(dir),
            )
          : await check(dir);
      if (!verdict.ok)
        return { ok: false, stderr: verdict.reason || 'Candidate verification failed' };
    }
    return await withIntegrationLock(ctx, async () => {
      await checkCandidate(ctx, dir, tip);
      const current = await prepareMerge(ctx, branch, source.base, source.dir);
      if ('reason' in current) return { ok: false, stderr: current.reason };
      const sourceMoved = current.sha !== source.sha || current.dir !== source.dir;
      if (sourceMoved || (await head(ctx, projectRoot)) !== original) {
        return {
          ok: false,
          ...(sourceMoved ? {} : { baseMoved: true }),
          stderr: 'Source or destination changed during verification; retry the merge',
        };
      }
      if (!noop) {
        await publish(ctx, source.base, original, tip);
      }
      if (opts.squash !== false) {
        // A resolver can deliberately keep the base verbatim. It cannot certify
        // a different source tree for deletion; retain that checkout for review.
        const proven = await recordSquash(ctx, branch, source.base, source.sha, tip, noop).catch(
          () => false,
        );
        if (noop && !result.resolved && !proven)
          throw new Error('Could not verify or record empty squash; kept for review');
      }
      return { ...result, publishedSha: noop ? null : tip };
    });
  } finally {
    // Only the disposable checkout we created can contain speculative conflicts.
    // Never reset the user's checkout, and never retry a published merge over a cleanup error.
    const removed = await runGit(['worktree', 'remove', '--force', '--', dir], projectRoot).catch(
      () => undefined,
    );
    // Keep the record of a checkout that could not be removed: it proves what it is.
    if (removed?.code === 0 || !existsSync(dir)) await release();
  }
}
