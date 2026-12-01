import { spawn } from 'node:child_process';
import { buildChildEnv } from '@wrongstack/core/utils';
import { resolveCachedGitIsolation } from '../auto-review-git.js';

export interface TribunalGitResult {
  stdout: string;
  stderr: string;
  code: number;
}

export interface TribunalGitOptions {
  /** Extra environment, e.g. a private `GIT_INDEX_FILE` for snapshot export. */
  env?: Record<string, string> | undefined;
  /** Text piped to stdin. */
  input?: string | undefined;
  timeoutMs?: number | undefined;
  signal?: AbortSignal | undefined;
}

/** Runs git with the repository's external programs (fsmonitor, filters) switched off. */
export type TribunalGit = (
  args: readonly string[],
  options?: TribunalGitOptions,
) => Promise<TribunalGitResult>;

const DEFAULT_TIMEOUT_MS = 30_000;

/** A git runner bound to `cwd`; fails closed (exit 1) when isolation is unavailable. */
export function createTribunalGit(cwd: string): TribunalGit {
  return async (args, options = {}) => {
    const isolation = await resolveCachedGitIsolation(cwd);
    if (!isolation) return { stdout: '', stderr: 'git isolation unavailable', code: 1 };
    const timeout = AbortSignal.timeout(options.timeoutMs ?? DEFAULT_TIMEOUT_MS);
    const signal = options.signal ? AbortSignal.any([timeout, options.signal]) : timeout;
    return new Promise((resolve) => {
      let child: ReturnType<typeof spawn>;
      try {
        child = spawn('git', [...args], {
          cwd,
          // Credential-filtered: git needs no provider keys or vault passphrase.
          env: { ...buildChildEnv(), ...isolation, ...options.env },
          stdio: [options.input === undefined ? 'ignore' : 'pipe', 'pipe', 'pipe'],
          signal,
          windowsHide: true,
        });
      } catch (err) {
        resolve({ stdout: '', stderr: String(err), code: 1 });
        return;
      }
      if (options.input !== undefined) {
        child.stdin?.on('error', () => undefined);
        child.stdin?.end(options.input);
      }
      let stdout = '';
      let stderr = '';
      // Decode across chunks so a multibyte character split at a pipe boundary survives.
      child.stdout?.setEncoding('utf8');
      child.stderr?.setEncoding('utf8');
      child.stdout?.on('data', (d: string) => {
        stdout += d;
      });
      child.stderr?.on('data', (d: string) => {
        stderr += d;
      });
      child.on('error', (err) => resolve({ stdout, stderr: stderr || String(err), code: 1 }));
      // `code` is null only when git was killed by a signal: never a success.
      child.on('close', (code) => resolve({ stdout, stderr, code: code ?? 1 }));
    });
  };
}

/** Throws with git's own message; for steps whose failure makes the review meaningless. */
export async function gitOrThrow(
  git: TribunalGit,
  args: readonly string[],
  options?: TribunalGitOptions,
): Promise<string> {
  const result = await git(args, options);
  if (result.code !== 0) {
    const detail = result.stderr.trim() || `exit ${result.code}`;
    throw new Error(`git ${args[0] ?? ''} failed: ${detail}`);
  }
  return result.stdout;
}
