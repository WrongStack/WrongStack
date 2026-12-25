import { execFileSync, spawnSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { linkWorkspaceModules } from '../src/linked-modules.js';

let project: string;
let checkout: string;

const write = (root: string, file: string, text: string | object) => {
  const full = path.join(root, file);
  fs.mkdirSync(path.dirname(full), { recursive: true });
  fs.writeFileSync(full, typeof text === 'string' ? text : JSON.stringify(text));
};
const junction = (target: string, at: string) => {
  fs.mkdirSync(path.dirname(at), { recursive: true });
  fs.symlinkSync(target, at, process.platform === 'win32' ? 'junction' : 'dir');
};
const runTest = () =>
  spawnSync('node', ['test.js'], { cwd: path.join(checkout, 'packages/app'), encoding: 'utf8' });

/** A project with an installed workspace, and a checkout inside it without `node_modules`. */
beforeEach(() => {
  project = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'linked-modules-')), 'project');
  checkout = path.join(project, '.wrongstack', 'worktrees', 'goal');
  for (const root of [project, checkout]) {
    write(root, 'package.json', { name: 'root', private: true, workspaces: ['packages/*'] });
    write(root, 'packages/lib/package.json', { name: '@acme/lib', main: 'index.js' });
    write(root, 'packages/lib/index.js', 'module.exports = () => "good";');
    write(root, 'packages/app/package.json', {
      name: 'app',
      dependencies: { '@acme/lib': '*', ext: '1', own: '1' },
    });
    write(
      root,
      'packages/app/test.js',
      'require("ext"); if (require("@acme/lib")() !== "good") process.exit(1);',
    );
  }
  write(project, 'node_modules/ext/index.js', 'module.exports = 1;');
  write(project, 'packages/app/node_modules/own/index.js', 'module.exports = 1;');
  write(project, 'node_modules/.cache/kept.txt', 'cache');
  junction(path.join(project, 'packages/lib'), path.join(project, 'node_modules/@acme/lib'));
});
afterEach(() => {
  fs.rmSync(path.dirname(project), { recursive: true, force: true, maxRetries: 10 });
});

