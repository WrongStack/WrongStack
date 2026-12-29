import { afterEach, expect, it, vi } from 'vitest';
import type { EcosystemId } from '../../src/types.js';

const request = vi.hoisted(() => vi.fn());
vi.mock('../../src/registry/http-fetch.js', async (original) => ({
  ...(await original<typeof import('../../src/registry/http-fetch.js')>()),
  requestWithRetry: request,
}));

import { queryOsvBatch } from '../../src/advisory/osv.js';
import { clearRegistryCache } from '../../src/registry/client.js';
import { constructPurl } from '../../src/registry/purl.js';
import { runEnrichPhase } from '../../src/service/enrich-phase.js';

afterEach(() => {
  request.mockReset();
  clearRegistryCache();
});
const ok = (body: string) => ({ statusCode: 200, headers: {}, body });

/** Status, latest version, license and number of license findings of one package. */
async function enrich(
  ecosystem: EcosystemId,
  name: string,
  locked: string,
  body: string,
  requested = locked,
) {
  request.mockImplementation(async ({ hostname }: { hostname: string }) =>
    ok(hostname === 'api.osv.dev' ? '{"results":[{}]}' : body),
  );
  const result = await runEnrichPhase({
    id: 's',
    projectId: 'p',
    targetRoot: '/repo',
    createdAt: '2026-01-01T00:00:00.000Z',
    adapterVersion: '1',
    fingerprint: 'f',
    coverage: 'full',
    workspaces: [],
    findings: [],
    dependencies: [
      {
        id: 'd',
        workspaceId: 'w',
        ecosystem,
        name,
        locked,
        requested,
        purl: constructPurl(ecosystem, name, locked),
        direct: true,
        sourceType: 'registry',
        scope: 'runtime',
        status: 'unknown',
        evidence: [],
      },
    ],
  });
  const row = result.dependencies[0];
  return {
    status: row?.status,
    latest: row?.latestStable,
    license: row?.license,
    findings: result.findings.filter((finding) => finding.type === 'license').length,
  };
}

const maven = (...versions: string[]) =>
  `<metadata><versioning><versions>${versions.map((v) => `<version>${v}</version>`).join('')}</versions></versioning></metadata>`;

it.each([
  // guava: every newer release carries a flavor the version comparison cannot rank.
  [['10.0.1', '16.0.1', '33.0.0-jre', '33.8.0-jre', '33.8.0-android'], '33.0.0-jre', undefined],
  // hibernate-core: a newer `.Final` release.
  [['5.5.6', '6.2.0.Final', '8.0.0.Beta1'], '5.5.6', undefined],
  // A preview is not a newer release.
  [['1.0.0', '1.1.0', '2.0.0-alpha-1', '2.0.0-M3', '2.0.0.Beta1', '2.0-rc1'], '1.0.0', '1.1.0'],
  [['1.0.0', '1.1.0', '1.1.0.Final'], '1.0.0', '1.1.0'],
  // junit and commons-io: fewer parts, and a date used as a version long ago.
  [['4.13.2', '4.12', '5.0'], '4.13.2', '5.0'],
  [['20030203.000550', '2.4', '2.22.0'], '2.4.0', '2.22.0'],
])('reads the latest Maven release from %j', async (versions, locked, latest) => {
  const row = await enrich('maven', 'g:a', locked, maven(...versions));
  expect(row.latest).toBe(latest);
  if (!latest) expect(row.status).toBe('unknown');
});

const gem = (number: string, more: object = {}) => ({
  number,
  platform: 'ruby',
  ruby_version: '>= 3.0',
  prerelease: false,
  licenses: ['MIT'],
  ...more,
});

it('reads the latest gem, also with two or four parts', async () => {
  const rows = [gem('9.0.0.beta1', { prerelease: true }), gem('8.1.4.1'), gem('8.1.4')];
  expect(await enrich('ruby', 'rails', '8.1.4', JSON.stringify(rows))).toMatchObject({
    latest: '8.1.4.1',
    status: 'update_available_safe',
  });
  clearRegistryCache();
  const short = [gem('2.4', { ruby_version: null }), gem('2.3')];
  expect((await enrich('ruby', 'x', '2.3', JSON.stringify(short))).latest).toBe('2.4');
});

