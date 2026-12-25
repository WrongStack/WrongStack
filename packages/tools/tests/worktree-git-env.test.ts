/**
 * An agent that works in one of our worktrees must not reach the repository
 * that GIT_DIR of the parent process names; in any other folder a person who
 * sets GIT_DIR keeps it.
 */
import { execFileSync } from 'node:child_process';
import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import type { Context } from '@wrongstack/core/agent';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { bashTool } from '../src/bash.js';
import { execTool } from '../src/exec.js';
import { gitTool } from '../src/git.js';
import { mkSandbox, newSignal } from './fixtures.js';

let sb: Awaited<ReturnType<typeof mkSandbox>>;
let copy: Context;
/** A repository that is not one of our worktrees. */
let plain: Context;
const at = (dir: string): Context =>
  Object.assign(Object.create(sb.ctx), { projectRoot: dir, cwd: dir, workingDir: dir });
const git = (cwd: string, ...args: string[]) =>
  execFileSync('git', args, { cwd, encoding: 'utf8', windowsHide: true });

beforeEach(async () => {
  sb = await mkSandbox();
  const dir = path.join(sb.dir, '.wrongstack', 'worktrees', 'copy');
  const other = path.join(sb.dir, 'plain');
  await fs.mkdir(dir, { recursive: true });
  await fs.mkdir(other);
  git(sb.dir, 'init', '-q', '-b', 'user');
  git(dir, 'init', '-q', '-b', 'copy');
  git(other, 'init', '-q', '-b', 'plain-branch');
  copy = at(dir);
  plain = at(other);
  vi.stubEnv('GIT_DIR', path.join(sb.dir, '.git'));
  vi.stubEnv('GIT_INDEX_FILE', path.join(sb.dir, '.git', 'index'));
});
afterEach(async () => {
  vi.unstubAllEnvs();
  await sb.cleanup();
});

const args = ['symbolic-ref', '--short', 'HEAD'];
const branchSeenBy = {
  bash: (ctx: Context) =>
    bashTool.execute({ command: `git ${args.join(' ')}` }, ctx, { signal: newSignal() }),
  exec: (ctx: Context) =>
    execTool.execute({ command: 'git', args: ['status', '-sb'] }, ctx, { signal: newSignal() }),
  git: (ctx: Context) => gitTool.execute({ command: 'status' }, ctx, { signal: newSignal() }),
};

it.each(Object.entries(branchSeenBy))(
  '%s uses the repository of the worktree',
  async (_, run) => {
    expect(JSON.stringify(await run(copy))).toMatch(/\bcopy\b/);
    expect(JSON.stringify(await run(plain))).toMatch(/\buser\b/);
  },
  60_000,
);
