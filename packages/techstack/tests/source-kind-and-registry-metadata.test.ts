import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const http = vi.hoisted(() => ({ request: vi.fn() }));
vi.mock('../src/registry/http-fetch.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../src/registry/http-fetch.js')>()),
  requestWithRetry: http.request,
}));

import { cppAdapter } from '../src/adapters/cpp.js';
import { dartAdapter } from '../src/adapters/dart.js';
import type { EcosystemAdapter } from '../src/adapters/interface.js';
import { npmAdapter } from '../src/adapters/npm.js';
import { pythonAdapter } from '../src/adapters/python.js';
import { rubyAdapter } from '../src/adapters/ruby.js';
import { createLicenseFinding } from '../src/policy/license.js';
import { clearRegistryCache, lookupRegistry, parseNpmPackument } from '../src/registry/client.js';

const roots: string[] = [];
afterEach(async () => {
  for (const root of roots.splice(0)) await rm(root, { recursive: true, force: true });
});

async function inventory(
  adapter: EcosystemAdapter,
  files: Record<string, string>,
  options: { manifest?: string; lockfile?: string; workspace?: string } = {},
) {
  const projectRoot = await mkdtemp(join(tmpdir(), 'techstack-source-'));
  roots.push(projectRoot);
  for (const [name, text] of Object.entries(files)) {
    await mkdir(dirname(join(projectRoot, name)), { recursive: true });
    await writeFile(join(projectRoot, name), text);
  }
  const rows = await adapter.inventory(
    {
      id: 'w',
      relativeRoot: options.workspace ?? '.',
      manifests: [options.manifest ?? Object.keys(files)[0]],
      lockfiles: options.lockfile ? [options.lockfile] : [],
    } as never,
    { projectRoot } as never,
  );
  return rows.map(({ name, purl, sourceType, status, scope, locked }) => ({
    name,
    purl,
    sourceType,
    status,
    scope,
    locked,
  }));
}

describe('npm registry license (F3712)', () => {
  it.each([
    ['MIT', 'MIT'],
    [{ type: 'MIT', url: 'https://example.com/license' }, 'MIT'],
    [{ url: 'https://example.com/license' }, undefined],
    [['MIT'], undefined],
    [null, undefined],
  ])('reads %j as %s', (license, expected) => {
    const entry = parseNpmPackument({ license, versions: {} }, 'x');
    expect(entry.license).toBe(expected);
    expect(() => createLicenseFinding('d', 'x', entry.license)).not.toThrow();
  });
});

describe('pnpm workspace links (F3713)', () => {
  const lock = (body: string) =>
    `lockfileVersion: '9.0'\n\nimporters:\n\n  packages/a:\n    dependencies:\n${body}`;
  const entry = (name: string, version: string) =>
    `      ${name}:\n        specifier: ^1.0.0\n        version: ${version}\n`;

  it('reports a sibling behind a plain range as the local package', async () => {
    const rows = await inventory(
      npmAdapter,
      {
        'packages/a/package.json': '{"dependencies":{"core":"^1.0.0","lodash":"^4.0.0"}}',
        'pnpm-lock.yaml': lock(entry('core', 'link:../core') + entry('lodash', '4.17.21')),
      },
      { manifest: 'package.json', workspace: 'packages/a' },
    );
    expect(rows).toMatchObject([
      { name: 'core', purl: undefined, sourceType: 'workspace', status: 'local_path' },
      { name: 'lodash', purl: 'pkg:npm/lodash@4.17.21', sourceType: 'registry' },
    ]);
  });
});

describe('Python sources', () => {
  it('does not read a Poetry git, path or url table as a PyPI package (F3714)', async () => {
    const rows = await inventory(pythonAdapter, {
      'pyproject.toml': `[tool.poetry.dependencies]
python = "^3.12"
a = { git = "https://example.com/a.git", tag = "v1" }
b = { path = "../b", develop = true }
c = { url = "https://example.com/c.whl" }
d = { version = "^1.0", extras = ["x"] }
`,
    });
    expect(rows.map((row) => [row.name, row.sourceType, row.purl])).toEqual([
      ['a', 'git', undefined],
      ['b', 'path', undefined],
      ['c', 'path', undefined],
      ['d', 'registry', 'pkg:pypi/d'],
    ]);
  });

  it('takes the source of a direct dependency from the lock (F3715)', async () => {
    const entry = (name: string, source: string) =>
      `[[package]]\nname = "${name}"\nversion = "0.1.0"\nsource = { ${source} }\n\n`;
    const rows = await inventory(pythonAdapter, {
      'pyproject.toml': '[project]\nname = "app"\ndependencies = ["lib", "forked", "requests"]\n',
      'uv.lock':
        entry('lib', 'editable = "libs/lib"') +
        entry('forked', 'git = "https://example.com/forked.git"') +
        entry('requests', 'registry = "https://pypi.org/simple"'),
    });
    expect(rows).toMatchObject([
      { name: 'lib', purl: undefined, sourceType: 'path', status: 'local_path', locked: '0.1.0' },
      { name: 'forked', purl: undefined, sourceType: 'git', status: 'git_dependency' },
      { name: 'requests', purl: 'pkg:pypi/requests@0.1.0', sourceType: 'registry' },
    ]);
  });

  it('reads the legacy Poetry dev-dependencies table (F3716)', async () => {
    const rows = await inventory(pythonAdapter, {
      'pyproject.toml': '[tool.poetry.dev-dependencies]\npytest = "^8.0"\n',
    });
    expect(rows).toMatchObject([{ name: 'pytest', scope: 'development' }]);
  });
});

