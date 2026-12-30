import { randomUUID } from 'node:crypto';
import { promises as fsp } from 'node:fs';
import * as path from 'node:path';
import { LoomError } from '../errors.js';

/**
 * Process-backed lease file, the same shape as goal's `.active-run.lock`: a
 * live PID keeps the lease indefinitely; a dead PID (or an unparseable body
 * older than the grace window) is reclaimed by the next acquirer.
 */

interface LeaseBody {
  ownerId: string;
  pid: number;
  acquiredAt: number;
}

const UNPARSEABLE_GRACE_MS = 5_000;

export type Release = () => Promise<void>;

export function isProcessAlive(pid: number): boolean {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    // EPERM: the process exists but belongs to another user.
    return (err as NodeJS.ErrnoException).code === 'EPERM';
  }
}

async function readLease(file: string): Promise<LeaseBody | null> {
  try {
    const body = JSON.parse(await fsp.readFile(file, 'utf8')) as Partial<LeaseBody>;
    if (typeof body.pid !== 'number' || typeof body.ownerId !== 'string') return null;
    return { ownerId: body.ownerId, pid: body.pid, acquiredAt: Number(body.acquiredAt) || 0 };
  } catch {
    return null;
  }
}

function sameLease(a: LeaseBody, b: LeaseBody): boolean {
  return a.ownerId === b.ownerId && a.pid === b.pid && a.acquiredAt === b.acquiredAt;
}

interface MutexBody {
  pid: number;
  token: string;
}

async function readMutex(file: string): Promise<MutexBody | null> {
  try {
    const body = JSON.parse(await fsp.readFile(file, 'utf8')) as Partial<MutexBody>;
    if (typeof body.pid !== 'number' || typeof body.token !== 'string') return null;
    return { pid: body.pid, token: body.token };
  } catch {
    return null;
  }
}

async function isOld(file: string): Promise<boolean> {
  const stat = await fsp.stat(file).catch(() => null);
  return stat !== null && Date.now() - stat.mtimeMs >= UNPARSEABLE_GRACE_MS;
}

/**
 * Clear a reclaim mutex whose owner has died. Age alone never proves the
 * critical section ended: a live owner stalled past the grace window (suspend,
 * debugger, load) still holds it. Only a dead owner's mutex, or an empty one
 * past the grace window (a crash between create and write), is cleared. It is
 * moved aside first and checked to be the one judged dead, so a mutex another
 * process just took is put back rather than deleted.
 */
async function clearDeadMutex(mutex: string): Promise<void> {
  const judged = await readMutex(mutex);
  if (judged ? isProcessAlive(judged.pid) : !(await isOld(mutex))) return;
  const aside = `${mutex}.${randomUUID()}.stale`;
  try {
    await fsp.rename(mutex, aside);
  } catch {
    return;
  }
  const moved = await readMutex(aside);
  const same = judged ? moved?.token === judged.token : moved === null && (await isOld(aside));
  // Not the one judged dead: restore it unless a newer mutex already took its place.
  if (!same) await fsp.link(aside, mutex).catch(() => undefined);
  await fsp.unlink(aside).catch(() => undefined);
}

/**
 * Delete a lease judged stale, under a `wx` reclaim mutex: two acquirers that
 * both judged the same dead lease must not both delete, or the second deletes
 * the lease the first just created. Under the mutex the lease is read again and
 * deleted only if it is still the one judged stale. A busy mutex is
 * `lease-busy`; the mutex records its owner, is cleared only once that owner
 * is dead, and is released only by the owner whose token it still holds.
 */
