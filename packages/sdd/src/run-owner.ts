import { hostname } from 'node:os';

/** The process that executes a run and is the only reader of its command queue. */
export interface SddRunOwner {
  pid: number;
  host: string;
}

export function currentRunOwner(): SddRunOwner {
  return { pid: process.pid, host: hostname() };
}

/**
 * True only when the process of the run is proven gone. A slow run is not: how
 * long a run stays silent says nothing. Without an owner on record, or with one
 * on another machine, nothing is proven.
 */
export function isRunOrphaned(board: { owner?: SddRunOwner | undefined }): boolean {
  const { owner } = board;
  if (!owner || owner.host !== hostname() || !Number.isInteger(owner.pid) || owner.pid <= 0)
    return false;
  try {
    process.kill(owner.pid, 0);
    return false;
  } catch (error) {
    // Any other error (no permission, unknown) is not a proof.
    return (error as NodeJS.ErrnoException).code === 'ESRCH';
  }
}
