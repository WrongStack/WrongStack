/** Manifest spellings that name the same dependency, and what a registry flag means. */
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

const http = vi.hoisted(() => ({ request: vi.fn() }));
vi.mock('../src/registry/http-fetch.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../src/registry/http-fetch.js')>()),
  requestWithRetry: http.request,
}));

import { cppAdapter } from '../src/adapters/cpp.js';
import type { EcosystemAdapter } from '../src/adapters/interface.js';
import { pythonAdapter } from '../src/adapters/python.js';
import { rustAdapter } from '../src/adapters/rust.js';
import { clearRegistryCache, lookupRegistry } from '../src/registry/client.js';

let projectRoot: string;
beforeEach(() => {
  projectRoot = mkdtempSync(join(tmpdir(), 'techstack-forms-'));
  clearRegistryCache();
});
afterEach(() => {
  rmSync(projectRoot, { recursive: true, force: true });
  http.request.mockReset();
});

async function inventory(
  adapter: EcosystemAdapter,
  files: Record<string, string>,
  includeTransitive = false,
) {
  for (const [name, text] of Object.entries(files)) writeFileSync(join(projectRoot, name), text);
  return adapter.inventory(
    { id: 'w', relativeRoot: '.', manifests: [Object.keys(files)[0]], lockfiles: [] } as never,
    { projectRoot, includeTransitive } as never,
  );
}

const crate = (name: string, version: string) =>
  `[[package]]\nname = "${name}"\nversion = "${version}"\nsource = "registry+x"\n\n`;
const lock = crate('rand', '0.7.3') + crate('rand', '0.8.5');

it('lists both versions of a crate declared under two names (F3775)', async () => {
  const files = {
    'Cargo.toml':
      '[dependencies]\nrand = "0.8"\nrand_old = { package = "rand", version = "0.7" }\n',
    'Cargo.lock': lock,
  };
  for (const includeTransitive of [false, true]) {
    const rows = await inventory(rustAdapter, files, includeTransitive);
    expect(rows.map((row) => [row.id, row.purl, row.direct])).toEqual([
      ['dep-w-rand', 'pkg:cargo/rand@0.8.5', true],
      ['dep-w-rand@0.7.3', 'pkg:cargo/rand@0.7.3', true],
    ]);
  }
});

it('still lists a crate once when both sections select the same version (F3775)', async () => {
  const manifest = '[dependencies]\nrand = "0.8"\n[dev-dependencies]\nrand = "0.8.5"\n';
  expect(await inventory(rustAdapter, { 'Cargo.toml': manifest, 'Cargo.lock': lock })).toHaveLength(
    1,
  );
  rmSync(join(projectRoot, 'Cargo.lock'));
  expect(await inventory(rustAdapter, { 'Cargo.toml': manifest })).toHaveLength(1);
});

it('reads a Poetry dependency written as its own table (F3776)', async () => {
  const rows = await inventory(pythonAdapter, {
    'pyproject.toml': [
      '[tool.poetry.dependencies]',
      'python = "^3.12"',
      'flask = "^3"',
      '[tool.poetry.dependencies.django]',
      'version = "^4.2"',
      'extras = ["bcrypt"]',
      '[tool.poetry.dependencies."local.lib"]',
      'path = "../lib"',
      '[tool.poetry.group.dev.dependencies.pytest]',
      'version = "^8"',
      '[tool.poetry.group.docs]',
      'optional = true',
    ].join('\n'),
  });
  expect(rows.map((row) => [row.name, row.requested, row.scope, row.sourceType])).toEqual([
    ['flask', '^3', 'runtime', 'registry'],
    ['django', '^4.2', 'runtime', 'registry'],
    ['local-lib', 'file:../lib', 'runtime', 'path'],
    ['pytest', '^8', 'development', 'registry'],
  ]);
});

it('reads the tool and test sections of conanfile.txt (F3777)', async () => {
  const rows = await inventory(cppAdapter, {
    'conanfile.txt':
      '[requires]\nzlib/1.3\n[tool_requires]\ncmake/3.28\n[test_requires]\ngtest/1.14\n[build_requires]\nninja/1.11\n[generators]\nCMakeDeps\n',
  });
  expect(rows.map((row) => [row.name, row.scope])).toEqual([
    ['zlib', 'runtime'],
    ['cmake', 'build'],
    ['gtest', 'development'],
    ['ninja', 'build'],
  ]);
});

it.each([
  [undefined, undefined],
  [false, undefined],
  [true, true],
  ['vendor/successor', true],
])(
  'reports an abandoned Composer package as deprecated, not yanked: %s (F3778)',
  async (abandoned, deprecated) => {
    const version = { version: '1.0.0', license: ['MIT'], abandoned };
    http.request.mockResolvedValue({
      statusCode: 200,
      headers: {},
      body: JSON.stringify({ packages: { 'a/b': [version] } }),
    });
    const entry = await lookupRegistry('php', 'a/b');
    expect(entry?.latestStable).toBe('1.0.0');
    expect([entry?.deprecated, entry?.yanked]).toEqual([deprecated, undefined]);
  },
);
