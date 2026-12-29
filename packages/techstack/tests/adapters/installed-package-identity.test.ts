import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { npmAdapter } from '../../src/adapters/npm.js';

const roots: string[] = [];
afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

async function inventory(
  files: Record<string, unknown>,
  options: { relativeRoot?: string; includeTransitive?: boolean } = {},
) {
  const root = mkdtempSync(join(tmpdir(), 'techstack-installed-'));
  roots.push(root);
  for (const [name, content] of Object.entries(files)) {
    mkdirSync(dirname(join(root, name)), { recursive: true });
    writeFileSync(
      join(root, name),
      typeof content === 'string' ? content : JSON.stringify(content),
      'utf8',
    );
  }
  const relativeRoot = options.relativeRoot ?? '.';
  return npmAdapter.inventory(
    {
      id: 'w',
      relativeRoot,
      ecosystem: 'npm',
      manifests: [join(root, relativeRoot, 'package.json')],
      lockfiles: [],
      confidence: 1,
      coverage: 'full',
    },
    { projectRoot: root, includeTransitive: options.includeTransitive },
  );
}

const app = { name: '@acme/app', dependencies: { vite: '^8', left: '^1' } };

describe('the package a manifest key really installs', () => {
  it("reads a bun workspace's own copy before the hoisted one", async () => {
    const deps = await inventory(
      {
        'packages/app/package.json': app,
        'bun.lock': {
          packages: {
            left: ['left@1.0.0', '', {}, ''],
            vite: ['vite@7.0.0', '', {}, ''],
            '@acme/app/vite': ['vite@8.0.0', '', {}, ''],
            '@acme/other/left': ['left@9.0.0', '', {}, ''],
          },
        },
      },
      { relativeRoot: 'packages/app' },
    );
    expect(deps.map((dep) => dep.purl)).toEqual(['pkg:npm/vite@8.0.0', 'pkg:npm/left@1.0.0']);
  });

  // Shapes written by bun 1.4, npm 11 and pnpm 12 for
  // `overrides: { vite: 'npm:rolldown-vite@7.1.14' }`.
  it.each([
    [
      'bun.lock',
      {
        packages: {
          left: ['left@1.0.0', '', {}, ''],
          vite: ['rolldown-vite@7.1.14', '', {}, ''],
        },
      },
    ],
    [
      'package-lock.json',
      {
        lockfileVersion: 3,
        packages: {
          'node_modules/left': { version: '1.0.0' },
          'node_modules/left/node_modules/vite': { version: '5.0.0' },
          'node_modules/vite': { name: 'rolldown-vite', version: '7.1.14' },
        },
      },
    ],
    [
      'pnpm-lock.yaml',
      "lockfileVersion: '9.0'\n\nimporters:\n\n  .:\n    dependencies:\n      left:\n        specifier: ^1\n        version: 1.0.0\n      vite:\n        specifier: npm:rolldown-vite@7.1.14\n        version: rolldown-vite@7.1.14(left@1.0.0)\n",
    ],
  ])('names the package an override installs (%s)', async (lockfile, lock) => {
    const deps = await inventory({ 'package.json': app, [lockfile]: lock });
    expect(deps.find((dep) => dep.id === 'dep-w-vite')).toMatchObject({
      name: 'rolldown-vite',
      manifestKey: 'vite',
      requested: '^8',
      locked: '7.1.14',
      purl: 'pkg:npm/rolldown-vite@7.1.14',
    });
    const left = deps.find((dep) => dep.id === 'dep-w-left');
    expect(left?.purl).toBe('pkg:npm/left@1.0.0');
    expect(left?.manifestKey).toBeUndefined();
  });

  it('does not rename a package because another copy of the key is overridden', async () => {
    const deps = await inventory({
      'package.json': app,
      'package-lock.json': {
        lockfileVersion: 3,
        packages: {
          'node_modules/left': { version: '1.0.0' },
          'node_modules/left/node_modules/vite': { name: 'rolldown-vite', version: '7.1.14' },
          'node_modules/vite': { version: '8.0.0' },
        },
      },
    });
    expect(deps.map((dep) => dep.purl)).toEqual(['pkg:npm/vite@8.0.0', 'pkg:npm/left@1.0.0']);
  });

  it('links package-lock optional dependencies to their parent', async () => {
    const deps = await inventory(
      {
        'package.json': { dependencies: { esbuild: '0.25.0' } },
        'package-lock.json': {
          lockfileVersion: 3,
          packages: {
            'node_modules/esbuild': {
              version: '0.25.0',
              optionalDependencies: { '@esbuild/linux-x64': '0.25.0' },
            },
            'node_modules/@esbuild/linux-x64': { version: '0.25.0', optional: true },
          },
        },
      },
      { includeTransitive: true },
    );
    expect(deps.find((dep) => dep.name === '@esbuild/linux-x64')?.parentIds).toEqual([
      'dep-w-esbuild',
    ]);
  });

  it('links a pnpm alias to the package it names', async () => {
    const deps = await inventory(
      {
        'package.json': { dependencies: { cliui: '^8' } },
        'pnpm-lock.yaml':
          "importers:\n\n  .:\n    dependencies:\n      cliui:\n        specifier: ^8\n        version: 8.0.2\n\nsnapshots:\n\n  cliui@8.0.2:\n    dependencies:\n      '@isaacs/x-cjs': '@isaacs/x@2.0.0'\n      string-width-cjs: string-width@4.2.3\n      peered: 1.0.0(string-width@4.2.3)\n\n  peered@1.0.0(string-width@4.2.3): {}\n\n  '@isaacs/x@2.0.0': {}\n\n  string-width@4.2.3: {}\n",
      },
      { includeTransitive: true },
    );
    for (const name of ['string-width', '@isaacs/x', 'peered'])
      expect(deps.find((dep) => dep.name === name)?.parentIds).toEqual(['dep-w-cliui']);
  });
});
