import { execFileSync } from 'node:child_process';
import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { isolationRefusal, probeIsolation } from '../src/isolation.js';

let dir = '';
const git = (...args: string[]) => execFileSync('git', args, { cwd: dir, windowsHide: true });
beforeEach(async () => {
  dir = await fs.mkdtemp(path.join(os.tmpdir(), 'wstack-isolation-'));
});
afterEach(async () => {
  vi.unstubAllEnvs();
  await fs.rm(dir, { recursive: true, force: true, maxRetries: 20, retryDelay: 250 });
});

it('tells a folder without a repository from one git cannot use', async () => {
  expect(await probeIsolation(dir)).toEqual({ state: 'no_repository' });
  // A damaged repository, seen from a folder inside it.
  await fs.mkdir(path.join(dir, '.git'));
  await fs.mkdir(path.join(dir, 'sub'));
  for (const folder of [dir, path.join(dir, 'sub')])
    expect(await probeIsolation(folder)).toMatchObject({
      state: 'unavailable',
      reason: expect.stringContaining('not a git repository'),
    });
});

it('is ready only once there is a commit to branch from', async () => {
  git('init', '-q');
  expect(await probeIsolation(dir)).toEqual({
    state: 'unavailable',
    reason: 'the repository has no commit yet',
  });
  git(
    '-c',
    'user.name=T',
    '-c',
    'user.email=t@example.test',
    'commit',
    '-qm',
    'x',
    '--allow-empty',
  );
  expect(await probeIsolation(dir)).toEqual({ state: 'ready' });
});

it('does not call a repository "none" when git itself is missing', async () => {
  git('init', '-q');
  for (const name of Object.keys(process.env))
    if (name.toUpperCase() === 'PATH') vi.stubEnv(name, dir);
  const answer = await probeIsolation(dir);
  expect(answer).toMatchObject({ state: 'unavailable', reason: expect.stringMatching(/\S/) });
});

it('says that nothing changed and how to go on', () => {
  const text = isolationRefusal('git is missing', 'WRONGSTACK_SDD_WORKTREES');
  expect(text).toContain('git is missing');
  expect(text).toContain('Your files are unchanged');
  expect(text).toContain('WRONGSTACK_SDD_WORKTREES=0');
});
