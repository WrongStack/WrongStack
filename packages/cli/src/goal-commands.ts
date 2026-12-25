import { spawn } from 'node:child_process';

import { access, readFile } from 'node:fs/promises';

import { join } from 'node:path';

import { buildChildEnv } from '@wrongstack/core/utils';

// The command gate lives in the goal package, so the WebUI host uses the same one.
export {
  configureGoalPolicy,
  createTailBuffer,
  isGoalCommandAllowed,
  resetGoalPolicy,
  runCmd,
} from '@wrongstack/goal';
import { isolationRefusal, probeIsolation } from '@wrongstack/worktree';

/** Async `fs.access`-style existence check — never throws. */
export async function pathExists(p: string): Promise<boolean> {
  try {
    await access(p);
    return true;
  } catch {
    return false;
  }
}

/** Cap on captured git output; the head is kept (its commands are tiny). */
const MAX_CMD_OUTPUT = 200_000;

/** Run a git command, returning trimmed stdout (empty string on failure). */
export function gitText(args: string[], cwd: string): Promise<{ code: number; out: string }> {
  return new Promise((resolve, reject) => {
    let child;
    try {
      child = spawn('git', args, {
        cwd,
        env: buildChildEnv({ checkout: true }),
        stdio: ['ignore', 'pipe', 'pipe'],
        signal: AbortSignal.timeout(10_000),
        windowsHide: true,
      });
    } catch (err) {
      // spawn throws synchronously when git is not installed.
      reject(err);
      return;
    }
    const chunks: string[] = [];
    let total = 0; // running length — avoids an O(n²) chunks.join() per data event
    const emit = (c: Buffer) => {
      if (total < MAX_CMD_OUTPUT) {
        const s = c.toString();
        chunks.push(s);
        total += s.length;
      }
    };
    child.stdout?.on('data', emit);
    child.stderr?.on('data', emit);
    child.on('error', () => resolve({ code: 1, out: chunks.join('') }));
    child.on('close', (code) => resolve({ code: code ?? 1, out: chunks.join('').trim() }));
  });
}

export async function isGitRepo(cwd: string): Promise<boolean> {
  const { code, out } = await gitText(['rev-parse', '--is-inside-work-tree'], cwd);
  return code === 0 && out.trim() === 'true';
}

/** Whether a Goal gets a checkout of its own; `refused` says why it must not start. */
export async function goalIsolation(
  root: string,
  wanted: boolean,
): Promise<{ isolated: boolean; refused?: string | undefined }> {
  const setting = 'WRONGSTACK_GOAL_WORKTREES';
  if (!wanted || process.env[setting] === '0') return { isolated: false };
  const isolation = await probeIsolation(root);
  return isolation.state === 'unavailable'
    ? { isolated: false, refused: isolationRefusal(isolation.reason, setting) }
    : { isolated: isolation.state === 'ready' };
}

/**
 * Detect the project's package manager from lockfiles at the repo root.
 * Async so the verify-step boot path doesn't block the event loop on `stat`
 * for missing files in CWD or in monorepo setups where the lockfile lives
 * several levels up.
 */
export async function detectPackageManager(root: string): Promise<string> {
  // Probe all three in parallel — every branch is a single stat each, and the
  // failure mode for a missing file is identical (EACCES/ENOENT). The first
  // hit wins; we don't care which one because only one lockfile is canonical
  // per project.
  const [pnpm, yarn, bun] = await Promise.all([
    pathExists(join(root, 'pnpm-lock.yaml')),
    pathExists(join(root, 'yarn.lock')),
    pathExists(join(root, 'bun.lockb')),
  ]);
  if (pnpm) return 'pnpm';
  if (yarn) return 'yarn';
  if (bun) return 'bun';
  return 'npm';
}

/** Read package.json scripts for a directory (empty on any failure). */
export async function readScripts(cwd: string): Promise<Record<string, string>> {
  try {
    const raw = await readFile(join(cwd, 'package.json'), 'utf8');
    const pkg = JSON.parse(raw) as { scripts?: Record<string, string> };
    return pkg.scripts ?? {};
  } catch {
    return {};
  }
}
