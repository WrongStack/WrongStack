import { execFileSync } from 'node:child_process';
import { chmod, mkdir, mkdtemp, readdir, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { delimiter, dirname, join } from 'node:path';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

const requestWithRetry = vi.hoisted(() => vi.fn());
vi.mock('../src/registry/http-fetch.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../src/registry/http-fetch.js')>()),
  requestWithRetry,
}));

const fakeNode = vi.hoisted(() => ({ tools: undefined as unknown }));
vi.mock('../src/service/find-npm.js', async (importOriginal) => {
  const real = await importOriginal<typeof import('../src/service/find-npm.js')>();
  return {
    findNpm: (...args: Parameters<typeof real.findNpm>) =>
      fakeNode.tools ? Promise.resolve(fakeNode.tools) : real.findNpm(...args),
  };
});

import { findNpm } from '../src/service/find-npm.js';
import { verifyWithHostNpm } from '../src/service/native-host.js';
import type { DependencyObservation, Snapshot } from '../src/types.js';

const nodeName = process.platform === 'win32' ? 'node.exe' : 'node';
let base: string;
let root: string;
beforeEach(async () => {
  base = await realpath(await mkdtemp(join(tmpdir(), 'techstack-host-')));
  root = join(base, 'project');
  await mkdir(root);
  requestWithRetry.mockReset();
  fakeNode.tools = undefined;
});
afterEach(() => rm(base, { recursive: true, force: true }));

/** A Node that cannot solve anything, for what happens around the solve. */
async function useFakeNode() {
  await installNode(join(base, 'node'), true);
  const nodePath = join(base, 'node', nodeName);
  fakeNode.tools = { nodePath, npmRoot: join(base, 'node/node_modules/npm') };
}
async function installNode(dir: string, withNpm: boolean) {
  await mkdir(dir, { recursive: true });
  await writeFile(join(dir, nodeName), '');
  const arborist = join(dir, 'node_modules/npm/node_modules/@npmcli/arborist');
  if (withNpm) {
    await mkdir(arborist, { recursive: true });
    await writeFile(join(arborist, 'package.json'), '{}');
  }
}

it('takes the first recent Node with npm on the PATH that is not part of the project', async () => {
  await installNode(join(root, 'bin'), true);
  await installNode(join(base, 'shim'), false);
  await installNode(join(base, 'old'), true);
  await installNode(join(base, 'node'), true);
  const path = [
    'bin',
    join(root, 'bin'),
    join(base, 'shim'),
    join(base, 'old'),
    join(base, 'node'),
  ];
  const major = async (file: string) => (file.startsWith(join(base, 'old')) ? 24 : 26);
  expect(await findNpm(root, path.join(delimiter), major)).toEqual({
    nodePath: join(base, 'node', nodeName),
    npmRoot: join(base, 'node', 'node_modules', 'npm'),
  });
  expect(await findNpm(root, join(root, 'bin'), major)).toBeUndefined();
  // The placeholder file is no Node at all.
  expect(await findNpm(root, join(base, 'node'))).toBeUndefined();
});

// A script stands in for Node here, so the version check also runs where Node 26 is missing.
it.runIf(process.platform !== 'win32')('asks the found Node for its version', async () => {
  const dir = join(base, 'node');
  await installNode(dir, true);
  for (const [version, found] of [
    ['24.11.0', false],
    ['26.1.0', true],
  ] as const) {
    await writeFile(join(dir, nodeName), `#!/bin/sh\necho ${version}\n`);
    await chmod(join(dir, nodeName), 0o755);
    expect(Boolean(await findNpm(root, dir))).toBe(found);
  }
});

const versions = (name: string, entries: Record<string, Record<string, string>>) => ({
  name,
  'dist-tags': { latest: Object.keys(entries).at(-1) },
  versions: Object.fromEntries(
    Object.entries(entries).map(([version, dependencies]) => [
      version,
      {
        name,
        version,
        dependencies,
        dist: { tarball: `https://registry.npmjs.org/${name}/-/${name}-${version}.tgz` },
      },
    ]),
  ),
});
async function project(): Promise<Snapshot> {
  const dependencies = { outer: '^1.0.0' };
  await writeFile(join(root, 'package.json'), JSON.stringify({ name: 'fixture', dependencies }));
  await writeFile(
    join(root, 'package-lock.json'),
    JSON.stringify({
      lockfileVersion: 3,
      packages: {
        '': { name: 'fixture', dependencies },
        'node_modules/outer': { version: '1.0.0', dependencies: { leaf: '1.0.0' } },
        'node_modules/leaf': { version: '1.0.0' },
      },
    }),
  );
  const outer: DependencyObservation = {
    id: 'a',
    workspaceId: 'w',
    direct: true,
    name: 'outer',
    locked: '1.0.0',
    requested: '^1.0.0',
    status: 'current',
    ecosystem: 'npm',
    sourceType: 'registry',
    scope: 'runtime',
    evidence: [],
  };
  return {
    id: 's',
    targetRoot: root,
    projectId: 'p',
    createdAt: '2026-01-01',
    coverage: 'full',
    adapterVersion: '1',
    fingerprint: 'f',
    findings: [],
    workspaces: [
      {
        id: 'w',
        relativeRoot: '.',
        ecosystem: 'npm',
        confidence: 1,
        manifests: [],
        lockfiles: [],
        coverage: 'full',
      },
    ],
    dependencies: [
      outer,
      {
        ...outer,
        id: 'b',
        name: 'leaf',
        direct: false,
        advisory: 'affected',
        parentIds: ['a'],
        parentCorrections: [{ parentId: 'a', parentVersion: '1.1.0', childVersion: '1.0.2' }],
      },
    ],
  };
}
const registry: Record<string, unknown> = {
  outer: versions('outer', {
    '1.0.0': { leaf: '1.0.0' },
    '1.1.0': { leaf: '1.0.2', extra: '^2.0.0' },
  }),
  leaf: versions('leaf', { '1.0.0': {}, '1.0.2': {} }),
  extra: versions('extra', { '2.0.0': {}, '2.3.0': { deep: '~1.0.0' }, '3.0.0': {} }),
  deep: versions('deep', { '1.0.4': {} }),
};
const serve = () =>
  requestWithRetry.mockImplementation(async ({ path }: { path: string }) => {
    const body = registry[decodeURIComponent(path.slice(1))];
    return { statusCode: body ? 200 : 404, headers: {}, body: JSON.stringify(body ?? {}) };
  });
