import { afterEach, expect, it, vi } from 'vitest';
import { constructPurl } from '../src/registry/purl.js';
import { compatible } from '../src/registry/releases.js';
import { runEnrichPhase } from '../src/service/enrich-phase.js';
import type { EcosystemId, Snapshot } from '../src/types.js';

const request = vi.hoisted(() => vi.fn());
vi.mock('../src/registry/http-fetch.js', async (original) => ({
  ...(await original<typeof import('../src/registry/http-fetch.js')>()),
  requestWithRetry: request,
}));
afterEach(() => request.mockReset());
const fixtures: [EcosystemId, string, string, string, string, unknown][] = [
  [
    'ruby',
    'RubyGems',
    'leaf',
    '~> 1.0',
    'ruby',
    [
      { number: '1.0.2', ruby_version: '>= 3.0', platform: 'ruby' },
      { number: '1.0.1', platform: 'java' },
    ],
  ],
  [
    'dart',
    'Pub',
    'leaf',
    '^1.0.0',
    'dart',
    {
      versions: [
        { version: '1.0.2', pubspec: { environment: { sdk: '>=3.0.0 <4.0.0' } } },
        { version: '1.0.1', retracted: true, pubspec: { environment: { sdk: '>=2' } } },
      ],
    },
  ],
  [
    'rust',
    'crates.io',
    'leaf',
    '1.0.0',
    'rust',
    { crate: { max_stable_version: '1.0.2' }, versions: [{ num: '1.0.2', rust_version: '3.0' }] },
  ],
  [
    'npm',
    'npm',
    'leaf',
    '^1.0.0',
    'node',
    {
      versions: {
        '1.0.2': { engines: { node: '>=3' } },
        '1.0.1': { peerDependencies: { foo: '*' } },
      },
    },
  ],
  [
    'php',
    'Packagist',
    'org/leaf',
    '^1.0.0',
    'php',
    { packages: { 'org/leaf': [{ version: '1.0.2', require: { php: '>=3' } }] } },
  ],
  ['go', 'Go', 'example.org/leaf', 'v1.0.0', 'go', { Version: 'v1.0.2' }],
  [
    'elixir',
    'Hex',
    'leaf',
    '~> 1.0',
    'elixir',
    {
      latest_stable_version: '1.0.2',
      releases: [{ version: '1.0.2' }, { version: '1.0.1', retirement: {} }],
    },
  ],
  [
    'maven',
    'Maven',
    'org.test:leaf',
    '[1.0.0,2.0.0)',
    'java',
    '<versions><version>1.0.2</version><version>1.0.1-RC</version></versions>',
  ],
  [
    'gradle',
    'Maven',
    'org.test:leaf',
    '[1.0.0,2.0.0)',
    'java',
    '<versions><version>1.0.2</version></versions>',
  ],
  ['dotnet', 'NuGet', 'leaf', '[1.0.0,2.0.0)', 'dotnet', { versions: ['1.0.1', '1.0.2'] }],
];
it.each(fixtures)(
  'filters %s release metadata for the target, not the host',
  async (eco, osv, name, requested, key, json) => {
    const locked = eco === 'go' ? 'v1.0.0' : '1.0.0';
    const id = `fix-${eco}`;
    const snapshot: Snapshot = {
      id: 's',
      targetRoot: 'no-project-required',
      projectId: 'p',
      depth: 'enrich',
      createdAt: '2026-01-01',
      coverage: 'full',
      adapterVersion: '1',
      fingerprint: 'f',
      workspaces: [],
      dependencies: [
        {
          id: 'd',
          workspaceId: 'w',
          direct: true,
          name,
          requested,
          locked,
          ecosystem: eco,
          purl: constructPurl(eco, name, locked),
          sourceType: 'registry',
          scope: 'runtime',
          status: 'unknown',
          evidence: [],
          frameworks: ['net8.0'],
        },
      ],
      findings: [],
    };
    request.mockImplementation(async ({ method, path }) => {
      let data: unknown = json;
      if (method === 'POST') data = { results: [{ vulns: [{ id }] }] };
      else if (path.includes('/vulns/'))
        data = {
          id,
          affected: [
            {
              package: { name, ecosystem: osv },
              ranges: [{ type: 'ECOSYSTEM', events: [{ introduced: '0' }, { fixed: '1.0.1' }] }],
            },
          ],
        };
      else if (path.endsWith('/list')) data = 'v1.0.2\nv2.0.0-beta';
      else if (path.endsWith('.mod')) data = 'go 3.0';
      else if (path.endsWith('.pom')) data = '<maven.compiler.release>3</maven.compiler.release>';
      else if (path.includes('/releases/'))
        data = { version: '1.0.2', meta: { elixir: '>= 3.0.0' } };
      else if (path.includes('registration5')) data = { listed: path.includes('1.0.2') };
      else if (path.endsWith('.nuspec')) data = '<group targetFramework="net8.0" />';
      return {
        body: typeof data === 'string' ? data : JSON.stringify(data),
        headers: {},
        statusCode: 200,
      };
    });
    const result = await runEnrichPhase(snapshot, {
      forceRegistryRefresh: true,
      runtimes: { [key]: '3.1.0' },
    });
    expect(result.dependencies[0]?.correctiveVersion).toBe(eco === 'go' ? 'v1.0.2' : '1.0.2');
    const incompatible = await runEnrichPhase(
      {
        ...snapshot,
        dependencies: snapshot.dependencies.map((row) => ({ ...row, frameworks: ['net6.0'] })),
      },
      { runtimes: { [key]: '2.0.0' } },
    );
    expect(incompatible.dependencies[0]?.correctiveVersion).toBeUndefined();
  },
);
it('rejects unknown syntax and preview releases', () => {
  expect(compatible({ version: '1.0.2-rc' })).toBe(false);
  expect(compatible({ version: '1.0.2', requires: { java: 'invalid' } }, { java: '21' })).toBe(
    false,
  );
});

