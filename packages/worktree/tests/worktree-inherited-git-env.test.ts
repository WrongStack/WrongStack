/**
 * A git hook hands GIT_DIR and GIT_INDEX_FILE down. Git obeys them before the
 * working directory, so the manager would branch, commit and merge in the
 * repository they name.
 */
import { execFileSync } from 'node:child_process';
import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, expect, it, vi } from 'vitest';
import { removeProjectFixtureDirectory } from '../../core/tests/helpers/project-server-harness.js';
import { WorktreeManager } from '../src/worktree-manager.js';

let parent = '';
afterEach(async () => {
  vi.unstubAllEnvs();
  await removeProjectFixtureDirectory(parent, { maxRetries: 20, retryDelay: 250 });
});
const git = (cwd: string, ...args: string[]) =>
  execFileSync('git', args, { cwd, encoding: 'utf8', windowsHide: true }).trim();

async function repository(name: string) {
  const dir = path.join(parent, name);
  await fs.mkdir(dir);
  git(dir, 'init', '-q', '-b', 'main');
  git(dir, 'config', 'user.name', 'Test');
  git(dir, 'config', 'user.email', 'test@example.invalid');
  await fs.writeFile(path.join(dir, '.gitignore'), '.wrongstack/\n');
  await fs.writeFile(path.join(dir, 'a.txt'), `${name}\n`);
  git(dir, 'add', '.');
  git(dir, 'commit', '-qm', name);
  return dir;
}

it('works in its own project while the environment names another repository', async () => {
  parent = await fs.mkdtemp(path.join(os.tmpdir(), 'wstack-hook-env-'));
  const project = await repository('project');
  const user = await repository('user');
  await fs.writeFile(path.join(user, 'staged.txt'), 'work of the user\n');
  git(user, 'add', 'staged.txt');
  const head = git(user, 'rev-parse', 'HEAD');

  vi.stubEnv('GIT_DIR', path.join(user, '.git'));
  vi.stubEnv('GIT_INDEX_FILE', path.join(user, '.git', 'index'));
  const manager = new WorktreeManager({ projectRoot: project });
  const handle = await manager.allocate('task');
  const inside = handle.status === 'active';
  if (inside) await fs.writeFile(path.join(handle.dir, 'done.txt'), 'done\n');
  const saved = inside ? await manager.commitAll(handle, 'work') : undefined;
  const merged = inside
    ? await manager.merge(handle, { squash: true, message: 'merge' })
    : undefined;
  await manager.release(handle);
  vi.unstubAllEnvs();

  expect(git(user, 'diff', '--cached', '--name-only')).toBe('staged.txt');
  expect(git(user, 'rev-parse', 'HEAD')).toBe(head);
  expect(git(user, 'branch', '--list')).toBe('* main');
  expect(saved?.committed).toBe(true);
  expect(merged?.ok).toBe(true);
  expect(git(project, 'show', '--name-only', '--format=%s', 'HEAD')).toMatch(/^merge\s+done\.txt$/);
}, 120_000);
