import { mkdtemp, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { planLanguageOperation } from '../src/languages/plan.js';

let root: string;
beforeEach(async () => {
  root = await realpath(await mkdtemp(path.join(tmpdir(), 'ws-npm-style-')));
  await writeFile(
    path.join(root, 'package.json'),
    JSON.stringify({
      name: 'x',
      version: '1.0.0',
      dependencies: { exact: '1.2.0', equals: '=1.2.0', tilde: '~1.2.0', caret: '^1.2.0' },
      devDependencies: { '@scope/exact': '1.2.0' },
    }),
  );
});
afterEach(() => rm(root, { recursive: true, force: true }));

async function args(names: string[], lockfile = 'package-lock.json') {
  await writeFile(path.join(root, lockfile), lockfile.endsWith('json') ? '{}' : '');
  const result = await planLanguageOperation({
    projectRoot: root,
    workspace: '.',
    operation: 'package-add',
    operationOptions: { packages: names },
  });
  if (result.status !== 'planned') throw new Error(JSON.stringify(result));
  return result.plan.args.filter((arg) => arg.startsWith('--save'));
}

// npm writes `^` before a version it is given, however the project declares the package.
it('keeps the way package.json declares the version', async () => {
  expect(await args(['exact@1.2.6'])).toEqual(['--save-exact']);
  expect(await args(['equals@1.2.6'])).toEqual(['--save-exact']);
  expect(await args(['@scope/exact@1.2.6'])).toEqual(['--save-exact']);
  expect(await args(['tilde@1.2.6'])).toEqual(['--save-prefix=~']);
});

it('leaves npm to its own default elsewhere', async () => {
  for (const names of [
    ['caret@1.2.6'],
    ['new@1.2.6'],
    ['exact'],
    ['exact@latest'],
    ['exact@^1.2.6'],
    // One flag covers the whole command.
    ['exact@1.2.6', 'tilde@1.2.6'],
  ])
    expect(await args(names), names.join()).toEqual([]);
  await writeFile(path.join(root, 'package.json'), 'not json');
  expect(await args(['exact@1.2.6'])).toEqual([]);
});

async function command(
  names: string[],
  lockfile: string,
  packageScope?: 'development' | 'runtime',
) {
  await writeFile(path.join(root, lockfile), '');
  const result = await planLanguageOperation({
    projectRoot: root,
    workspace: '.',
    operation: 'package-add',
    operationOptions: { packages: names, ...(packageScope ? { packageScope } : {}) },
  });
  if (result.status !== 'planned') throw new Error(JSON.stringify(result));
  return result.plan.args.filter((arg) => arg !== '--ignore-scripts').join(' ');
}

// Their `add` writes the bare version; their `update` keeps the prefix and the section.
it.each(['pnpm-lock.yaml', 'bun.lock'])(
  'upgrades a declared package in place: %s',
  async (lock) => {
    expect(await command(['caret@1.2.6'], lock)).toBe('update caret@1.2.6');
    expect(await command(['tilde@1.2.6', 'exact@2.0.0'], lock)).toBe(
      'update tilde@1.2.6 exact@2.0.0',
    );
    expect(await command(['@scope/exact@1.2.6'], lock, 'development')).toBe(
      'update @scope/exact@1.2.6',
    );
  },
);

it.each(['pnpm-lock.yaml', 'bun.lock'])('adds what is not an upgrade: %s', async (lock) => {
  for (const names of [['new@1.2.6'], ['caret'], ['caret@latest'], ['caret@1.2.6', 'new@1.0.0']])
    expect(await command(names, lock), names.join()).toBe(`add ${names.join(' ')}`);
  // Asked into another section than the one it is in.
  expect(await command(['caret@1.2.6'], lock, 'development')).toMatch(/^add /);
  await writeFile(
    path.join(root, 'package.json'),
    '{"name":"x","dependencies":{"local":"workspace:*","listed":"catalog:"}}',
  );
  for (const name of ['local', 'listed'])
    expect(await command([`${name}@1.2.6`], lock)).toBe(`add ${name}@1.2.6`);
});

it('keeps a tilde with Yarn, which can keep nothing else', async () => {
  expect(await command(['tilde@1.2.6'], 'yarn.lock')).toBe('add --tilde tilde@1.2.6');
  expect(await command(['caret@1.2.6'], 'yarn.lock')).toBe('add caret@1.2.6');
  expect(await command(['exact@1.2.6'], 'yarn.lock')).toBe('add exact@1.2.6');
});