async function reclaimStale(file: string, judged: LeaseBody | null): Promise<void> {
  const mutex = `${file}.reclaim`;
  const token = randomUUID();
  try {
    const handle = await fsp.open(mutex, 'wx', 0o600);
    try {
      await handle.writeFile(JSON.stringify({ pid: process.pid, token } satisfies MutexBody));
    } finally {
      await handle.close();
    }
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== 'EEXIST') throw err;
    await clearDeadMutex(mutex);
    throw new LoomError(
      'lease-busy',
      `${path.basename(file)} is being reclaimed by another process`,
    );
  }
  try {
    const current = await readLease(file);
    let stale: boolean;
    if (judged) stale = current !== null && sameLease(current, judged);
    else {
      const stat = current ? null : await fsp.stat(file).catch(() => null);
      stale = stat !== null && Date.now() - stat.mtimeMs >= UNPARSEABLE_GRACE_MS;
    }
    if (stale) await fsp.unlink(file).catch(() => undefined);
  } finally {
    if ((await readMutex(mutex))?.token === token) await fsp.unlink(mutex).catch(() => undefined);
  }
}

export interface LeaseOptions {
  /** Injected for tests. */
  isAlive?: ((pid: number) => boolean) | undefined;
  pid?: number | undefined;
}

/** Try once. Throws LoomError('lease-busy') when a live owner holds it. */
export async function acquireLease(
  file: string,
  ownerId: string,
  opts: LeaseOptions = {},
): Promise<Release> {
  const isAlive = opts.isAlive ?? isProcessAlive;
  const pid = opts.pid ?? process.pid;
  await fsp.mkdir(path.dirname(file), { recursive: true });
  for (let attempt = 0; attempt < 3; attempt += 1) {
    try {
      const handle = await fsp.open(file, 'wx', 0o600);
      const mine: LeaseBody = { ownerId, pid, acquiredAt: Date.now() };
      try {
        await handle.writeFile(JSON.stringify(mine));
      } finally {
        await handle.close();
      }
      let released = false;
      return async () => {
        if (released) return;
        released = true;
        const current = await readLease(file);
        if (!current || !sameLease(current, mine)) return;
        await fsp.unlink(file).catch(() => undefined);
      };
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== 'EEXIST') throw err;
      const current = await readLease(file);
      if (current) {
        if (isAlive(current.pid)) {
          throw new LoomError(
            'lease-busy',
            `${path.basename(file)} is held by ${current.ownerId} (pid ${current.pid})`,
          );
        }
      } else {
        const stat = await fsp.stat(file).catch(() => null);
        if (stat && Date.now() - stat.mtimeMs < UNPARSEABLE_GRACE_MS) {
          throw new LoomError(
            'lease-busy',
            `${path.basename(file)} is being written by another process`,
          );
        }
      }
      await reclaimStale(file, current);
    }
  }
  throw new LoomError('lease-busy', `Could not acquire ${path.basename(file)}`);
}

export async function readLeaseOwner(
  file: string,
): Promise<{ ownerId: string; pid: number } | null> {
  const lease = await readLease(file);
  return lease ? { ownerId: lease.ownerId, pid: lease.pid } : null;
}

/** Wait until the lease is free, polling; aborts with LoomError('cancelled'). */
export async function waitForLease(
  file: string,
  ownerId: string,
  signal: AbortSignal | undefined,
  opts: LeaseOptions & {
    pollMs?: number | undefined;
    onWait?: ((holder: string) => void) | undefined;
  } = {},
): Promise<Release> {
  const pollMs = opts.pollMs ?? 1_000;
  let announced = false;
  for (;;) {
    if (signal?.aborted) throw new LoomError('cancelled', 'Cancelled while waiting for a lock');
    try {
      return await acquireLease(file, ownerId, opts);
    } catch (err) {
      if (!(err instanceof LoomError) || err.kind !== 'lease-busy') throw err;
      if (!announced) {
        announced = true;
        opts.onWait?.(err.message);
      }
    }
    await new Promise<void>((resolve) => {
      if (signal?.aborted) {
        resolve();
        return;
      }
      const onAbort = () => {
        clearTimeout(timer);
        resolve();
      };
      const timer = setTimeout(() => {
        signal?.removeEventListener('abort', onAbort);
        resolve();
      }, pollMs);
      signal?.addEventListener('abort', onAbort, { once: true });
    });
  }
}