import { bunNodes } from '../src/adapters/js-relationships.js';
import { mavenPath, mavenReleases, releaseDetails } from '../src/registry/release-details.js';

it('resolves hoisted Bun children without inventing optional links', () => {
  const nodes = bunNodes({
    '@org/outer': [
      '@org/outer@1.2.3',
      '',
      { dependencies: { leaf: '^1' }, optionalDependencies: { absent: '1' } },
    ],
    leaf: ['leaf@1.0.0'],
  });
  expect(nodes[0]?.children).toEqual([{ name: 'leaf', version: '1.0.0' }]);
});
it('uses registry-specific paths and fails closed on missing details', async () => {
  expect(() => mavenPath('../org:pkg')).toThrow('Invalid Maven');
  expect(
    mavenReleases(
      '<version>2.0.0</version><!-- <version>3.0.0</version> --><version>1.0.0</version>',
    ).map((r) => r.version),
  ).toEqual(['1.0.0', '2.0.0']);
  request.mockResolvedValue({ statusCode: 404 });
  expect(
    await releaseDetails(
      'go',
      'example.org/Lib',
      { source: 'proxy', retrievedAt: '2026-01-01' },
      '1.0.0',
    ),
  ).toEqual([]);
  expect(request).toHaveBeenCalledWith(
    expect.objectContaining({ path: '/example.org/!lib/@v/list' }),
  );
});

import { readReleases } from '../src/registry/releases.js';

it('expands Composer metadata before filtering runtime constraints', () => {
  const versions = readReleases('php', 'org/pkg', {
    minified: 'composer/2.0',
    packages: {
      'org/pkg': [
        { version: '1.2.0', require: { php: '>=8' } },
        { version: '1.1.0' },
        { version: '1.0.0', __unset: ['require'] },
      ],
    },
  });
  expect(versions.filter((v) => compatible(v, { php: '7.4' })).map((v) => v.version)).toEqual([
    '1.0.0',
  ]);
});
