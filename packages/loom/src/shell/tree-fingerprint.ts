import { execFile } from 'node:child_process';
import { gitIsolationEnv } from '@wrongstack/primitives';
import { contentHash } from '../fs-util.js';

function git(cwd: string, args: string[], env: NodeJS.ProcessEnv): Promise<string> {
  return new Promise((resolve) => {
    execFile(
      'git',
      args,
      { cwd, env, windowsHide: true, maxBuffer: 64 * 1024 * 1024 },
      (err, stdout) => {
        resolve(err ? '' : stdout);
      },
    );
  });
}

/**
 * Hash of the working-tree change (tracked diff + untracked file list), used
 * by loop stall detection. Reads run with the repo's untrusted git filters and
 * external diff drivers disabled. Outside a git repository the hash is of
 * empty text, so stall detection falls back to node outputs alone.
 */
export async function gitTreeFingerprint(cwd: string): Promise<string> {
  const env = { ...process.env, ...((await gitIsolationEnv(cwd)) ?? {}) };
  const [diff, untracked] = await Promise.all([
    git(cwd, ['diff', 'HEAD', '--no-ext-diff', '--no-textconv', '--no-color'], env),
    git(cwd, ['ls-files', '--others', '--exclude-standard'], env),
  ]);
  return contentHash(`${diff}\0${untracked}`);
}