const asked = () => requestWithRetry.mock.calls.map(([call]) => call.path).sort();
const scratch = async () =>
  (await readdir(tmpdir())).filter((name) => name.startsWith('wrongstack-npm-check-'));

const realNode = (() => {
  try {
    const run = (script: string) =>
      execFileSync('node', ['-p', script], { encoding: 'utf8', timeout: 5000 }).trim();
    // `bun --bun` puts itself on the PATH as `node`; the finder has to skip it as well.
    return run('process.versions.bun ? "" : process.execPath');
  } catch {
    return '';
  }
})();
const nodeDir =
  realNode && process.platform !== 'win32'
    ? dirname(realNode)
    : join(process.env['ProgramFiles'] ?? '', 'nodejs');
const major = (() => {
  try {
    return Number(
      execFileSync(join(nodeDir, nodeName), ['-p', 'process.versions.node'], {
        encoding: 'utf8',
        timeout: 5000,
      }).split('.')[0],
    );
  } catch {
    return 0;
  }
})();

it.runIf(major >= 26)(
  'has the npm of this machine confirm a proposal, with every package it needs',
  async () => {
    serve();
    const before = await scratch();
    const result = await verifyWithHostNpm(await project(), { path: nodeDir, node: '20' });
    expect(asked()).toEqual(['/deep', '/extra', '/leaf', '/outer']);
    expect(result.dependencies[1]?.parentCorrections?.[0]?.resolution).toMatchObject({
      state: 'verified',
      copies: ['1.0.2'],
    });
    expect(await scratch()).toEqual(before);
  },
  30_000,
);

it('leaves the proposal as it is without npm, a complete registry answer or a package lock', async () => {
  serve();
  const snapshot = await project();
  expect(await verifyWithHostNpm(snapshot, { path: '' })).toBe(snapshot);
  expect(requestWithRetry).not.toHaveBeenCalled();
  await useFakeNode();
  requestWithRetry.mockResolvedValue({ statusCode: 404, headers: {}, body: '' });
  expect(await verifyWithHostNpm(snapshot)).toBe(snapshot);
  requestWithRetry.mockRejectedValue(new Error('offline'));
  expect(await verifyWithHostNpm(snapshot)).toBe(snapshot);
  await rm(join(root, 'package-lock.json'));
  requestWithRetry.mockClear();
  expect(await verifyWithHostNpm(snapshot)).toBe(snapshot);
  expect(requestWithRetry).not.toHaveBeenCalled();
});

it('stops when the scan is cancelled', async () => {
  await useFakeNode();
  const controller = new AbortController();
  requestWithRetry.mockImplementation(async () => {
    controller.abort(new Error('cancelled'));
    throw controller.signal.reason;
  });
  await expect(verifyWithHostNpm(await project(), {}, controller.signal)).rejects.toThrow(
    'cancelled',
  );
});

it('refuses a dependency closure without an end', async () => {
  await useFakeNode();
  let made = 0;
  requestWithRetry.mockImplementation(async ({ path }: { path: string }) => {
    const name = path.slice(1);
    const next: Record<string, string> = { alias: 'npm:other@1' };
    for (let i = 0; i < 3; i++) next[`p${++made}`] = '1.0.0';
    const body = versions(name, { '1.0.0': next, '1.1.0': next });
    return { statusCode: 200, headers: {}, body: JSON.stringify(body) };
  });
  const snapshot = await project();
  expect(await verifyWithHostNpm(snapshot)).toBe(snapshot);
  expect(requestWithRetry.mock.calls.length).toBeLessThanOrEqual(200);
});

it('says unverified when the solve fails, and removes its folder', async () => {
  serve();
  await useFakeNode();
  const before = await scratch();
  const result = await verifyWithHostNpm(await project());
  expect(result.dependencies[1]?.parentCorrections?.[0]?.resolution).toEqual({
    state: 'unverified',
  });
  expect(await scratch()).toEqual(before);
});
