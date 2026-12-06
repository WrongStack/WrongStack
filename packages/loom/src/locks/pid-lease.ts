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
      try {
        await handle.writeFile(
          JSON.stringify({ ownerId, pid, acquiredAt: Date.now() } satisfies LeaseBody),
        );
      } finally {
        await handle.close();
      }
      let released = false;
      return async () => {
        if (released) return;
        released = true;
        const current = await readLease(file);
        if (current && (current.ownerId !== ownerId || current.pid !== pid)) return;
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
      await fsp.unlink(file).catch(() => undefined);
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
    await new Promise((resolve) => setTimeout(resolve, pollMs));
  }
}
