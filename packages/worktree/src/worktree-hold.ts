/**
 * Ownership holds on managed checkouts that outlive the manager instance that
 * created them — today an isolated Goal's workspace. The handle-free sweeps
 * (`cleanupAllManaged`, `removeOne`) see every checkout under the managed root
 * and could not tell a crashed run's leftover from a live Goal running in this
 * or another process, so an SDD run's stale sweep deleted a running Goal's
 * checkout and its unmerged branch.
 *
 * A hold is two records, because both kinds of sweeper exist:
 *  - an in-process count, for a sweeper in the SAME process (a WebUI server
 *    runs Goals and SDD runs side by side), and
 *  - `<worktreesRoot>/.holds/<slug>.json` carrying the holder's pid, for a
 *    sweeper in ANOTHER process. A marker whose pid is gone is stale: a
 *    crashed holder never blocks cleanup for good.
 *
 * @module worktree/worktree-hold
 */
import { realpathSync } from 'node:fs';
import * as fsp from 'node:fs/promises';
import { basename, dirname, isAbsolute, join, resolve } from 'node:path';
import { atomicWrite, isPidAlive, withFileLock } from '@wrongstack/core/utils';
import type { GitRunner } from './worktree-git.js';

type Repository = { projectRoot: string; runGit: GitRunner };

async function withRepositoryLock<T>(
  ctx: Repository,
  key: string,
  run: (commonDir: string) => Promise<T>,
  timeoutMs = 5_000,
): Promise<T> {
  const common = await ctx.runGit(['rev-parse', '--git-common-dir'], ctx.projectRoot);
  const path = common.stdout.replace(/\r?\n$/, '');
  if (common.code !== 0 || !path || /[\r\n]/.test(path))
    throw new Error('Cannot locate repository lock directory');
  const commonDir = isAbsolute(path) ? path : resolve(ctx.projectRoot, path);
  return withFileLock(join(commonDir, key), () => run(commonDir), {
    timeoutMs,
    staleMs: 120_000,
  });
}

/**
 * All linked checkouts share the publication lock. It is held over several git
 * commands, which take seconds on a busy machine; the next publisher waits for
 * them instead of failing a finished merge.
 */
export function withIntegrationLock<T>(
  ctx: Repository,
  publish: (commonDir: string) => Promise<T>,
) {
  return withRepositoryLock(ctx, 'wrongstack-integration', publish, 20_000);
}

/** A blocked allocation must not prevent cleanup of unrelated managed branches. */
export function withBranchLock<T>(
  ctx: Repository,
  branch: string,
  run: (commonDir: string) => Promise<T>,
) {
  return withRepositoryLock(ctx, `wrongstack-branch-${encodeURIComponent(branch)}`, run);
}

interface HoldMarker {
  pid: number;
  ownerId: string;
  at: string;
}

const inProcessHolds = new Map<string, number>();
const holdGenerations = new Map<string, number>();

function canonicalPath(dir: string): string {
  let cur = resolve(dir);
  const tail: string[] = [];
  while (true) {
    try {
      const real = realpathSync(cur);
      return tail.length > 0 ? join(real, ...tail.reverse()) : real;
    } catch {
      const parent = dirname(cur);
      if (parent === cur) return resolve(dir);
      tail.push(basename(cur));
      cur = parent;
    }
  }
}

function holdKey(dir: string): string {
  const abs = canonicalPath(dir);
  return process.platform === 'win32' || process.platform === 'darwin' ? abs.toLowerCase() : abs;
}

function markerPath(worktreesRoot: string, dir: string): string {
  return join(resolve(worktreesRoot), '.holds', `${basename(resolve(dir))}.json`);
}

async function readMarker(file: string): Promise<HoldMarker | null> {
  try {
    const raw = (await fsp.readFile(file, 'utf8')).replace(/^\uFEFF/, '');
    const parsed = JSON.parse(raw) as Partial<HoldMarker> | null;
    return parsed !== null &&
      typeof parsed === 'object' &&
      typeof parsed.pid === 'number' &&
      Number.isSafeInteger(parsed.pid) &&
      parsed.pid > 0 &&
      typeof parsed.ownerId === 'string' &&
      parsed.ownerId.trim().length > 0
      ? (parsed as HoldMarker)
      : null;
  } catch {
    return null;
  }
}

/**
 * Hold `dir` (a checkout under `worktreesRoot`) for `ownerId` until the
 * returned release runs. Idempotent release; nested holds are counted.
 */
export async function holdManagedWorktree(
  worktreesRoot: string,
  dir: string,
  ownerId: string,
): Promise<() => Promise<void>> {
  const key = holdKey(dir);
  const gen = (holdGenerations.get(key) ?? 0) + 1;
  holdGenerations.set(key, gen);
  inProcessHolds.set(key, (inProcessHolds.get(key) ?? 0) + 1);
  const file = markerPath(worktreesRoot, dir);
  const normalizedOwnerId = ownerId.trim() || 'unknown';
  try {
    await fsp.mkdir(join(resolve(worktreesRoot), '.holds'), { recursive: true });
    const marker: HoldMarker = {
      pid: process.pid,
      ownerId: normalizedOwnerId,
      at: new Date().toISOString(),
    };
    await atomicWrite(file, JSON.stringify(marker), { mode: 0o600 });
  } catch {
    // The in-process hold still protects same-process sweeps; a missing
    // marker only weakens the cross-process guard.
  }
  let released = false;
  return async () => {
    if (released) return;
    released = true;
    const left = (inProcessHolds.get(key) ?? 1) - 1;
    if (left > 0) {
      inProcessHolds.set(key, left);
      return;
    }
    inProcessHolds.delete(key);
    // Nested holds may be released in any order; only a new acquisition
    // during this release's asynchronous read should prevent marker removal.
    const releaseGeneration = holdGenerations.get(key);
    const current = await readMarker(file);
    if ((inProcessHolds.get(key) ?? 0) > 0 || holdGenerations.get(key) !== releaseGeneration)
      return;
    if (current?.pid === process.pid) await fsp.unlink(file).catch(() => undefined);
  };
}

/** Who recorded a hold on `dir`, also when that process is gone. */
export async function managedHoldOwner(
  worktreesRoot: string,
  dir: string,
): Promise<string | undefined> {
  return (await readMarker(markerPath(worktreesRoot, dir)))?.ownerId;
}

/** True while some live holder — this process or another — owns `dir`. */
export async function isManagedWorktreeHeld(worktreesRoot: string, dir: string): Promise<boolean> {
  const key = holdKey(dir);
  if ((inProcessHolds.get(key) ?? 0) > 0) return true;
  const marker = await readMarker(markerPath(worktreesRoot, dir));
  // F3: a same-process hold may have been acquired while the marker read was
  // in flight (its count increments synchronously; the marker write is async,
  // and an own-pid marker is ignored below). The answer must reflect live
  // ownership at resolution time, or a sweep deletes a checkout this process
  // is actively holding — the exact loss holds exist to prevent.
  if ((inProcessHolds.get(key) ?? 0) > 0) return true;
  // Our own pid without an in-process hold is a marker a release failed to
  // remove; another live pid is a real holder.
  return marker !== null && marker.pid !== process.pid && isPidAlive(marker.pid);
}
