import { spawnSync } from 'node:child_process';
import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import type { RunResult } from '../src/worktree-types.js';
import { gitSafetyFixture } from './git-safety-fixture.js';

/** Records every git invocation and returns scripted results. */
export function stubRunner(
  script: (args: string[]) => RunResult = () => ({ code: 0, stdout: '', stderr: '' }),
  checkouts: [string, string][] = [],
) {
  const safety = gitSafetyFixture(checkouts);
  const calls: Array<{ args: string[]; cwd: string }> = [];
  const run = async (args: string[], cwd: string): Promise<RunResult> => {
    calls.push({ args, cwd });
    return safety(args, cwd) ?? script(args);
  };
  return { calls, run };
}

// Stub-git tests still hit the real filesystem for the worktrees-root mkdir,
// so the fake project root must be writable on every platform — a literal
// '/proj' EACCES-fails on POSIX CI (and silently "works" on Windows only
// because D:\proj happens to be creatable).
export const PROJ = path.join(os.tmpdir(), `wm-proj-${process.pid}-${crypto.randomUUID()}`);

export const gitAvailable = spawnSync('git', ['--version'], { stdio: 'ignore' }).status === 0;
export const GIT_ENV = {
  ...process.env,
  GIT_AUTHOR_NAME: 'T',
  GIT_AUTHOR_EMAIL: 't@t',
  GIT_COMMITTER_NAME: 'T',
  GIT_COMMITTER_EMAIL: 't@t',
};

export async function makeRepo(): Promise<string> {
  const base = await fs.mkdtemp(path.join(os.tmpdir(), 'wm-real-'));
  spawnSync('git', ['init', '-q', base], { stdio: 'ignore' });
  await fs.writeFile(path.join(base, 'seed.txt'), 'line1\nline2\nline3\n');
  spawnSync('git', ['-C', base, 'add', '-A'], { stdio: 'ignore', env: GIT_ENV });
  spawnSync('git', ['-C', base, 'commit', '-q', '-m', 'init'], { stdio: 'ignore', env: GIT_ENV });
  spawnSync('git', ['-C', base, 'branch', '-M', 'main'], { stdio: 'ignore', env: GIT_ENV });
  return base;
}
