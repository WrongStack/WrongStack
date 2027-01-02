import { execFileSync, spawn } from 'node:child_process';
import { existsSync, readdirSync } from 'node:fs';
import { mkdir, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { WorktreeManager } from '../src/worktree-manager.js';
import { GIT_ENV, makeRepo } from './manager-fixtures.js';

let root: string;
const git = (dir: string, ...args: string[]) =>
  execFileSync('git', args, { cwd: dir, env: GIT_ENV, encoding: 'utf8' }).trim();
const managed = () => join(root, '.wrongstack', 'worktrees');
const leftovers = () => readdirSync(managed()).filter((name) => name.startsWith('.integration-'));

beforeEach(async () => {
  root = await makeRepo();
  await writeFile(join(root, '.gitignore'), '.wrongstack/\nnode_modules/\n');
  git(root, 'add', '.gitignore');
  git(root, 'commit', '-qm', 'ignore');
});
afterEach(() => rm(root, { force: true, recursive: true, maxRetries: 5 }));

/** Another process merges and is killed while its check runs. */
async function killedDuringCheck() {
  const source = pathToFileURL(join(import.meta.dirname, '../src/worktree-manager.ts')).href;
  const child = spawn(
    // A `bun` on the PATH can be a .cmd shim, which takes no script as an argument.
    process.versions.bun ? process.execPath : 'bun',
    [
      '-e',
      `import { writeFileSync } from 'node:fs';
import { WorktreeManager } from ${JSON.stringify(source)};
const wm = new WorktreeManager({ projectRoot: ${JSON.stringify(root)} });
const h = await wm.allocate('task');
writeFileSync(h.dir + '/work.txt', 'work');
await wm.commitAll(h, 'work');
await wm.merge(h, { verify: async () => { console.log('CHECKING'); await new Promise((r) => setTimeout(r, 600000)); return { ok: true }; } });`,
    ],
    { cwd: root, env: { ...process.env, ...GIT_ENV }, stdio: ['ignore', 'pipe', 'inherit'] },
  );
  await new Promise<void>((resolve, reject) => {
    child.once('error', reject);
    child.once('exit', (code) => reject(new Error(`ended early: ${code}`)));
    child.stdout.on('data', (text) => String(text).includes('CHECKING') && resolve());
  });
  const kill = async () => {
    child.removeAllListeners('exit');
    const gone = new Promise((resolve) => child.once('exit', resolve));
    child.kill('SIGKILL');
    await gone;
  };
  return { kill, dir: join(managed(), leftovers()[0]!) };
}

it('collects the candidate of a killed merge, but never the one of a live merge', async () => {
  const { kill, dir } = await killedDuringCheck();
  const wm = new WorktreeManager({ projectRoot: root });
  try {
    await wm.cleanupStale();
    expect(existsSync(dir)).toBe(true);
  } finally {
    await kill();
  }
  // A check may have left links into the project here.
  await mkdir(join(root, 'precious'));
  await writeFile(join(root, 'precious', 'file.txt'), 'keep');
  await mkdir(join(dir, 'node_modules'));
  await symlink(
    join(root, 'precious'),
    join(dir, 'node_modules', 'lib'),
    process.platform === 'win32' ? 'junction' : 'dir',
  );
  expect((await wm.cleanupStale()).removed).toBeGreaterThan(0);
  expect(leftovers()).toEqual([]);
  expect(git(root, 'worktree', 'list', '--porcelain')).not.toContain('.integration-');
  expect(await readFile(join(root, 'precious', 'file.txt'), 'utf8')).toBe('keep');
  // The unmerged work of the task itself stays.
  expect(git(root, 'branch', '--list', 'wstack/ap/*')).not.toBe('');
}, 180_000);

it.each(['an edit', 'a new file', 'a commit'])(
  'keeps the candidate of a killed merge when it holds %s of a person',
  async (what) => {
    const { kill, dir } = await killedDuringCheck();
    await kill();
    await writeFile(join(dir, what === 'an edit' ? 'work.txt' : 'mine.txt'), 'mine');
    if (what === 'a commit') {
      git(dir, 'add', '-A');
      git(dir, 'commit', '-qm', 'mine');
    }
    await new WorktreeManager({ projectRoot: root }).cleanupStale();
    expect(existsSync(dir)).toBe(true);
  },
  60_000,
);

it.each(['a named branch', 'a reset to HEAD~1'])(
  'keeps a leftover candidate after %s instead of deleting human work (F3401)',
  async (mode) => {
    await writeFile(join(root, 'base2.txt'), 'v2');
    git(root, 'add', 'base2.txt');
    git(root, 'commit', '-qm', 'base2');
    const baseSha = git(root, 'rev-parse', 'HEAD');
    const dir = join(managed(), '.integration-f3401');
    await mkdir(join(managed(), '.holds'), { recursive: true });
    git(root, 'worktree', 'add', '--detach', '--', dir, baseSha);
    await writeFile(
      join(managed(), '.holds', '.integration-f3401.json'),
      JSON.stringify({ pid: 99999999, ownerId: `integration:${baseSha}`, at: '' }),
    );
    if (mode === 'a named branch') {
      git(dir, 'checkout', '-qb', 'rescue-work');
      await writeFile(join(dir, 'rescue.txt'), 'human');
      git(dir, 'add', 'rescue.txt');
      git(dir, 'commit', '-qm', 'human commit');
    } else {
      git(dir, 'reset', '--hard', 'HEAD~1');
    }
    await new WorktreeManager({ projectRoot: root }).cleanupStale();
    expect(existsSync(dir)).toBe(true);
  },
  60_000,
);
