import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, expect, it, vi } from 'vitest';
import { generateUpgradePlan } from '../src/remediation.js';
import { createResearcher } from '../src/research/researcher.js';
import { triageCandidates } from '../src/research/triage.js';
import { toCycloneDX, toSpdx } from '../src/sbom.js';
import { runEnrichPhase } from '../src/service/enrich-phase.js';
import { TechStackEngine } from '../src/service/techstack-engine.js';
import { TechStackStore } from '../src/store/sqlite.js';
import { TrendStore } from '../src/trend.js';
import type { DependencyObservation, Finding, Snapshot } from '../src/types.js';

const request = vi.hoisted(() => vi.fn());
vi.mock('../src/registry/http-fetch.js', async (original) => ({
  ...(await original<typeof import('../src/registry/http-fetch.js')>()),
  requestWithRetry: request,
}));
const dep: DependencyObservation = {
  id: 'a',
  workspaceId: 'root',
  name: 'sample',
  ecosystem: 'npm',
  locked: '1.2.3',
  purl: 'pkg:npm/sample@1.2.3',
  sourceType: 'registry',
  scope: 'runtime',
  direct: true,
  status: 'unknown',
  evidence: [],
};
const finding: Finding = {
  id: 'f',
  dependencyId: 'a',
  severity: 'high',
  action: 'upgrade_patch',
  type: 'upgrade',
  confidence: 1,
  rationale: 'update',
  evidence: [],
};
const snap: Snapshot = {
  id: 's',
  targetRoot: '.',
  projectId: 'p',
  createdAt: '2026-01-02',
  fingerprint: 'f',
  adapterVersion: '1',
  coverage: 'full',
  workspaces: [],
  dependencies: [dep],
  findings: [],
};
const ok = (body: unknown) => ({ body: JSON.stringify(body), headers: {}, statusCode: 200 });
afterEach(() => {
  request.mockReset();
  vi.restoreAllMocks();
});
it('batches distinct names and preserves advisory evidence alongside deprecation', async () => {
  request.mockImplementation(async ({ method, path }) =>
    method === 'POST'
      ? ok({ results: [{ vulns: [{ id: 'sample-id' }] }, {}] })
      : path.includes('/vulns/')
        ? ok({ id: 'sample-id', summary: 'sample' })
        : ok({
            'dist-tags': { latest: '3.0.0' },
            versions: { '3.0.0': { deprecated: 'obsolete' } },
            license: 'MIT',
          }),
  );
  const result = await runEnrichPhase(
    {
      ...snap,
      dependencies: [dep, { ...dep, id: 'b', name: 'another', purl: 'pkg:npm/another@1.2.3' }],
    },
    { forceRegistryRefresh: true },
  );
  expect(result.findings.filter((f) => f.dependencyId === 'a').map((f) => f.type)).toEqual(
    expect.arrayContaining(['deprecated', 'vulnerability']),
  );
  expect(request.mock.calls.filter(([r]) => r.method === 'POST')).toHaveLength(1);
});
it('derives upgrade distance and refuses transitive installs', () => {
  const plan = (direct: boolean) =>
    generateUpgradePlan({
      ...snap,
      dependencies: [{ ...dep, direct, latestStable: '3.0.0' }],
      findings: [finding],
    }).items[0];
  expect(plan(true)?.action).toBe('upgrade_major');
  expect(plan(false)).toMatchObject({ action: 'investigate', suggestedCommand: undefined });
});
it('does not close a finding on an unknown observation', () => {
  const previous: Snapshot = {
    ...snap,
    createdAt: '2026-01-01',
    dependencies: [{ ...dep, status: 'vulnerable' }],
  };
  expect(
    new TrendStore({ listSnapshots: () => [snap, previous] }).analyze('p').vulnerabilityHalfLifeMs,
  ).toBeUndefined();
});
it('keeps completed inventory and policy when a later analysis fails', async () => {
  const targetRoot = mkdtempSync(join(tmpdir(), 'techstack-policy-'));
  const store = new TechStackStore({ projectSlug: 'test', dbPath: ':memory:' });
  try {
    mkdirSync(join(targetRoot, '.wrongstack'));
    writeFileSync(
      join(targetRoot, 'package.json'),
      JSON.stringify({ name: 'demo', dependencies: { sample: '1.2.3' } }),
    );
    writeFileSync(
      join(targetRoot, '.wrongstack', 'techstack.rulebook.json'),
      JSON.stringify({
        schemaVersion: '1',
        banned: [{ selector: { name: 'sample' }, reason: 'retired' }],
      }),
    );
    const engine = new TechStackEngine(store);
    const first = await engine.analyze('p', { targetRoot, depth: 'inventory' });
    vi.spyOn(engine, 'enrich').mockRejectedValue(new Error('interrupted'));
    await expect(engine.analyze('p', { targetRoot, depth: 'enrich' })).rejects.toThrow(
      'interrupted',
    );
    expect(store.getSnapshot('p')?.id).toBe(first.snapshot.id);
    expect(first.job.progress?.phase).toBe('completed');
    expect(first.job.fingerprint).toBe(first.snapshot.fingerprint);
    expect(first.snapshot.findings.some((f) => f.rationale.includes('retired'))).toBe(true);
  } finally {
    store.close();
    rmSync(targetRoot, { recursive: true, force: true });
  }
});
it('disambiguates same-name research and discards ambiguous legacy output', async () => {
  const candidates = triageCandidates(
    ['1.0.0', '2.0.0'].map((locked) => ({
      ...dep,
      id: locked,
      locked,
      status: 'deprecated' as const,
    })),
  );
  const researcher = createResearcher({
    search: async () => [],
    llm: async () =>
      JSON.stringify({
        findings: [
          { package: 'sample', candidateId: 'c1', rationale: 'first' },
          { package: 'sample', rationale: 'ambiguous' },
        ],
      }),
  });
  expect(
    (await researcher.research(candidates, {})).map((f) => [f.dependencyId, f.rationale]),
  ).toEqual([[candidates[0]?.dependency.id, 'first']]);
});

