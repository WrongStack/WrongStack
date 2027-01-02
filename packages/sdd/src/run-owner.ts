import { hostname, uptime } from 'node:os';

/** The process that executes a run and is the only reader of its command queue. */
export interface SddRunOwner {
  pid: number;
  host: string;
}

export function currentRunOwner(): SddRunOwner {
  return { pid: process.pid, host: hostname() };
}

/** Room for a clock that was corrected after the machine started. */
const BOOT_MARGIN_MS = 60_000;

/**
 * True only when the process of the run is proven gone. A slow run is not: how
 * long a run stays silent says nothing. Without an owner on record, or with one
 * on another machine, nothing is proven. A board last written before this machine
 * started has no process left, even when its pid belongs to another program now.
 */
export function isRunOrphaned(board: {
  owner?: SddRunOwner | undefined;
  updatedAt?: number | undefined;
}): boolean {
  const { owner, updatedAt } = board;
  if (!owner || owner.host !== hostname() || !Number.isInteger(owner.pid) || owner.pid <= 0)
    return false;
  const bootedAt = Date.now() - uptime() * 1000;
  if (updatedAt !== undefined && updatedAt < bootedAt - BOOT_MARGIN_MS) return true;
  try {
    process.kill(owner.pid, 0);
    return false;
  } catch (error) {
    // Any other error (no permission, unknown) is not a proof.
    return (error as NodeJS.ErrnoException).code === 'ESRCH';
  }
}
