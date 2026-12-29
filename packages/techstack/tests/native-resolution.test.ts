import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { generateUpgradePlan } from '../src/remediation.js';
import { verifyParentUpgrades } from '../src/service/native-resolution.js';
import type { DependencyObservation, Snapshot } from '../src/types.js';

const nodePath =
  process.env.TECHSTACK_TEST_NODE ??
  (process.platform === 'win32'
    ? join(process.env.ProgramFiles ?? 'C:/Program Files', 'nodejs', 'node.exe')
    : execFileSync('node', ['-p', 'process.execPath'], { encoding: 'utf8', timeout: 5000 }).trim());
const npmOfNode =
  process.env.TECHSTACK_TEST_NPM_ROOT ??
  resolve(
    dirname(nodePath),
    process.platform === 'win32' ? 'node_modules/npm' : '../lib/node_modules/npm',
  );
// `bun --bun` puts itself on the PATH as `node`, and CI machines can have an older Node.
const canSolve =
  existsSync(join(npmOfNode, 'node_modules/@npmcli/arborist')) &&
  Number(
    execFileSync(nodePath, ['-p', 'process.versions.bun ? 0 : process.versions.node'], {
      encoding: 'utf8',
      timeout: 5000,
    }).split('.')[0],
  ) >= 26;
