import { execFile } from 'node:child_process';
import { isProcessAlive } from '../locks/pid-lease.js';
import type { ProcessControl } from '../ports.js';

const isWin = process.platform === 'win32';

/** Kill a process and its children: `taskkill /T` on Windows, the process group elsewhere. */
export async function killTree(pid: number): Promise<void> {
  if (!isProcessAlive(pid)) return;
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

export const defaultProcessControl: ProcessControl = {
  isAlive: isProcessAlive,
  kill: killTree,
};