describe('Gemfile syntax', () => {
  it('reads hash-rocket sources (F3717)', async () => {
    const rows = await inventory(rubyAdapter, {
      Gemfile: `gem 'a', :git => 'https://example.com/a.git'
gem 'b', '1.0', :github => 'x/b'
gem 'c', :path => '../c'
gem 'd', :require => false
`,
    });
    expect(rows.map((row) => row.sourceType)).toEqual(['git', 'git', 'path', 'registry']);
    expect(rows.map((row) => row.purl)).toEqual([undefined, undefined, undefined, 'pkg:gem/d']);
  });

  it('reads a call with parentheses (F3718)', async () => {
    const rows = await inventory(rubyAdapter, {
      Gemfile: `gem('rails', '7.1.0')\ngem( "rspec", group: :test )\n`,
    });
    expect(rows).toMatchObject([
      { name: 'rails', purl: 'pkg:gem/rails@7.1.0' },
      { name: 'rspec', scope: 'development' },
    ]);
  });

  it('finds the locked version of a gem with a dot in its name (F3719)', async () => {
    const rows = await inventory(
      rubyAdapter,
      {
        Gemfile: "gem 'dotted.gem'\n",
        'Gemfile.lock':
          'GEM\n  remote: https://rubygems.org/\n  specs:\n    dotted.gem (1.2.0)\n      rack (>= 2)\n    rack (3.0.0)\n',
      },
      { lockfile: 'Gemfile.lock' },
    );
    expect(rows).toMatchObject([{ locked: '1.2.0', purl: 'pkg:gem/dotted.gem@1.2.0' }]);
  });
});

describe('pubspec flow mappings (F3720)', () => {
  it('reads git, path and sdk sources written inline', async () => {
    const rows = await inventory(dartAdapter, {
      'pubspec.yaml': `dependencies:
  flutter: {sdk: flutter}
  a: {git: https://example.com/a.git}
  b: {git: {url: https://example.com/b.git, path: packages/b}}
  c: {path: ../c}
  d: {version: 1.2.3, hosted: https://example.com}
`,
    });
    expect(rows.map((row) => [row.name, row.sourceType, row.purl])).toEqual([
      ['a', 'git', undefined],
      ['b', 'git', undefined],
      ['c', 'path', undefined],
      ['d', 'registry', 'pkg:pub/d@1.2.3'],
    ]);
  });
});

describe('conanfile.txt comments (F3721)', () => {
  it('keeps the space before a comment or revision out of the version', async () => {
    const rows = await inventory(cppAdapter, {
      'conanfile.txt':
        '[requires]\nzlib/1.3.1 # security fix\nboost/1.80.0@conan/stable  # pinned\nfmt/10.2.1#abc\nopenssl/[>=3.0 <4] # range\n',
    });
    expect(rows.map((row) => row.purl)).toEqual([
      'pkg:conan/zlib@1.3.1',
      'pkg:conan/boost@1.80.0',
      'pkg:conan/fmt@10.2.1',
      'pkg:conan/openssl',
    ]);
  });
});

describe('expired registry cache (F3722)', () => {
  beforeEach(() => {
    clearRegistryCache();
    vi.useFakeTimers({ toFake: ['Date'] });
  });
  afterEach(() => {
    vi.useRealTimers();
    http.request.mockReset();
  });

  it('downloads an unchanged package once and revalidates it with its ETag', async () => {
    // Like a registry: 304 only for a request that carries the current ETag.
    let downloads = 0;
    const body = JSON.stringify({ 'dist-tags': { latest: '1.0.0' }, versions: { '1.0.0': {} } });
    http.request.mockImplementation(async (options: { headers: Record<string, string> }) => {
      if (options.headers['If-None-Match'] === '"v1"') {
        return { statusCode: 304, headers: {}, body: '' };
      }
      downloads++;
      return { statusCode: 200, headers: { etag: '"v1"' }, body };
    });
    const first = await lookupRegistry('npm', 'x');
    await lookupRegistry('npm', 'x');
    expect(http.request).toHaveBeenCalledTimes(1);

    vi.setSystemTime(Date.now() + 11 * 60_000);
    const second = await lookupRegistry('npm', 'x');
    expect(second?.latestStable).toBe('1.0.0');
    expect(http.request).toHaveBeenCalledTimes(2);
    expect(downloads).toBe(1);
    expect(second).toBe(first);
    // The 304 renewed the entry.
    await lookupRegistry('npm', 'x');
    expect(http.request).toHaveBeenCalledTimes(2);
  });
});
