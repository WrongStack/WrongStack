import { expect, it } from 'vitest';
import { fixedThreshold, selectCorrection } from '../src/policy/correction.js';
import { generateUpgradePlan } from '../src/remediation.js';
import { TrendStore } from '../src/trend.js';
import type { DependencyObservation, Snapshot } from '../src/types.js';

const dep: DependencyObservation = {
  id: 'd',
  workspaceId: 'w',
  direct: true,
  name: 'pkg',
  sourceType: 'registry',
  scope: 'runtime',
  status: 'deprecated',
  ecosystem: 'npm',
  advisory: 'affected',
  requested: '^1.0.0',
  locked: '1.0.0',
  latestStable: '3.0.0',
  license: 'MIT',
  evidence: [],
};
const snapshot: Snapshot = {
  id: 's',
  targetRoot: '.',
  projectId: 'p',
  depth: 'enrich',
  createdAt: '2026-01-01',
  coverage: 'full',
  adapterVersion: '1',
  fingerprint: 'f',
  workspaces: [],
  dependencies: [dep],
  findings: [
    {
      id: 'v',
      dependencyId: 'd',
      action: 'investigate',
      type: 'vulnerability',
      severity: 'high',
      confidence: 1,
      evidence: [],
      rationale: 'Affected',
    },
  ],
};
it('requires package-specific closed ranges and all fixes before suggesting the smallest published compatible version', () => {
  const purl = 'pkg:npm/pkg@1.0.0';
  const range = (introduced: string, fixed: string) => [
    {
      package: { name: 'pkg', ecosystem: 'npm' },
      ranges: [{ type: 'SEMVER', events: [{ introduced }, { fixed }] }],
    },
  ];
  const fix = fixedThreshold(purl, range('0', '1.0.3'));
  expect(fix).toBe('1.0.3');
  for (const bad of [
    range('2.0.0', '2.1.0'),
    range('0', '0.9.9'),
    range('0', 'next'),
    [{ package: { name: 'pkg', ecosystem: 'npm' }, ranges: [] }],
    [{ package: { name: 'pkg', ecosystem: 'npm' }, ranges: [{}] }],
  ])
    expect(fixedThreshold(purl, bad)).toBeUndefined();
  const releases = ['1.0.1', '2.0.0', '1.2.0', '1.1.0', '1.1.0-rc'];
  const correctiveVersion = selectCorrection(dep, [fix, '1.1.0'], releases);
  expect(correctiveVersion).toBe('1.1.0');
  expect(selectCorrection(dep, [fix, undefined], releases)).toBeUndefined();
  expect(selectCorrection({ ...dep, requested: '?' }, [fix], releases)).toBeUndefined();
  expect(generateUpgradePlan(snapshot).items[0]?.action).toBe('investigate');
  expect(
    generateUpgradePlan({ ...snapshot, dependencies: [{ ...dep, correctiveVersion }] }).items[0],
  ).toMatchObject({ action: 'upgrade_minor', targetVersion: '1.1.0' });
});
it('respects ecosystem bounds and ignores mismatched identities', () => {
  for (const [ecosystem, requested] of [
    ['python', '>=1.0.0,<2.0.0'],
    ['rust', '1.0.0'],
    ['dotnet', '[1.0.0,2.0.0)'],
  ] as const)
    expect(selectCorrection({ ...dep, ecosystem, requested }, ['1.1.0'], ['1.2.0'])).toBe('1.2.0');
  expect(
    fixedThreshold('pkg:pypi/some-pkg@1.0.0', [
      {
        package: { name: 'Some_Pkg', ecosystem: 'PyPI' },
        ranges: [{ type: 'ECOSYSTEM', events: [{ introduced: '0' }, { fixed: '1.2.3' }] }],
      },
    ]),
  ).toBe('1.2.3');
  expect(
    fixedThreshold('pkg:nuget/Pkg@1.0.0', [{ package: { name: 'other', ecosystem: 'NuGet' } }]),
  ).toBeUndefined();
});
it('tracks verified changes separately from lost observations', () => {
  const points = new TrendStore({
    listSnapshots: () => [
      snapshot,
      {
        ...snapshot,
        id: 'b',
        createdAt: '2026-01-02',
        dependencies: [
          {
            ...dep,
            license: 'ISC',
            policyBlock: 'pin',
            registryOutcome: 'available',
            advisory: 'failed',
          },
          { ...dep, id: 'x', name: 'other', advisory: 'clear' },
        ],
      },
      { ...snapshot, id: 'c', createdAt: '2026-01-03', coverage: 'partial', dependencies: [] },
      {
        ...snapshot,
        id: 'd',
        createdAt: '2026-01-04',
        dependencies: [{ ...dep, advisory: 'clear' }],
      },
    ],
  }).analyze('p').points;
  expect(points[1]).toMatchObject({
    introduced: 1,
    licenseChanges: 1,
    blocked: 1,
    checked: 1,
    registryChecked: 1,
    outstanding: 1,
  });
  expect(points[2]?.removed).toBeUndefined();
  expect(points[3]).toMatchObject({ confirmedResolved: 1, outstanding: 0 });
});

import { nugetNodes } from '../src/adapters/relationships.js';
import { toCycloneDX } from '../src/sbom.js';

it('preserves framework evidence and degrades malformed NuGet lock data', () => {
  expect(nugetNodes('{')).toEqual([]);
  expect(
    toCycloneDX({ ...snapshot, dependencies: [{ ...dep, frameworks: ['net8.0'] }] }).components[0]
      ?.properties,
  ).toContainEqual({ name: 'wrongstack:framework', value: 'net8.0' });
});
