import { expect, it } from 'vitest';
import { fixedThreshold, selectCorrection } from '../src/policy/correction.js';
import { generateUpgradePlan } from '../src/remediation.js';
import type { DependencyObservation, Snapshot } from '../src/types.js';

/** OSV lists one `affected` record per release line of the same package. */
const lines = (...ranges: Array<[introduced: string, fixed?: string]>) =>
  ranges.map(([introduced, fixed]) => ({
    package: { name: 'pkg', ecosystem: 'npm' },
    ranges: [{ type: 'SEMVER', events: [{ introduced }, ...(fixed ? [{ fixed }] : [])] }],
  }));
const fix = (version: string, affected: unknown) =>
  fixedThreshold(`pkg:npm/pkg@${version}`, affected);

it('reads the fix of the release line that holds the installed version', () => {
  // GHSA-xvch-5gv4-984h (minimist) and GHSA-qw6h-vgh9-j6wx (express).
  expect(fix('1.2.0', lines(['1.0.0', '1.2.6'], ['0', '0.2.4']))).toBe('1.2.6');
  expect(fix('0.2.0', lines(['1.0.0', '1.2.6'], ['0', '0.2.4']))).toBe('0.2.4');
  expect(fix('4.17.1', lines(['0', '4.20.0'], ['5.0.0-alpha.1', '5.0.0']))).toBe('4.20.0');
});

it('still asks a person when another line could hold the fixed version too', () => {
  // The same major is affected again later: 1.3.1 would pass the 1.2.6 fix.
  expect(fix('1.2.0', lines(['1.0.0', '1.2.6'], ['1.3.0', '1.3.4']))).toBeUndefined();
  expect(fix('1.2.0', lines(['1.0.0', '1.2.6'], ['1.3.0']))).toBeUndefined();
  // Two lines hold it, none holds it, or one cannot be read.
  expect(fix('1.2.0', lines(['1.0.0', '1.2.6'], ['0', '1.2.4']))).toBeUndefined();
  expect(fix('3.0.0', lines(['1.0.0', '1.2.6'], ['0', '0.2.4']))).toBeUndefined();
  expect(fix('1.2.0', lines(['1.0.0', '1.2.6'], ['next', '9.0.0']))).toBeUndefined();
  expect(
    fix('1.2.0', [...lines(['1.0.0', '1.2.6']), { ...lines(['0', '1'])[0], ranges: [] }]),
  ).toBe(undefined);
});

const dep: DependencyObservation = {
  id: 'd',
  workspaceId: 'w',
  direct: true,
  name: 'pkg',
  sourceType: 'registry',
  scope: 'runtime',
  status: 'vulnerable',
  ecosystem: 'npm',
  advisory: 'affected',
  requested: '1.2.0',
  locked: '1.2.0',
  latestStable: '1.2.8',
  evidence: [],
};

it('keeps an exact 0.x version inside its minor, and every major where it is', () => {
  const pick = (locked: string, version: string) =>
    selectCorrection({ ...dep, locked, requested: locked }, [version], [version]);
  expect(pick('0.2.0', '0.2.4')).toBe('0.2.4');
  expect(pick('0.2.0', '0.3.0')).toBeUndefined();
  expect(pick('1.2.0', '2.0.0')).toBeUndefined();
});

it('gives each reason of a plan item once', () => {
  const finding = { dependencyId: 'd', confidence: 1, evidence: [] };
  const plan = generateUpgradePlan({
    id: 's',
    projectId: 'p',
    targetRoot: '/r',
    fingerprint: 'f',
    createdAt: '2026-01-01T00:00:00.000Z',
    workspaces: [],
    coverage: 'full',
    adapterVersion: '1',
    dependencies: [dep],
    findings: [
      {
        ...finding,
        id: 'v',
        type: 'vulnerability',
        severity: 'high',
        action: 'investigate',
        rationale: 'Affected',
      },
      {
        ...finding,
        id: 'u',
        type: 'upgrade',
        severity: 'info',
        action: 'upgrade_minor',
        rationale: 'Newer version',
      },
    ],
  } as Snapshot);
  expect(plan.items[0]?.rationale).toBe(
    'Affected; No compatible published fix verified for every advisory; Newer version',
  );
});
