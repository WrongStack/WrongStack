import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { npmAdapter } from '../src/adapters/npm.js';
import { discoverWorkspaces } from '../src/discovery/workspace.js';
import { verifyParentUpgrades } from '../src/service/native-resolution.js';
import { members } from '../src/service/native-workspaces.js';

const nodePath =
  process.env.TECHSTACK_TEST_NODE ??
  (process.platform === 'win32'
    ? join(process.env.ProgramFiles ?? 'C:/Program Files', 'nodejs', 'node.exe')
    : execFileSync('node', ['-p', 'process.execPath'], { encoding: 'utf8', timeout: 5000 }).trim());
const npmRoot =
  process.env.TECHSTACK_TEST_NPM_ROOT ??
  resolve(
    dirname(nodePath),
    process.platform === 'win32' ? 'node_modules/npm' : '../lib/node_modules/npm',
  );
const canSolve =
  existsSync(join(npmRoot, 'node_modules/@npmcli/arborist')) &&
  Number(
    execFileSync(nodePath, ['-p', 'process.versions.bun ? 0 : process.versions.node'], {
      encoding: 'utf8',
      timeout: 5000,
    }).split('.')[0],
  ) >= 26;

let base: string;
beforeEach(async () => {
  const temp = resolve(import.meta.dirname, '../../../.temp_files');
  await mkdir(temp, { recursive: true });
  base = await mkdtemp(join(temp, 'resolution layouts-'));
});
afterEach(async () => rm(base, { recursive: true, force: true }));

const doc = (name: string, version: string, extra: object = {}) =>
  [
    name,
    {
      name,
      'dist-tags': { latest: version },
      versions: {
        [version]: {
          name,
          version,
          ...extra,
          dist: { tarball: `https://registry.npmjs.org/${name}/-/${name}-${version}.tgz` },
        },
      },
    },
  ] as const;

/** Read the project the way an analysis does, then solve the upgrade of `outer` for `leaf`. */
async function solve(workspaces: unknown, leaf: object = {}) {
  const root = join(base, 'project');
  const app = { name: 'app', version: '1.0.0', dependencies: { outer: '^1.0.0' } };
  const main = workspaces
    ? { name: 'root', private: true, workspaces }
    : { name: 'root', dependencies: app.dependencies };
  await mkdir(join(root, 'packages/app'), { recursive: true });
  if (workspaces) await writeFile(join(root, 'packages/app/package.json'), JSON.stringify(app));
  await writeFile(join(root, 'package.json'), JSON.stringify(main));
  await writeFile(
    join(root, 'package-lock.json'),
    JSON.stringify({
      name: 'root',
      lockfileVersion: 3,
      packages: {
        '': main,
        'node_modules/outer': { version: '1.0.0', dependencies: { leaf: '1.0.0' } },
        'node_modules/leaf': { version: '1.0.0' },
        ...(workspaces
          ? {
              'packages/app': app,
              'node_modules/app': { link: true, resolved: 'packages/app' },
            }
          : {}),
      },
    }),
  );
  const found = await discoverWorkspaces(root);
  const rows = (
    await Promise.all(
      found.map((w) => npmAdapter.inventory(w, { projectRoot: root, includeTransitive: true })),
    )
  ).flat();
  const parent = rows.find((row) => row.name === 'outer' && row.direct);
  if (!parent) throw new Error('fixture: outer is not a direct dependency');
  const result = await verifyParentUpgrades(
    {
      id: 's',
      targetRoot: root,
      projectId: 'p',
      depth: 'enrich',
      createdAt: '2026-01-01',
      coverage: 'full',
      adapterVersion: '1',
      fingerprint: 'f',
      workspaces: found,
      findings: [],
      dependencies: rows
        .filter((row) => row.workspaceId === parent.workspaceId)
        .map((row) =>
          row.name === 'leaf'
            ? {
                ...row,
                advisory: 'affected' as const,
                parentCorrections: [
                  { parentId: parent.id, parentVersion: '1.1.0', childVersion: '1.0.2' },
                ],
              }
            : row,
        ),
    },
    {
      nodePath,
      npmRoot,
      scratchRoot: base,
      timeoutMs: 15000,
      packuments: new Map<string, unknown>([
        doc('outer', '1.1.0', { dependencies: { leaf: '1.0.2' } }),
        doc('leaf', '1.0.2', leaf),
      ]),
    },
  );
  return result.dependencies.find((row) => row.name === 'leaf')?.parentCorrections?.[0]?.resolution
    ?.state;
}

const ghost = { peerDependencies: { ghost: '^1.0.0' } };
const optional = { peerDependenciesMeta: { ghost: { optional: true } } };

it('lists the members of an object declaration and refuses one without a list', async () => {
  await mkdir(join(base, 'packages/app'), { recursive: true });
  await writeFile(join(base, 'packages/app/package.json'), '{}');
  const list = (workspaces: unknown) => members(base, JSON.stringify({ workspaces }));
  expect({ ...(await list({ packages: ['packages/*'] })) }).toEqual({ 'packages/app': '{}' });
  await expect(list({ packages: 'packages/*' })).rejects.toThrow();
  await expect(list({ nohoist: [] })).rejects.toThrow();
});

it.skipIf(!canSolve).each([
  ['a list', ['packages/*']],
  ['an object with a list', { packages: ['packages/*'] }],
])(
  'verifies a discovered npm workspace declared as %s',
  { timeout: 30000 },
  async (_, declared) => {
    expect(await solve(declared)).toBe('verified');
  },
);

it.skipIf(!canSolve)('accepts an optional peer nobody installed', { timeout: 30000 }, async () => {
  expect(await solve(undefined, { ...ghost, ...optional })).toBe('verified');
});

it.skipIf(!canSolve)(
  'still refuses a missing required peer and a missing optional dependency',
  { timeout: 45000 },
  async () => {
    expect(await solve(undefined, ghost)).toBe('unverified');
    expect(await solve(undefined, { optionalDependencies: { ghost: '^1.0.0' } })).toBe(
      'unverified',
    );
  },
);