it.each([
  ['maven', '4.13.2', '4.13.2', '5.0', 'update_available_breaking'],
  ['maven', '2.4.0', '2.4.0', '2.22.0', 'update_available_safe'],
  ['maven', '5.0', '5.0', '5.0', 'current'],
  ['ruby', '7.0.4', '~> 7.0', '8.1.4.1', 'update_available_breaking'],
  ['ruby', '8.1.4', '~> 8.1', '8.1.4.1', 'update_available_safe'],
  ['ruby', '8.1.4.1', '~> 8.1', '8.1.4.1', 'current'],
  ['ruby', '2.4', '~> 2.0', '3.0', 'update_available_breaking'],
] as const)('rates %s %s (%s) against %s', async (ecosystem, locked, requested, latest, status) => {
  const body = ecosystem === 'maven' ? maven(latest) : JSON.stringify([gem(latest)]);
  expect(await enrich(ecosystem, 'g:a', locked, body, requested)).toMatchObject({ latest, status });
});

it('reports the license a registry publishes, and none missing where it publishes none', async () => {
  expect(await enrich('ruby', 'x', '1.0.0', JSON.stringify([gem('1.0.0')]))).toMatchObject({
    license: 'MIT',
    findings: 0,
  });
  const hex = { latest_stable_version: '1.0.0', releases: [], meta: { licenses: ['Apache-2.0'] } };
  expect(await enrich('elixir', 'x', '1.0.0', JSON.stringify(hex))).toMatchObject({
    license: 'Apache-2.0',
    findings: 0,
  });
  for (const ecosystem of ['maven', 'gradle'] as const)
    expect((await enrich(ecosystem, 'g:a', '1.0.0', maven('1.0.0'))).findings).toBe(0);
  clearRegistryCache();
  const none = JSON.stringify([gem('1.0.0', { licenses: null })]);
  expect((await enrich('ruby', 'x', '1.0.0', none)).findings).toBe(1);
});

it('reads every page of an OSV answer', async () => {
  const pages: Record<string, string[][]> = { a: [['A1'], [], ['A2']], b: [['B1']] };
  request.mockImplementation(async ({ body }: { body?: string }) => {
    if (!body) return { statusCode: 404, headers: {}, body: '' };
    const { queries } = JSON.parse(body) as {
      queries: { package: { purl: string }; page_token?: string }[];
    };
    const results = queries.map((query) => {
      const all = pages[query.package.purl.slice(8, 9)] ?? [];
      const page = Number(query.page_token ?? 0);
      const more = page + 1 < all.length ? { next_page_token: String(page + 1) } : {};
      return { vulns: (all[page] ?? []).map((id) => ({ id })), ...more };
    });
    return ok(JSON.stringify({ results }));
  });
  const { advisories } = await queryOsvBatch(['pkg:npm/a@1.0.0', 'pkg:npm/b@1.0.0']);
  expect([...advisories.values()].map((rows) => rows.map((row) => row.id))).toEqual([
    ['A1', 'A2'],
    ['B1'],
  ]);
});

it('fails instead of following OSV pages without an end', async () => {
  request.mockImplementation(async () => ok('{"results":[{"next_page_token":"same"}]}'));
  await expect(queryOsvBatch(['pkg:npm/a@1.0.0'])).rejects.toThrow('Incomplete OSV batch response');
});

it('reads the license a PyPI package names only in its classifiers', async () => {
  const license = async (classifiers: string[], more: object = {}) => {
    clearRegistryCache();
    const info = { name: 'x', version: '1.0.0', license: null, classifiers, ...more };
    return enrich('python', 'x', '1.0.0', JSON.stringify({ info }), '==1.0.0');
  };
  const osi = 'License :: OSI Approved';
  const topic = 'Topic :: Text Processing';
  // jinja2 3.1.6
  expect((await license([topic, `${osi} :: BSD License`])).license).toBe('BSD License');
  expect((await license([`${osi} :: MIT License`], { license: 'MIT' })).license).toBe('MIT');
  expect((await license([osi, `${osi} :: MIT License`, `${osi} :: BSD License`])).license).toBe(
    'MIT License; BSD License',
  );
  expect(await license([topic, osi])).toMatchObject({ license: undefined, findings: 1 });
});