it('exports declared licenses, identities and observed lockfile edges', async () => {
  const targetRoot = mkdtempSync(join(tmpdir(), 'techstack-graph-'));
  const store = new TechStackStore({ projectSlug: 'test', dbPath: ':memory:' });
  try {
    writeFileSync(
      join(targetRoot, 'package.json'),
      JSON.stringify({ name: 'demo', dependencies: { sample: '1.2.3' } }),
    );
    writeFileSync(
      join(targetRoot, 'package-lock.json'),
      JSON.stringify({
        lockfileVersion: 3,
        packages: {
          'node_modules/sample': { version: '1.2.3', dependencies: { child: '1.0.0' } },
          'node_modules/child': { version: '1.0.0' },
        },
      }),
    );
    const result = await new TechStackEngine(store).inventory(
      'p',
      targetRoot,
      undefined,
      undefined,
      { includeTransitive: true },
    );
    const input = {
      ...result,
      dependencies: result.dependencies.map((d) => ({ ...d, license: 'MIT OR Apache-2.0' })),
    };
    expect(toCycloneDX(input).components[0]?.licenses).toEqual([
      { expression: 'MIT OR Apache-2.0' },
    ]);
    expect(toCycloneDX(input).dependencies).toEqual([
      { ref: 'component-0', dependsOn: ['component-1'] },
    ]);
    expect(toSpdx(input).relationships).toHaveLength(1);
    expect(toSpdx(input).packages[0]).toMatchObject({
      licenseConcluded: 'NOASSERTION',
      downloadLocation: 'NOASSERTION',
      externalRefs: [{ referenceLocator: dep.purl }],
    });
  } finally {
    store.close();
    rmSync(targetRoot, { recursive: true, force: true });
  }
});
it('refreshes only enrichment findings and escapes mixed-case Go proxy paths', async () => {
  request.mockImplementation(async ({ method }) =>
    method === 'POST' ? ok({ results: [{}] }) : ok({ Version: 'v1.2.3' }),
  );
  const result = await runEnrichPhase(
    {
      ...snap,
      findings: [finding, { ...finding, id: 'stale', origin: 'enrichment' }],
      dependencies: [
        {
          ...dep,
          ecosystem: 'go',
          name: 'example.org/MyLib',
          purl: 'pkg:golang/example.org/MyLib@v1.2.3',
        },
      ],
    },
    { forceRegistryRefresh: true },
  );
  expect(request.mock.calls.some(([r]) => r.path.includes('example.org/!my!lib'))).toBe(true);
  expect(result.findings).toContainEqual(finding);
  expect(result.findings.some((f) => f.id === 'stale')).toBe(false);
});

it('marks short advisory batches as failed, not clean', async () => {
  request.mockImplementation(async ({ method }) =>
    method === 'POST'
      ? ok({ results: [] })
      : ok({ 'dist-tags': { latest: '1.2.3' }, license: 'MIT' }),
  );
  const manifest = {
    kind: 'manifest' as const,
    source: 'package.json',
    retrievedAt: snap.createdAt,
  };
  const result = await runEnrichPhase(
    { ...snap, dependencies: [{ ...dep, evidence: [manifest, { ...manifest, kind: 'osv' }] }] },
    { forceRegistryRefresh: true },
  );
  expect(result.dependencies[0]?.evidence).toContainEqual(manifest);
  expect(result.dependencies[0]?.evidence.some((e) => e.kind === 'osv')).toBe(false);
  expect(result.dependencies[0]?.advisory).toBe('failed');
  expect(result.findings.some((f) => f.id === 'finding-advisory-lookup-failed')).toBe(true);
});
it('selects published non-yanked PyPI fixes after exact-version advisory enrichment', async () => {
  request.mockImplementation(async ({ method, path }) =>
    method === 'POST'
      ? ok({ results: [{ vulns: [{ id: 'pypi-correction' }] }] })
      : path.includes('/vulns/')
        ? ok({
            id: 'pypi-correction',
            affected: [
              {
                package: { name: 'Example_Pkg', ecosystem: 'PyPI' },
                ranges: [{ type: 'ECOSYSTEM', events: [{ introduced: '0' }, { fixed: '1.2.4' }] }],
              },
            ],
          })
        : ok({
            info: { version: '3.0.0' },
            releases: { '1.2.4': [{ yanked: true }], '1.2.5': [{ yanked: false }], '3.0.0': [{}] },
          }),
  );
  const result = await runEnrichPhase(
    {
      ...snap,
      dependencies: [
        {
          ...dep,
          name: 'example-pkg',
          ecosystem: 'python',
          requested: '>=1.2.3,<2.0.0',
          purl: 'pkg:pypi/example-pkg@1.2.3',
        },
      ],
    },
    { online: true, forceRegistryRefresh: true },
  );
  expect(result.dependencies[0]?.correctiveVersion).toBe('1.2.5');
  expect(generateUpgradePlan(result).items[0]).toMatchObject({
    action: 'upgrade_patch',
    targetVersion: '1.2.5',
  });
});
