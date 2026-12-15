import { writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { RunResult } from '../src/worktree-types.js';

export const sourceSha = 'a'.repeat(40);

/** Model the local branch and checkout probes in tests that script other Git commands. */
export function gitSafetyFixture(initial: [string, string][] = []) {
  const dirs = new Map(initial);
  const original = 'b'.repeat(40);
  const candidate = 'c'.repeat(40);
  let published = false;
  let mergeCommit = false;
  return (args: string[], cwd = ''): RunResult | undefined => {
    const detached = cwd.includes('.integration-');
    if (args.includes('--git-common-dir')) return { code: 0, stdout: cwd || tmpdir(), stderr: '' };
    if (args.includes('--git-path') && args.at(-1) === 'index') {
      const index = join(cwd, 'index');
      writeFileSync(index, '', { flag: 'a' });
      return { code: 0, stdout: index, stderr: '' };
    }
    if (args[0] === 'read-tree') return { code: 0, stdout: '', stderr: '' };
    if (args[0] === 'update-ref' && args.includes(candidate)) {
      published = true;
      return { code: 0, stdout: '', stderr: '' };
    }
    if (detached && args.includes('merge')) mergeCommit = args.includes('--no-ff');
    if (args[0] === 'rev-list' && args.includes('--parents')) {
      return {
        code: 0,
        stdout: `${candidate} ${original}${mergeCommit ? ` ${sourceSha}` : ''}`,
        stderr: '',
      };
    }
    if (args[0] === 'rev-parse' && args[1] === '--verify') {
      return { code: 0, stdout: detached || published ? candidate : original, stderr: '' };
    }
    if (args[0] === 'symbolic-ref' && detached) return { code: 1, stdout: '', stderr: '' };
    if (args[0] === 'worktree' && args[1] === 'add' && args[2] === '-b' && args[3] && args[4]) {
      dirs.set(args[3], args[4]);
    }
    if (args[0] === 'worktree' && args[1] === 'list' && args.includes('-z')) {
      const stdout = [...dirs.values()].map((dir) => `worktree ${dir}\0\0`).join('');
      return { code: 0, stdout, stderr: '' };
    }
    if (args[0] === 'worktree' && args[1] === 'remove') {
      for (const [branch, dir] of dirs) if (dir === args.at(-1)) dirs.delete(branch);
    }
    if (args[0] === 'config' && args.includes('--get-all')) {
      return { code: 1, stdout: '', stderr: '' };
    }
    if (args[0] === 'symbolic-ref') return { code: 0, stdout: 'refs/heads/main\n', stderr: '' };
    if (args[0] === 'for-each-ref') {
      const ref = args.at(-1) ?? '';
      const dir = dirs.get(ref.slice('refs/heads/'.length)) ?? '';
      return { code: 0, stdout: `${ref}\0${sourceSha}\0${dir}\n`, stderr: '' };
    }
    return undefined;
  };
}