// The checks before a solve only need a folder that exists outside the project.
const npmRoot = canSolve ? npmOfNode : resolve(import.meta.dirname, '../src');
let base: string, root: string;
beforeEach(async () => {
  const temp = resolve(import.meta.dirname, '../../../.temp_files');
  await mkdir(temp, { recursive: true });
  base = await mkdtemp(join(temp, 'resolution test-'));
  root = join(base, 'project');
  await mkdir(root);
});
afterEach(async () => rm(base, { recursive: true, force: true }));
function doc(name: string, version: string, dependencies = {}) {
  return [
    name,
    {
      name,
      'dist-tags': { latest: version },
      versions: {
        [version]: {
          name,
          version,
          dependencies,
          dist: { tarball: `https://registry.npmjs.org/${name}/-/${name}-${version}.tgz` },
        },
      },
    },
  ] as const;
}
async function fixture(sibling = false) {
  const dependencies = { outer: '^1.0.0', ...(sibling ? { other: '1.0.0' } : {}) };
  const manifest = JSON.stringify({
    name: 'fixture',
    dependencies,
    scripts: { preinstall: 'exit 99' },
  });
  const locked = { version: '1.0.0', dependencies: { leaf: '1.0.0' } };
  const lock = JSON.stringify({
    lockfileVersion: 3,
    packages: {
      '': { name: 'fixture', dependencies },
      'node_modules/outer': locked,
      'node_modules/leaf': { version: '1.0.0' },
      ...(sibling ? { 'node_modules/other': locked } : {}),
    },
  });
  await writeFile(join(root, 'package.json'), manifest);
  await writeFile(join(root, 'package-lock.json'), lock);
  const parent: DependencyObservation = {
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
  const child: DependencyObservation = {
    ...parent,
    id: 'b',
    name: 'leaf',
    direct: false,
    advisory: 'affected',
    parentIds: ['a'],
    parentCorrections: [{ parentId: 'a', parentVersion: '1.1.0', childVersion: '1.0.2' }],
  };
  const snapshot: Snapshot = {
    id: 's',
    targetRoot: root,
    projectId: 'p',
    depth: 'enrich',
    createdAt: '2026-01-01',
    coverage: 'full',
    adapterVersion: '1',
    fingerprint: 'f',
    workspaces: [
      {
        id: 'w',
        relativeRoot: '.',
        ecosystem: 'npm',
        confidence: 1,
        coverage: 'full',
        manifests: ['package.json'],
        lockfiles: ['package-lock.json'],
      },
    ],
    dependencies: [parent, child],
    findings: [
      {
        id: 'f',
        dependencyId: 'b',
        type: 'vulnerability',
        action: 'investigate',
        confidence: 1,
        severity: 'high',
        rationale: 'Affected',
        evidence: [],
      },
    ],
  };
  const packuments = new Map<string, unknown>([
    doc('outer', '1.1.0', { leaf: '1.0.2' }),
    doc('leaf', '1.0.2', { nested: '1.0.0' }),
    doc('nested', '1.0.0'),
  ]);
  return {
    manifest,
    lock,
    snapshot,
    // These tests check the answer, not the speed: allow a cold start on a busy machine.
    options: { nodePath, npmRoot, scratchRoot: base, packuments, timeoutMs: 15000 },
  };
}
it.skipIf(!canSolve).each([false, true])(
  'resolves npm workspace links and checks unlisted siblings (%s)',
  { timeout: 30000 },
  async (sibling) => {
    const { snapshot, options, lock } = await fixture(sibling);
    const a = { name: 'app', version: '1.0.0', dependencies: { outer: '^1.0.0' } };
    const b = { name: 'second', version: '1.0.0', dependencies: sibling ? { other: '1.0.0' } : {} };
    const main = { name: 'root', private: true, workspaces: ['packages/*'] };
    const packages = JSON.parse(lock).packages;
    packages[''] = main;
    for (const pkg of [a, b]) {
      const dir = 'packages/' + pkg.name;
      await mkdir(join(root, dir), { recursive: true });
      await writeFile(join(root, dir, 'package.json'), JSON.stringify(pkg));
      packages[dir] = pkg;
      packages['node_modules/' + pkg.name] = { link: true, resolved: dir };
    }
    await writeFile(join(root, 'package.json'), JSON.stringify(main));
    await writeFile(
      join(root, 'package-lock.json'),
      JSON.stringify({ lockfileVersion: 3, packages }),
    );
    const files = async () =>
      Promise.all(
        (await readdir(root, { recursive: true }))
          .sort()
          .map(async (f) => [f, f.endsWith('.json') ? await readFile(join(root, f), 'utf8') : '']),
      );
    const before = await files();
    const result = await verifyParentUpgrades(
      {
        ...snapshot,
        workspaces: snapshot.workspaces.map((w) => ({ ...w, relativeRoot: 'packages/app' })),
      },
      options,
    );
    expect(await files()).toEqual(before);
    expect(await readdir(base)).toEqual(['project']);
    expect(proof(result)?.state).toBe(sibling ? 'other-versions' : 'verified');
  },
);
function proof(snapshot: Snapshot) {
  return snapshot.dependencies[1]?.parentCorrections?.[0]?.resolution;
}
// A native solve here has a 15s deadline; allow cleanup to finish before Vitest tears down its fixture.
it.skipIf(!canSolve).each([false, true])(
  'runs native npm offline and checks every instance (sibling: %s)',
  { timeout: 30000 },
  async (sibling) => {
    const { manifest, lock, snapshot, options } = await fixture(sibling);
    const result = await verifyParentUpgrades(snapshot, options);
    expect(proof(result)).toMatchObject({
      state: sibling ? 'other-versions' : 'verified',
      packages: sibling ? 5 : 3,
    });
    expect(proof(snapshot)).toBeUndefined();
    const plan = generateUpgradePlan(result);
    expect(plan.items[0]?.action).toBe('investigate');
    expect(plan.items[0]?.rationale).toContain(
      sibling ? 'other versions remain' : 'native npm verified',
    );
    expect(await readdir(base)).toEqual(['project']);
    expect(await readdir(root)).toEqual(['package-lock.json', 'package.json']);
    expect(await readFile(join(root, 'package.json'), 'utf8')).toBe(manifest);
    expect(await readFile(join(root, 'package-lock.json'), 'utf8')).toBe(lock);
  },
);
it('fails closed on missing nested metadata, refuses in-project scratch, and respects cancellation', {
  timeout: 30000,
}, async () => {
  const { snapshot, options } = await fixture();
  options.packuments.delete('nested');
  expect(proof(await verifyParentUpgrades(snapshot, options))?.state).toBe('unverified');
  expect(
    proof(await verifyParentUpgrades(snapshot, { ...options, scratchRoot: root }))?.state,
  ).toBe('unsupported');
  expect(proof(await verifyParentUpgrades(snapshot, { ...options, maxCandidates: 0 }))?.state).toBe(
    'budget',
  );
  await expect(verifyParentUpgrades(snapshot, options, AbortSignal.abort())).rejects.toMatchObject({
    name: 'AbortError',
  });
  expect(await readdir(base)).toEqual(['project']);
});

import { vi } from 'vitest';
import { TechStackEngine } from '../src/service/techstack-engine.js';
import { TechStackStore } from '../src/store/sqlite.js';

it.skipIf(!canSolve)(
  'persists native results through analysis and keeps approval separate',
  {
    timeout: 30000,
  },
  async () => {
    const { snapshot, options } = await fixture();
    const store = new TechStackStore({ projectSlug: 'test', dbPath: ':memory:' });
    try {
      const engine = new TechStackEngine(store);
      vi.spyOn(engine, 'enrich').mockResolvedValue(snapshot);
      const result = await engine.analyze('p', {
        targetRoot: root,
        depth: 'enrich',
        includeTransitive: true,
        nativeResolution: options,
      });
      expect(proof(result.snapshot)?.state).toBe('verified');
      expect(store.getSnapshot('p')?.dependencies).toEqual(result.snapshot.dependencies);
    } finally {
      store.close();
    }
  },
);
it('does not certify a solve for another runtime or after a timeout', {
  timeout: 30000,
}, async () => {
  const { snapshot, options } = await fixture();
  for (const extra of [{ targetNode: '1.0.0' }, { timeoutMs: 1 }]) {
    const result = await verifyParentUpgrades(snapshot, { ...options, ...extra });
    expect(proof(result)?.state).toBe('unverified');
    expect(await readdir(base)).toEqual(['project']);
  }
});
it('rejects non-file inputs without launching npm', async () => {
  const { snapshot, options } = await fixture();
  await rm(join(root, 'package-lock.json'));
  await mkdir(join(root, 'package-lock.json'));
  expect(proof(await verifyParentUpgrades(snapshot, options))?.state).toBe('unverified');
});
it('rejects project configuration and stale or malformed lockfiles', {
  timeout: 30000,
}, async () => {
  const { snapshot, options } = await fixture();
  await writeFile(join(root, 'package-lock.json'), '{}');
  expect(proof(await verifyParentUpgrades(snapshot, options))?.state).toBe('unverified');
  await writeFile(join(root, '.npmrc'), 'ignore-scripts=false');
  expect(proof(await verifyParentUpgrades(snapshot, options))?.state).toBe('unsupported');
  expect(proof(await verifyParentUpgrades(snapshot, { ...options, nodePath: 'node' }))?.state).toBe(
    'unsupported',
  );
});
// Generated offline with actual manager lockfiles; archives contain only fixture package.json files.
if (process.env.TECHSTACK_TOOLS) {
  const tools = process.env.TECHSTACK_TOOLS;
  for (const tool of ['pnpm', 'yarn', 'berry', 'bun'] as const) {
    it.each(['verified', 'other-versions', 'unverified'])(
      'isolated ' + tool + ' %s keeps project bytes intact',
      { timeout: 35000 },
      async (state) => {
        const { snapshot, options } = await fixture();
        const data: {
          archives: [string, string][];
          docs: Record<string, unknown>;
          locks: Record<string, { lock: string; proj: object; lockName: string; manager: string }>;
        } = JSON.parse(await readFile(join(import.meta.dirname, 'native-locks.json'), 'utf8'));
        const row = data.locks[tool + String(state === 'other-versions')];
        if (!row) throw Error('Missing fixture');
        await rm(join(root, 'package-lock.json'));
        const manifest = JSON.stringify(row.proj);
        await writeFile(join(root, 'package.json'), manifest);
        await writeFile(join(root, row.lockName), row.lock);
        const archives = new Map(
          data.archives.map(([name, bytes]) => [name, Buffer.from(bytes, 'base64')]),
        );
        if (state === 'unverified') archives.delete('nested@1.0.0');
        const result = await verifyParentUpgrades(
          {
            ...snapshot,
            workspaces: snapshot.workspaces.map((w) => ({
              ...w,
              packageManager: row.manager,
              lockfiles: [row.lockName],
            })),
          },
          {
            ...options,
            packuments: new Map(Object.entries(data.docs)),
            sandbox: {
              dockerPath: process.env.TECHSTACK_DOCKER ?? '',
              image: process.env.TECHSTACK_IMAGE ?? '',
              tools: { [tool]: join(tools, (tool === 'pnpm' ? 'pnpm-native' : tool) + '.tgz') },
              archives,
            },
          },
        );
        expect(await readdir(base)).toEqual(['project']);
        expect((await readdir(root)).sort()).toEqual(['package.json', row.lockName].sort());
        expect(await readFile(join(root, 'package.json'), 'utf8')).toBe(manifest);
        expect(await readFile(join(root, row.lockName), 'utf8')).toBe(row.lock);
        expect(proof(result)?.state).toBe(state);
        if (state !== 'unverified')
          expect(proof(result)).toMatchObject({
            manager: row.manager,
            packages: state === 'verified' ? 3 : 5,
          });
      },
    );
  }
}

import * as transport from '../src/service/manager-sandbox.js';

it('binds pnpm evidence to the entire workspace input and rejects stale or incomplete responses', async () => {
  const { snapshot, options } = await fixture();
  await rm(join(root, 'package-lock.json'));
  await writeFile(join(root, 'pnpm-lock.yaml'), 'lockfileVersion: 9');
  await writeFile(join(root, 'pnpm-workspace.yaml'), "packages:\n  - 'packages/*'\n");
  await mkdir(join(root, 'packages/a'), { recursive: true });
  const file = join(root, 'packages/a/package.json');
  await writeFile(file, '{}');
  const config = {
    ...options,
    sandbox: {
      dockerPath: nodePath,
      image: 'sha256:' + '1'.repeat(64),
      tools: { pnpm: nodePath },
      archives: new Map([['leaf@1.0.2', Buffer.from('fixture')]]),
    },
  };
  const call = vi.spyOn(transport, 'sandbox');
  const response = JSON.stringify({
    managerVersion: '12.0.0',
    node: '26.0.0',
    packages: 3,
    copies: ['1.0.2'],
  });
  try {
    call
      .mockResolvedValueOnce(response)
      .mockResolvedValueOnce('{}')
      .mockImplementationOnce(async () => {
        await writeFile(file, '{"name":"changed"}');
        return response;
      });
    expect(proof(await verifyParentUpgrades(snapshot, config))).toMatchObject({
      state: 'verified',
      manager: 'pnpm',
    });
    expect(call.mock.calls[0]?.[2]).toMatchObject({ projects: { 'packages/a': '{}' } });
    for (const state of ['unverified', 'unverified'])
      expect(proof(await verifyParentUpgrades(snapshot, config))?.state).toBe(state);
  } finally {
    call.mockRestore();
  }
  // Node is not Docker: a failed client must never yield a successful result.
  expect(proof(await verifyParentUpgrades(snapshot, config))?.state).toBe('unverified');
  expect(proof(await verifyParentUpgrades(snapshot, options))?.state).toBe('unsupported');
});
