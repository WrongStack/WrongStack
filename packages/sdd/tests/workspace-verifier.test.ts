import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import type { TaskNode, TaskResult } from '@wrongstack/contracts/types';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { makeCommandVerifier } from '../src/verify-task.js';
import { withWorkspacePackages } from '../src/workspace-verifier.js';

const GOOD = 'module.exports = () => 1;';
const BROKEN = 'module.exports = () => 2;';
let project: string;
let checkout: string;

function write(root: string, file: string, content: string | object) {
  const at = path.join(root, file);
  fs.mkdirSync(path.dirname(at), { recursive: true });
  fs.writeFileSync(at, typeof content === 'string' ? content : JSON.stringify(content));
}

/** An npm workspace: `app` tests `lib`, and is installed in the project only. */
function files(root: string, lib: string, app: object = {}) {
  write(root, 'package.json', { name: 'root', private: true, workspaces: ['packages/*'] });
  write(root, 'packages/lib/package.json', { name: 'lib', version: '1.0.0', main: 'index.js' });
  write(root, 'packages/lib/index.js', lib);
  write(root, 'packages/app/package.json', {
    name: 'app',
    version: '1.0.0',
    dependencies: { lib: '*' },
    ...app,
  });
  write(root, 'packages/app/test.cjs', "if (require('lib')() !== 1) process.exit(3);");
}

beforeEach(() => {
  project = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'sdd-workspace-')));
  checkout = path.join(project, '.wrongstack', 'worktrees', 'task');
  files(project, GOOD);
  fs.mkdirSync(path.join(project, 'node_modules'));
  for (const name of ['lib', 'app'])
    fs.symlinkSync(
      path.join(project, 'packages', name),
      path.join(project, 'node_modules', name),
      process.platform === 'win32' ? 'junction' : 'dir',
    );
});
afterEach(() => fs.rmSync(project, { recursive: true, force: true, maxRetries: 5 }));

const verify = (command: string, cwd = checkout) =>
  makeCommandVerifier()({
    task: { metadata: { verificationCommand: command } } as unknown as TaskNode,
    result: {} as TaskResult,
    cwd,
  });

describe('a verification command in the worktree of a workspace project', () => {
  it('fails when the task broke a package that another one uses', async () => {
    files(checkout, BROKEN);
    expect(await verify('node packages/app/test.cjs')).toMatchObject({
      ok: false,
      reason: expect.stringContaining('exit 3'),
    });
  });

  it('passes on the packages of the task, and leaves neither links nor changes', async () => {
    files(checkout, GOOD);
    write(project, 'packages/lib/index.js', BROKEN);
    const verdict = await verify('node packages/app/test.cjs');
    expect(verdict.ok).toBe(true);
    expect(verdict.review).toBeUndefined();
    expect(fs.existsSync(path.join(checkout, 'node_modules'))).toBe(false);
    expect(fs.readFileSync(path.join(project, 'packages/lib/index.js'), 'utf8')).toBe(BROKEN);
  });

  it('does not count a pass when the command may install packages', async () => {
    files(checkout, BROKEN);
    expect(await verify('git --version')).toMatchObject({
      ok: true,
      command: { passed: false },
      review: expect.stringContaining('main checkout'),
    });
  });

  it('does not blame the work for a package that is not installed', async () => {
    files(checkout, GOOD, { dependencies: { lib: '*', 'left-pad': '1.0.0' } });
    write(checkout, 'packages/app/test.cjs', "require('left-pad');");
    expect(await verify('node packages/app/test.cjs')).toMatchObject({
      ok: true,
      review: expect.stringContaining('not installed in the project: left-pad'),
    });
  });

  it('stays as it was in the project itself and without a workspace', async () => {
    expect(await verify('node packages/app/test.cjs', project)).toEqual({ ok: true });
    write(checkout, 'package.json', { name: 'single' });
    write(checkout, 'ok.cjs', '');
    expect(await verify('node ok.cjs')).toEqual({ ok: true });
  });
});

it.each([
  ['npm test', true],
  ['cd packages/app && npm run test -- --run', true],
  ['CI=1 bun test src', true],
  ['node --test', true],
  ['npm ci && npm test', false],
  ['npm --prefix packages/app install', false],
  ['yarn', false],
  ['npx vitest run', false],
  ['make check', false],
  ['node $(npm install)', false],
])('%s may run with the links: %s', async (command, expected) => {
  files(checkout, GOOD);
  const linked: boolean[] = [];
  const outcome = await withWorkspacePackages(command, checkout, async () => {
    linked.push(fs.existsSync(path.join(checkout, 'node_modules', 'lib')));
    return { ok: true };
  });
  expect(linked).toEqual([expected]);
  expect(outcome.review === undefined).toBe(expected);
});
