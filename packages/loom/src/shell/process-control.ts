import { execFile } from 'node:child_process';
import { isProcessAlive } from '../locks/pid-lease.js';
import type { ProcessControl } from '../ports.js';

const isWin = process.platform === 'win32';

/**
 * Whether `pid` may be signalled at all: never PID 0/1, this process or its
 * parent, so a bad or reused journal value cannot take down the engine itself,
 * its launcher or init.
 */
export function isKillablePid(pid: number): boolean {
  return Number.isInteger(pid) && pid > 1 && pid !== process.pid && pid !== process.ppid;
}

/** Kill a process and its children: `taskkill /T` on Windows, the process group elsewhere. */
export async function killTree(pid: number): Promise<void> {
  if (!isKillablePid(pid) || !isProcessAlive(pid)) return;
  if (isWin) {
    await new Promise<void>((resolve) => {
      execFile('taskkill', ['/PID', String(pid), '/T', '/F'], { windowsHide: true }, () =>
        resolve(),
      );
    });
    return;
  }
  try {
    process.kill(-pid, 'SIGTERM');
  } catch {
    try {
      process.kill(pid, 'SIGTERM');
    } catch {
      return;
    }
  }
  await new Promise((resolve) => setTimeout(resolve, 2_000));
  try {
    process.kill(-pid, 'SIGKILL');
  } catch {
    // Already gone.
  }
}

/**
 * Tell the engine about a started child. When that fails the node fails and its
 * write lock is released, so the child must be gone before the error leaves.
 */
export async function reportSpawn(
  pid: number,
  onSpawn: ((pid: number) => void | Promise<void>) | undefined,
  exited: Promise<unknown>,
): Promise<void> {
  try {
    await onSpawn?.(pid);
  } catch (err) {
    await killTree(pid);
    await exited;
    throw err;
  }
}

export const defaultProcessControl: ProcessControl = {
  isAlive: isProcessAlive,
  kill: killTree,
};
