import { AsyncLocalStorage } from 'node:async_hooks';
import type { ChildProcess } from 'node:child_process';
import { constants, setPriority } from 'node:os';

// Keep concurrent shell calls isolated without rewriting the approved command.
const jobs = new AsyncLocalStorage<{ target: string }>();
export function withWindowsJob<T>(target: string, run: () => T): T {
  return jobs.run({ target }, run);
}

export function jobEnvironment(env: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  const job = jobs.getStore();
  if (!job) return env;
  for (const key of Object.keys(env)) {
    if (key.toUpperCase() === 'CARGO_TARGET_DIR') delete env[key];
  }
  env.CARGO_TARGET_DIR = job.target;
  return env;
}

export function applyJobPriority(child: ChildProcess): void {
  if (process.platform !== 'win32' || !jobs.getStore() || !child.pid) return;
  try {
    setPriority(child.pid, constants.priority.PRIORITY_BELOW_NORMAL);
  } catch (error) {
    if (error instanceof Error && 'code' in error && error.code === 'ESRCH') return;
    child.kill();
    throw error;
  }
}
