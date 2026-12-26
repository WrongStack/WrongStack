import { afterEach, expect, it, vi } from 'vitest';
import { generateUpgradePlan } from '../src/remediation.js';
import { runEnrichPhase } from '../src/service/enrich-phase.js';
import type { DependencyObservation, Snapshot } from '../src/types.js';

const request = vi.hoisted(() => vi.fn());
vi.mock('../src/registry/http-fetch.js', async (original) => ({
  ...(await original<typeof import('../src/registry/http-fetch.js')>()),
  requestWithRetry: request,
}));
afterEach(() => request.mockReset());
const parent: DependencyObservation = {
  id: 'a',
  name: 'outer',
  workspaceId: 'w',
  direct: true,
  ecosystem: 'npm',
  requested: '^1.0.0',
  locked: '1.0.0',
  purl: 'pkg:npm/outer@1.0.0',
  scope: 'runtime',
  sourceType: 'registry',
  status: 'unknown',
  evidence: [],
};
const child: DependencyObservation = {
  ...parent,
  id: 'b',
  name: 'leaf',
  purl: 'pkg:npm/leaf@1.0.0',
  direct: false,
  scope: 'transitive',
  parentIds: ['a'],
};
const snap: Snapshot = {
  id: 's',
  targetRoot: 'no-project-required',
  projectId: 'p',
  depth: 'enrich',
  createdAt: '2026-01-01',
  coverage: 'full',
  adapterVersion: '1',
  fingerprint: 'f',
  workspaces: [],
  dependencies: [parent, child],
  findings: [],
};
const ok = (value: unknown) => ({ body: JSON.stringify(value), headers: {}, statusCode: 200 });
it('only identifies parent releases with exact published fixed children; never installs the leaf', async () => {
  request.mockImplementation(async ({ method, path }) =>
    method === 'POST'
      ? ok({ results: [{}, { vulns: [{ id: 'leaf-fix' }] }] })
      : path.includes('/vulns/')
        ? ok({
            id: 'leaf-fix',
            affected: [
              {
                package: { name: 'leaf', ecosystem: 'npm' },
                ranges: [{ type: 'SEMVER', events: [{ introduced: '0' }, { fixed: '1.0.2' }] }],
              },
            ],
          })
        : path.includes('outer')
          ? ok({
              versions: {
                '1.0.1': { dependencies: { leaf: '^1.0.0' } },
                '1.0.2': { dependencies: { leaf: '1.0.2' } },
                '1.0.3': { dependencies: { leaf: '1.0.3' } },
                '1.0.4': { dependencies: { leaf: '1.0.1' } },
              },
            })
          : ok({ versions: { '1.0.2': {} } }),
  );
  const result = await runEnrichPhase(snap, { forceRegistryRefresh: true });
  const item = generateUpgradePlan(result).items.find((x) => x.dependencyName === 'leaf');
  expect(item?.action).toBe('investigate');
  expect(item?.suggestedCommand).toBeUndefined();
  expect(item?.rationale).toContain('outer@1.0.2');
  expect(item?.rationale).not.toMatch(/outer@1\.0\.[134]/);
});

import { parentEvidence } from '../src/service/release-evidence.js';

it('does not cross workspace boundaries or preserve stale parent claims', () => {
  const verified = { parentId: 'a', parentVersion: '1.1.0', childVersion: '1.0.2' };
  const rows = parentEvidence(
    [parent, { ...child, workspaceId: 'other', parentCorrections: [verified] }],
    new Map([
      ['a', [{ version: '1.1.0', dependencies: { leaf: '1.0.2' } }]],
      ['b', [{ version: '1.0.2' }]],
    ]),
    new Map([['b', '1.0.2']]),
  );
  expect(rows[1]?.parentCorrections).toEqual([]);
});
it.each(['swift', 'cpp'] as const)(
  'keeps %s host-supplied source assessments isolated and non-executable',
  async (ecosystem) => {
    const row: DependencyObservation = {
      ...parent,
      ecosystem,
      sourceType: ecosystem === 'swift' ? 'git' : 'registry',
    };
    const sourceAssessments = new Map([
      [
        'a',
        {
          ecosystem,
          workspaceId: 'w',
          name: 'outer',
          version: '1.0.0',
          constraint: '^1.0.0',
          fixed: ['1.0.2'],
          source: 'fixture',
          retrievedAt: snap.createdAt,
        },
      ],
    ]);
    const releaseCatalogs = new Map([
      [
        'w',
        new Map([[`${ecosystem}:outer`, [{ version: '1.0.2', requires: { toolchain: '>=6' } }]]]),
      ],
    ]);
    const result = await runEnrichPhase(
      { ...snap, dependencies: [row] },
      { sourceAssessments, releaseCatalogs, runtimes: { toolchain: '6.0' } },
    );
    expect(result.dependencies[0]?.correctiveVersion).toBe('1.0.2');
    expect(generateUpgradePlan(result).items[0]).toMatchObject({
      action: 'investigate',
      suggestedCommand: undefined,
    });
    expect(request).not.toHaveBeenCalled();
  },
);
it('reports a Ruby correction without manufacturing a package-manager command', () => {
  const plan = generateUpgradePlan({
    ...snap,
    dependencies: [
      {
        ...parent,
        ecosystem: 'ruby',
        purl: 'pkg:gem/outer@1.0.0',
        advisory: 'affected',
        correctiveVersion: '1.0.2',
      },
    ],
    findings: [
      {
        id: 'f',
        dependencyId: parent.id,
        type: 'vulnerability',
        action: 'investigate',
        severity: 'high',
        rationale: 'Affected',
        evidence: [],
        confidence: 1,
      },
    ],
  });
  expect(plan.items[0]).toMatchObject({
    targetVersion: '1.0.2',
    action: 'upgrade_patch',
    suggestedCommand: undefined,
  });
});
