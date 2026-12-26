import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { npmAdapter } from '../src/adapters/npm.js';
import { attemptDelivery } from '../src/delivery/coordinator.js';
import { parseRange, satisfiesRange } from '../src/policy/resolver.js';
import { validateRulebook } from '../src/policy/rulebook.js';
import { classifyStatus, compareVersions } from '../src/policy/status.js';
import { buildPurl } from '../src/registry/purl.js';
import { applyPlan, generateUpgradePlan } from '../src/remediation.js';
import { applyProjectPolicy } from '../src/service/policy-phase.js';
import { runResearchPhase } from '../src/service/research-phase.js';
import { TechStackEngine } from '../src/service/techstack-engine.js';
import { TechStackStore } from '../src/store/sqlite.js';
import type { DependencyObservation, Finding, Snapshot } from '../src/types.js';

const dep: DependencyObservation = {
  id: 'a',
  workspaceId: 'root',
  name: 'sample',
  ecosystem: 'npm',
  locked: '1.2.3',
  latestStable: '2.0.0',
  sourceType: 'registry',
  scope: 'runtime',
  direct: true,
  status: 'update_available_breaking',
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
let store: TechStackStore;
let root: string;
let snapshot: Snapshot;
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'techstack-boundary-'));
  mkdirSync(join(root, '.wrongstack'));
  writeFileSync(
    join(root, 'package.json'),
    JSON.stringify({ name: 'demo', dependencies: { sample: '1.2.3' } }),
  );
  store = new TechStackStore({ projectSlug: 'test', dbPath: ':memory:' });
  snapshot = {
    id: 's',
    targetRoot: root,
    projectId: 'p',
    createdAt: '2026-01-02',
    fingerprint: 'f',
    adapterVersion: '1',
    coverage: 'full',
    workspaces: [],
    dependencies: [dep],
    findings: [finding],
  };
});
afterEach(() => {
  vi.restoreAllMocks();
  store.close();
  rmSync(root, { recursive: true, force: true });
});
it('rolls back publication if the outbox cannot be written', async () => {
  store.saveSnapshot(snapshot);
  vi.spyOn(store, 'createOutbox').mockImplementationOnce(() => {
    throw new Error('disk full');
  });
  await expect(
    new TechStackEngine(store).analyze('p', {
      targetRoot: root,
      jobId: 'test',
      depth: 'inventory',
      autoDeliver: true,
      sessionId: 'session',
    }),
  ).rejects.toThrow('disk full');
  expect(store.getJob('test')).toMatchObject({ status: 'failed', error: 'disk full' });
  expect(store.listSnapshots('p')).toEqual([snapshot]);
});
it('propagates adapter cancellation without publishing', async () => {
  vi.spyOn(npmAdapter, 'inventory').mockRejectedValueOnce(
    new DOMException('interrupted', 'AbortError'),
  );
  await expect(
    new TechStackEngine(store).analyze('p', { targetRoot: root, depth: 'inventory' }),
  ).rejects.toThrow('interrupted');
  expect(store.getSnapshot('p')).toBeUndefined();
});
it('does not confirm a timed-out delivery once another worker has reclaimed it', async () => {
  store.createOutbox('id', 's', 'session');
  const result = await attemptDelivery('id', {
    store,
    isRunInProgress: () => false,
    deliverToSession: async () => {
      store.recoverDeliveries('session', new Date(Date.now() + 600000));
      return true;
    },
  });
  expect(result.delivered).toBe(false);
  expect(store.pendingDelivery('id')?.attempts).toBe(1);
});
it('preserves deterministic recommendations on partial research', async () => {
  const result = await runResearchPhase(snapshot, {
    researcher: {
      research: async (_candidates, opts) => {
        opts?.onIncomplete?.();
        return [{ ...finding, action: 'remove' }];
      },
    },
  });
  expect(result.researchOutcome).toBe('partial');
  expect(generateUpgradePlan(result).items[0]?.action).toBe('upgrade_major');
});
it('never executes manual items even if approval would succeed', async () => {
  const plan = generateUpgradePlan({
    ...snapshot,
    dependencies: [{ ...dep, direct: false, parentIds: ['root-lib'] }],
  });
  expect(plan.items[0]?.rationale).toContain('root-lib');
  const execute = vi.fn();
  const result = await applyPlan(plan, { dryRun: false, execute, approve: () => true });
  expect(execute).not.toHaveBeenCalled();
  expect(result.items[0]?.status).toBe('skipped');
});
it.each(['go', 'rust', 'php'] as const)('uses an exact target in %s suggestions', (ecosystem) => {
  expect(
    generateUpgradePlan({ ...snapshot, dependencies: [{ ...dep, ecosystem }] }).items[0]
      ?.suggestedCommand,
  ).toContain('2.0.0');
});
it('reports malformed policy and keeps plans non-executable', async () => {
  writeFileSync(join(root, '.wrongstack', 'techstack.rulebook.json'), '{');
  const result = await applyProjectPolicy(snapshot);
  expect(result.policy?.state).toBe('malformed');
  expect(generateUpgradePlan(result).items[0]?.action).toBe('investigate');
  expect(new TechStackEngine(store).generateReport(result)).toContain('Rulebook:');
});
it.each([
  ['<2', 'investigate'],
  ['invalid', 'investigate'],
  ['<3', 'upgrade_major'],
] as const)('checks both current and target against pin %s', async (max, action) => {
  const selector = { name: 'sample' };
  writeFileSync(
    join(root, '.wrongstack', 'techstack.rulebook.json'),
    JSON.stringify({
      schemaVersion: '1',
      pinned: [{ selector, max, reason: 'support' }],
      deferred: max === '<2' ? [{ selector, reason: 'freeze', until: '2099-01-01T00:00:00Z' }] : [],
      preferred: [{ selector, context: 'standard' }],
    }),
  );
  const result = await applyProjectPolicy(snapshot);
  expect(result.policy?.state).toBe('loaded');
  expect(generateUpgradePlan(result).items[0]?.action).toBe(action);
});
it('checks invalid project and package-manager metadata', () => {
  const errors = validateRulebook({
    schemaVersion: '1',
    projectId: 0,
    packageManager: { npm: 5, fake: 'bad' },
    banned: [
      {
        selector: { name: 'example' },
        reason: 'retired',
        replacement: { name: 'other', ecosystem: 'npm', minVersion: 1, notes: true },
      },
    ],
  });
  for (const key of ['projectId', 'packageManager.npm', 'fake', 'minVersion', 'notes'])
    expect(errors.join(' ')).toContain(key);
});
it('preserves exact advisory priority and compares partial bounds and PEP versions', () => {
  expect(compareVersions('1.0rc1', '1.0.0rc1')).toBe(0);
  expect(classifyStatus({ ...dep, requested: '<2.0.0-custom' }, { latestStable: '2.0rc1' })).toBe(
    'update_available_breaking',
  );
  expect(satisfiesRange('2.1.0', parseRange('>=2'))).toBe(true);
  expect(classifyStatus(dep, { lookupFailed: true }, { hasAdvisory: true })).toBe('vulnerable');
  expect(classifyStatus({ ...dep, requested: '<2' }, { latestStable: '1.3.0rc1' })).not.toBe(
    'current',
  );
  expect(
    buildPurl({
      type: 'npm',
      name: 'one!',
      qualifiers: new Map([
        ['z', '2'],
        ['a', '1'],
      ]),
    }),
  ).toBe('pkg:npm/one%21?a=1&z=2');
});

it('rechecks policy after approval without executing a stale plan', async () => {
  const file = join(root, '.wrongstack', 'techstack.rulebook.json');
  const book = {
    schemaVersion: '1',
    preferred: [{ selector: { name: 'sample' }, context: 'tested' }],
  };
  writeFileSync(file, JSON.stringify(book));
  const plan = generateUpgradePlan(await applyProjectPolicy(snapshot));
  const execute = vi.fn();
  const apply = () =>
    applyPlan(plan, { projectRoot: root, dryRun: false, execute, approve: () => true });
  expect((await apply()).items[0]?.status).toBe('applied');
  writeFileSync(
    file,
    JSON.stringify({ ...book, banned: [{ selector: { name: 'sample' }, reason: 'retired' }] }),
  );
  expect((await apply()).items[0]?.status).toBe('skipped');
  rmSync(file);
  expect((await apply()).items[0]?.status).toBe('skipped');
  expect(execute).toHaveBeenCalledTimes(1);
});