describe('linkWorkspaceModules', () => {
  it('lets a check see the workspace package of the checkout, not of the project', async () => {
    write(checkout, 'packages/lib/index.js', 'module.exports = () => "broken";');
    expect(runTest().status).toBe(0); // The wrong answer this module exists for.
    const links = await linkWorkspaceModules(checkout, project);
    expect(runTest().status).toBe(1);
    write(checkout, 'packages/lib/index.js', 'module.exports = () => "good";');
    expect(runTest().status).toBe(0);
    expect(links).toMatchObject({ missing: [], unbuilt: [] });
    // Installed next to the package instead of at the top.
    expect(fs.existsSync(path.join(checkout, 'packages/app/node_modules/own/index.js'))).toBe(true);
    await links?.release();
  });

  it('removes only its own links and leaves the project as it was', async () => {
    const links = await linkWorkspaceModules(checkout, project);
    write(checkout, 'node_modules/.cache/new.txt', 'written by a test');
    expect(fs.existsSync(path.join(project, 'node_modules/.cache/new.txt'))).toBe(false);
    await links?.release();
    expect(fs.existsSync(path.join(checkout, 'node_modules'))).toBe(false);
    expect(fs.existsSync(path.join(checkout, 'packages/app/node_modules'))).toBe(false);
    for (const file of [
      'node_modules/ext/index.js',
      'node_modules/.cache/kept.txt',
      'node_modules/@acme/lib/index.js',
      'packages/app/node_modules/own/index.js',
    ])
      expect(fs.existsSync(path.join(project, file)), file).toBe(true);
    expect(fs.existsSync(path.join(checkout, 'packages/lib/index.js'))).toBe(true);
  });

  it('does not lead git into the project when the checkout is removed with the links', async () => {
    const root = path.join(path.dirname(project), 'repo');
    fs.cpSync(project, root, {
      recursive: true,
      filter: (file) => !file.includes('.wrongstack') && !file.includes(`${path.sep}@acme`),
    });
    junction(path.join(root, 'packages/lib'), path.join(root, 'node_modules/@acme/lib'));
    write(root, '.gitignore', 'node_modules\n.wrongstack\n');
    const git = (...args: string[]) => execFileSync('git', args, { cwd: root, stdio: 'pipe' });
    git('init', '-q', '-b', 'main');
    git('add', '.');
    git('-c', 'user.name=t', '-c', 'user.email=t@example.invalid', 'commit', '-qm', 'base');
    const copy = path.join(root, '.wrongstack', 'copy');
    git('worktree', 'add', '-q', '--detach', copy);
    // A crashed check: nobody called release().
    expect(await linkWorkspaceModules(copy, root)).toBeDefined();
    git('worktree', 'remove', '--force', copy);
    fs.rmSync(copy, { recursive: true, force: true });
    expect(fs.existsSync(path.join(root, 'node_modules/ext/index.js'))).toBe(true);
    expect(fs.existsSync(path.join(root, 'packages/lib/index.js'))).toBe(true);
  }, 60_000);

  it('links a package that this work added and drops one that it removed', async () => {
    write(checkout, 'packages/fresh/package.json', { name: '@acme/fresh', main: 'index.js' });
    write(checkout, 'packages/fresh/index.js', 'module.exports = 1;');
    fs.rmSync(path.join(checkout, 'packages/lib'), { recursive: true });
    const links = await linkWorkspaceModules(checkout, project);
    expect(fs.existsSync(path.join(checkout, 'node_modules/@acme/fresh/index.js'))).toBe(true);
    expect(links?.missing).toEqual(['@acme/lib']);
    // The project still has the package; Node must not go on and find it there.
    expect(runTest().status).toBe(1);
    await links?.release();
    expect(fs.existsSync(path.join(checkout, 'node_modules'))).toBe(false);
  });

  it('does not let Node fall back to the package that is built in the project', async () => {
    for (const root of [project, checkout]) {
      write(root, 'packages/lib/package.json', { name: '@acme/lib', main: 'dist.js' });
      fs.rmSync(path.join(root, 'packages/lib/index.js'));
    }
    write(project, 'packages/lib/dist.js', 'module.exports = () => "good";');
    const links = await linkWorkspaceModules(checkout, project);
    expect(links?.unbuilt).toEqual(['@acme/lib']);
    expect(runTest().status).toBe(1);
    await links?.release();
  });

  it('names what the project never installed and what is built there only', async () => {
    write(checkout, 'packages/app/package.json', { name: 'app', dependencies: { brandnew: '1' } });
    for (const root of [project, checkout])
      write(root, 'packages/lib/package.json', {
        name: '@acme/lib',
        exports: { '.': { import: './dist/index.js' } },
      });
    write(project, 'packages/lib/dist/index.js', '');
    const links = await linkWorkspaceModules(checkout, project);
    expect(links).toMatchObject({ missing: ['brandnew'], unbuilt: ['@acme/lib'] });
    await links?.release();
  });

  it('understands nested, excluded and object-shaped workspace patterns', async () => {
    write(checkout, 'package.json', {
      workspaces: { packages: ['./groups/**', '!groups/skip'] },
    });
    write(checkout, 'groups/a/deep/package.json', { name: 'deep' });
    write(checkout, 'groups/skip/package.json', { name: 'skip' });
    const links = await linkWorkspaceModules(checkout, project);
    expect(fs.existsSync(path.join(checkout, 'node_modules/deep/package.json'))).toBe(true);
    expect(fs.existsSync(path.join(checkout, 'node_modules/skip'))).toBe(false);
    await links?.release();
  });

  it('does nothing without a workspace, or when the checkout has its own packages', async () => {
    write(checkout, 'node_modules/mine/index.js', '');
    expect(await linkWorkspaceModules(checkout, project)).toBeUndefined();
    fs.rmSync(path.join(checkout, 'node_modules'), { recursive: true });
    write(checkout, 'package.json', { name: 'root' });
    expect(await linkWorkspaceModules(checkout, project)).toBeUndefined();
    expect(await linkWorkspaceModules(project, project)).toBeUndefined();
  });
});
