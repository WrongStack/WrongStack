import { expect, it, vi } from 'vitest';
import { attemptDelivery } from '../src/delivery/coordinator.js';
import { classifyStatus } from '../src/policy/status.js';
import { runInventoryPhase } from '../src/service/inventory-phase.js';
import { TechStackEngine } from '../src/service/techstack-engine.js';
import { TechStackStore } from '../src/store/sqlite.js';
import { TrendStore } from '../src/trend.js';
import type { DependencyObservation, Finding, Snapshot } from '../src/types.js';

function makeDep(
  name: string,
  overrides: Partial<DependencyObservation> = {},
): DependencyObservation {
  return {
    id: `dep-${name}`,
    workspaceId: 'ws-1',
    name,
    ecosystem: 'npm',
    sourceType: 'registry',
    scope: 'runtime',
    requested: '^1.0.0',
    locked: '1.0.0',
    direct: true,
    status: 'current',
    purl: `pkg:npm/${name}@1.0.0`,
    evidence: [],
    ...overrides,
  };
}

function makeSnapshot(deps: DependencyObservation[] = []): Snapshot {
  return {
    id: 'snap-1',
    projectId: 'proj-1',
    targetRoot: '/fake/root',
    createdAt: new Date().toISOString(),
    workspaces: [
      {
        id: 'ws-1',
        ecosystem: 'npm',
        relativeRoot: '',
        manifests: ['package.json'],
        lockfiles: [],
        confidence: 1,
        coverage: 'full',
      },
    ],
    dependencies: deps,
    findings: [],
    coverage: 'full',
    fingerprint: 'fp-1',
    adapterVersion: '1.0.0',
  };
}

it('covers remediation toLanguagePackageInput, suggestCommand, generateUpgradePlan, renderPlanMarkdown', async () => {
  const { toLanguagePackageInput, generateUpgradePlan, renderPlanMarkdown } = await import(
    '../src/remediation.js'
  );

  // toLanguagePackageInput error on replace / investigate
  expect(() =>
    toLanguagePackageInput({
      ecosystem: 'npm',
      workspaceId: 'ws-1',
      dependencyName: 'foo',
      action: 'replace',
    }),
  ).toThrow('replace requires a manual package choice');

  expect(() =>
    toLanguagePackageInput({
      ecosystem: 'npm',
      workspaceId: 'ws-1',
      dependencyName: 'foo',
      action: 'investigate',
    }),
  ).toThrow('investigate requires a manual package choice');

  // toLanguagePackageInput unsupported ecosystem
  expect(() =>
    toLanguagePackageInput({
      ecosystem: 'unsupported-eco',
      workspaceId: 'ws-1',
      dependencyName: 'foo',
      action: 'upgrade_patch',
    }),
  ).toThrow('Automated remediation is not supported');

  // toLanguagePackageInput remove operations for go, python, php, etc.
  expect(
    toLanguagePackageInput({
      ecosystem: 'go',
      workspaceId: 'ws-1',
      dependencyName: 'pkg-go',
      action: 'remove',
    }),
  ).toMatchObject({ operation: 'add', names: ['pkg-go@none'] });

  expect(
    toLanguagePackageInput({
      ecosystem: 'npm',
      workspaceId: 'ws-1',
      dependencyName: 'pkg-npm',
      action: 'remove',
    }),
  ).toMatchObject({ operation: 'remove', names: ['pkg-npm'] });

  // versionedPackageName for python, php, default
  expect(
    toLanguagePackageInput({
      ecosystem: 'python',
      workspaceId: 'ws-1',
      dependencyName: 'pkg-py',
      action: 'upgrade_minor',
      targetVersion: '2.0.0',
    }),
  ).toMatchObject({ operation: 'add', names: ['pkg-py==2.0.0'] });

  expect(
    toLanguagePackageInput({
      ecosystem: 'php',
      workspaceId: 'ws-1',
      dependencyName: 'pkg-php',
      action: 'upgrade_minor',
      targetVersion: '2.0.0',
    }),
  ).toMatchObject({ operation: 'add', names: ['pkg-php:2.0.0'] });

  // generateUpgradePlan and suggestCommand for all ecosystems and actions
  const snapWithFindings = makeSnapshot([
    makeDep('npm-dep', { ecosystem: 'npm', latestStable: '2.0.0' }),
    makeDep('py-dep', { ecosystem: 'python', latestStable: '2.0.0' }),
    makeDep('rust-dep', { ecosystem: 'rust', latestStable: '2.0.0' }),
    makeDep('go-dep', { ecosystem: 'go', latestStable: '2.0.0' }),
    makeDep('php-dep', { ecosystem: 'php', latestStable: '2.0.0' }),
    makeDep('dotnet-dep', { ecosystem: 'dotnet', latestStable: '2.0.0' }),
    makeDep('other-dep', { ecosystem: 'swift', latestStable: '2.0.0' }),
  ]);
  (snapWithFindings as unknown as { findings: Finding[] }).findings = [
    {
      id: 'f1',
      dependencyId: 'dep-npm-dep',
      type: 'upgrade',
      severity: 'critical',
      action: 'remove',
      rationale: 'Remove npm',
      confidence: 1,
      evidence: [],
    },
    {
      id: 'f2',
      dependencyId: 'dep-py-dep',
      type: 'upgrade',
      severity: 'high',
      action: 'remove',
      rationale: 'Remove py',
      confidence: 1,
      evidence: [],
    },
    {
      id: 'f3',
      dependencyId: 'dep-rust-dep',
      type: 'upgrade',
      severity: 'medium',
      action: 'remove',
      rationale: 'Remove rust',
      confidence: 1,
      evidence: [],
    },
    {
      id: 'f4',
      dependencyId: 'dep-go-dep',
      type: 'upgrade',
      severity: 'low',
      action: 'remove',
      rationale: 'Remove go',
      confidence: 1,
      evidence: [],
    },
    {
      id: 'f5',
      dependencyId: 'dep-php-dep',
      type: 'upgrade',
      severity: 'info',
      action: 'remove',
      rationale: 'Remove php',
      confidence: 1,
      evidence: [],
    },
    {
      id: 'f6',
      dependencyId: 'dep-dotnet-dep',
      type: 'upgrade',
      severity: 'low',
      action: 'remove',
      rationale: 'Remove dotnet',
      confidence: 1,
      evidence: [],
    },
    {
      id: 'f7',
      dependencyId: 'dep-other-dep',
      type: 'upgrade',
      severity: 'low',
      action: 'remove',
      rationale: 'Remove other',
      confidence: 1,
      evidence: [],
    },
    {
      id: 'f8',
      dependencyId: 'dep-rust-dep',
      type: 'upgrade',
      severity: 'medium',
      action: 'upgrade_minor',
      rationale: 'Add rust',
      confidence: 1,
      evidence: [],
    },
    {
      id: 'f9',
      dependencyId: 'dep-go-dep',
      type: 'upgrade',
      severity: 'low',
      action: 'upgrade_minor',
      rationale: 'Add go',
      confidence: 1,
      evidence: [],
    },
    {
      id: 'f10',
      dependencyId: 'dep-php-dep',
      type: 'upgrade',
      severity: 'info',
      action: 'upgrade_minor',
      rationale: 'Add php',
      confidence: 1,
      evidence: [],
    },
    {
      id: 'f11',
      dependencyId: 'dep-dotnet-dep',
      type: 'upgrade',
      severity: 'low',
      action: 'upgrade_minor',
      rationale: 'Add dotnet',
      confidence: 1,
      evidence: [],
    },
    {
      id: 'f12',
      dependencyId: 'dep-other-dep',
      type: 'upgrade',
      severity: 'low',
      action: 'none', // should be skipped
      rationale: 'none',
      confidence: 1,
      evidence: [],
    },
  ];

  const plan = generateUpgradePlan(snapWithFindings);
  expect(plan.items.length).toBeGreaterThan(0);
  const rendered = renderPlanMarkdown(plan);
  expect(rendered).toContain('# TechStack Remediation Plan');

  // Empty plan markdown
  const emptyPlan = generateUpgradePlan(makeSnapshot([]));
  const emptyRendered = renderPlanMarkdown(emptyPlan);
  expect(emptyRendered).toContain('No remediation actions identified');
});

it('covers native audit createAuditRunner and error branches', async () => {
  const { createAuditRunner } = await import('../src/advisory/native-audit.js');
  const runner = createAuditRunner(async (cmd, args) => {
    if (cmd === 'dotnet' && args[0] !== '--version') {
      return { status: 0, stdout: '{ "invalid json', stderr: '' };
    }
    if (cmd === 'cargo' && args[0] !== '--version') {
      return { status: 1, stdout: '', stderr: 'audit fail' };
    }
    return { status: 0, stdout: 'version 1.0', stderr: '' };
  });

  expect(await runner.isAvailable('npm')).toBe(true);
  expect(await runner.isAvailable('python')).toBe(true);
  expect(await runner.isAvailable('rust')).toBe(true);
  expect(await runner.isAvailable('go')).toBe(true);
  expect(await runner.isAvailable('php')).toBe(true);
  expect(await runner.isAvailable('dotnet')).toBe(true);
  expect(await runner.isAvailable('swift' as any)).toBe(false);

  const dotnetRes = await runner.run('dotnet', process.cwd());
  expect(dotnetRes.evidence.detail).toContain('Failed to parse dotnet');

  const cargoRes = await runner.run('rust', process.cwd());
  expect(cargoRes.evidence.detail).toContain('cargo audit exited with code 1');
});

it('covers inventory phase malformed and unsupported workspaces', async () => {
  const store = new TechStackStore({ projectSlug: 'test-proj', dbPath: ':memory:' });
  // Mock discoverWorkspaces to return an unsupported workspace and a throwing workspace
  const discoveryModule = await import('../src/discovery/workspace.js');
  vi.spyOn(discoveryModule, 'discoverWorkspaces').mockResolvedValueOnce([
    {
      id: 'ws-unsupported',
      ecosystem: 'cpp',
      relativeRoot: 'cpp-ws',
      manifests: ['conanfile.txt'],
      coverage: 'unsupported',
    } as never,
    {
      id: 'ws-throws',
      ecosystem: 'npm',
      relativeRoot: 'throws-ws',
      manifests: ['package.json'],
      coverage: 'full',
    } as never,
  ]);

  const npmMod = await import('../src/adapters/npm.js');
  vi.spyOn(npmMod.npmAdapter, 'inventory').mockRejectedValueOnce(
    new Error('Malformed npm workspace'),
  );

  const snap = await runInventoryPhase(store, 'proj-1', process.cwd());
  expect(snap.coverage).toBe('partial');

  vi.restoreAllMocks();
});

it('degrades snapshot coverage for partial (Tier B) workspaces', async () => {
  const store = new TechStackStore({ projectSlug: 'test-proj', dbPath: ':memory:' });
  const discoveryModule = await import('../src/discovery/workspace.js');
  vi.spyOn(discoveryModule, 'discoverWorkspaces').mockResolvedValueOnce([
    {
      id: 'ws-ruby',
      ecosystem: 'ruby',
      relativeRoot: 'ruby-ws',
      manifests: ['Gemfile'],
      lockfiles: [],
      confidence: 1,
      coverage: 'partial',
    } as never,
  ]);
  const rubyMod = await import('../src/adapters/ruby.js');
  vi.spyOn(rubyMod.rubyAdapter, 'inventory').mockResolvedValueOnce([]);

  const snap = await runInventoryPhase(store, 'proj-1', process.cwd());
  // A Tier B workspace means the inventory is only partially supported; the
  // snapshot must not claim 'full' over its own workspace classification.
  expect(snap.workspaces[0]?.coverage).toBe('partial');
  expect(snap.coverage).toBe('partial');

  vi.restoreAllMocks();
});

it('covers techstack engine error updateJob cancelled vs failed', async () => {
  const store = new TechStackStore({ projectSlug: 'test-proj', dbPath: ':memory:' });
  const engine = new TechStackEngine(store);

  // AbortError branch
  vi.spyOn(engine, 'inventory').mockRejectedValueOnce(
    new DOMException('User aborted', 'AbortError'),
  );
  await expect(
    engine.analyze('proj-1', { targetRoot: process.cwd(), online: false }),
  ).rejects.toThrow('User aborted');

  // Generic error branch
  vi.spyOn(engine, 'inventory').mockRejectedValueOnce(new Error('Generic failure'));
  await expect(
    engine.analyze('proj-1', { targetRoot: process.cwd(), online: false }),
  ).rejects.toThrow('Generic failure');

  vi.restoreAllMocks();
});

it('covers coordinator delivery run-in-progress, not found, and failed delivery', async () => {
  const store = new TechStackStore({ projectSlug: 'test-proj', dbPath: ':memory:' });
  store.createOutbox('del-pending', 'snap-missing', 'sess-1');

  // 1. isRunInProgress returns true
  const res1 = await attemptDelivery('del-pending', {
    store,
    isRunInProgress: () => true,
    deliverToSession: async () => true,
  });
  expect(res1.delivered).toBe(false);

  // 2. entry not found
  const res2 = await attemptDelivery('non-existent-del', {
    store,
    isRunInProgress: () => false,
    deliverToSession: async () => true,
  });
  expect(res2.delivered).toBe(false);

  // 3. deliverToSession fails
  const res3 = await attemptDelivery('del-pending', {
    store,
    isRunInProgress: () => false,
    deliverToSession: async () => false,
  });
  expect(res3.delivered).toBe(false);

  const { drainPendingDeliveries } = await import('../src/delivery/coordinator.js');
  expect(
    await drainPendingDeliveries('sess-1', {
      store,
      isRunInProgress: () => true,
      deliverToSession: async () => true,
    }),
  ).toBe(0);
});

it('covers status.ts edge cases', async () => {
  // 1. compareVersions with different major, minor, patch, prerelease
  const { compareVersions } = await import('../src/policy/status.js');
  expect(compareVersions('1.0.0-alpha', '1.0.0-beta')).toBeLessThan(0);
  expect(compareVersions('1.0.0-beta', '1.0.0-alpha')).toBeGreaterThan(0);
  expect(compareVersions('1.0.0-alpha.1', '1.0.0-alpha.2')).toBeLessThan(0);
  expect(compareVersions('1.0.0-alpha.2', '1.0.0-alpha.1')).toBeGreaterThan(0);

  // 2. classifyStatus with locked < latestStable without constraint
  const depNoConstraint = makeDep('pkg-noconstraint', {
    locked: '1.0.0',
    requested: undefined,
  });
  expect(classifyStatus(depNoConstraint, { latestStable: '2.0.0' })).toBe(
    'update_available_breaking',
  );

  // 3. classifyStatus fallback to dep.status ?? 'current'
  const depDefault = makeDep('pkg-default', {
    status: undefined as any,
    locked: undefined,
    requested: undefined,
  });
  expect(classifyStatus(depDefault)).toBe('current');
});

it('covers rulebook loadRulebook resolution branches and error handling', async () => {
  const { loadRulebook, asVersionRange, asIsoDateTime } = await import('../src/policy/rulebook.js');
  expect(asVersionRange('^1.0.0')).toBe('^1.0.0');
  expect(asIsoDateTime('2026-01-01T00:00:00Z')).toBe('2026-01-01T00:00:00Z');

  const mockIo = {
    exists: async (p: string) =>
      p.includes('valid.json') || p.includes('bad.yaml') || p.includes('bad.json'),
    readFile: async (p: string) => {
      if (p.includes('bad.json')) return '{ corrupt json';
      if (p.includes('bad.yaml')) return 'yaml: true';
      return JSON.stringify({
        schemaVersion: '1',
        preferred: [{ context: 'ctx', selector: { name: 'foo' } }],
      });
    },
    stat: async () => ({ size: 100 }),
  };

  // 1. overridePath yaml
  const resYaml = await loadRulebook('/root', '/root/bad.yaml', mockIo);
  expect(resYaml.kind).toBe('malformed');

  // 2. corrupt json
  const resBadJson = await loadRulebook('/root', '/root/bad.json', mockIo);
  expect(resBadJson.kind).toBe('malformed');

  // 3. valid json
  const resValid = await loadRulebook('/root', '/root/valid.json', mockIo);
  expect(resValid.kind).toBe('loaded');

  // 4. absent
  const resAbsent = await loadRulebook('/root', '/root/non-existent.json', {
    exists: async () => false,
    readFile: async () => '',
    stat: async () => ({ size: 0 }),
  });
  expect(resAbsent.kind).toBe('absent');

  // 5. readFile throws
  const resReadErr = await loadRulebook('/root', '/root/valid.json', {
    exists: async () => true,
    readFile: async () => {
      throw new Error('EACCES');
    },
    stat: async () => ({ size: 0 }),
  });
  expect(resReadErr.kind).toBe('malformed');

  // 6. io.exists throws
  const resExistsErr = await loadRulebook('/root', '/root/valid.json', {
    exists: async () => {
      throw new Error('EIO');
    },
    readFile: async () => '',
    stat: async () => ({ size: 0 }),
  });
  expect(resExistsErr.kind).toBe('absent');
});

it('covers rulebook validateRulebook additional schema error branches', async () => {
  const { validateRulebook } = await import('../src/policy/rulebook.js');
  // non-plain-object entry
  expect(validateRulebook(null as any)).toEqual(['rulebook must be a JSON object']);
  // schemaVersion !== '1'
  expect(
    validateRulebook({ schemaVersion: '2', pinned: [] } as any).some((e) =>
      e.includes("schemaVersion must be '1'"),
    ),
  ).toBe(true);
  // no sections
  expect(
    validateRulebook({ schemaVersion: '1' } as any).some((e) =>
      e.includes('must declare at least one'),
    ),
  ).toBe(true);
  // pinned non-array, item not object, item bad fields
  const pinnedErrors = validateRulebook({
    schemaVersion: '1',
    pinned: [
      'not-object' as any,
      { selector: { name: 'foo' }, max: '', reason: '' },
      { selector: { name: 'bar' }, max: '1.0.0', reason: 'ok', reviewAfter: 'invalid-date' },
    ],
  });
  expect(pinnedErrors.some((e) => e.includes('pinned[0] must be an object'))).toBe(true);
  expect(pinnedErrors.some((e) => e.includes('pinned[1].max'))).toBe(true);
  expect(pinnedErrors.some((e) => e.includes('pinned[1].reason'))).toBe(true);
  expect(pinnedErrors.some((e) => e.includes('pinned[2].reviewAfter'))).toBe(true);

  // banned non-array, item not object, replacement errors, since error, empty selector
  const bannedErrors = validateRulebook({
    schemaVersion: '1',
    banned: [
      'not-object' as any,
      {
        selector: { name: 'foo' },
        reason: '',
        since: 'invalid-date',
        replacement: 'not-an-object' as any,
      },
      { selector: { name: 'bar' }, reason: 'banned', replacement: { ecosystem: '', name: '' } },
      { selector: {} as any, reason: 'banned' },
    ],
  });
  expect(bannedErrors.some((e) => e.includes('banned[0] must be an object'))).toBe(true);
  expect(bannedErrors.some((e) => e.includes('banned[1].reason'))).toBe(true);
  expect(bannedErrors.some((e) => e.includes('banned[1].since'))).toBe(true);
  expect(bannedErrors.some((e) => e.includes('banned[1].replacement must be an object'))).toBe(
    true,
  );
  expect(bannedErrors.some((e) => e.includes('banned[2].replacement.ecosystem'))).toBe(true);
  expect(bannedErrors.some((e) => e.includes('banned[2].replacement.name'))).toBe(true);
  expect(bannedErrors.some((e) => e.includes('banned[3].selector must set at least one'))).toBe(
    true,
  );

  // deferred non-array, item not object, item bad fields, empty selector
  const deferredErrors = validateRulebook({
    schemaVersion: '1',
    deferred: [
      'not-object' as any,
      { selector: { name: 'foo' }, reason: '', until: 'invalid-date' },
      { selector: { name: 'bar' }, reason: 'deferred', until: '2020-01-01T00:00:00Z' }, // in the past
      { selector: {} as any, reason: 'deferred', until: '2099-01-01T00:00:00Z' },
    ],
  });
  expect(deferredErrors.some((e) => e.includes('deferred[0] must be an object'))).toBe(true);
  expect(deferredErrors.some((e) => e.includes('deferred[1].reason'))).toBe(true);
  expect(deferredErrors.some((e) => e.includes('deferred[1].until must be a valid ISO'))).toBe(
    true,
  );
  expect(deferredErrors.some((e) => e.includes('deferred[2].until must be in the future'))).toBe(
    true,
  );
  expect(deferredErrors.some((e) => e.includes('deferred[3].selector must set at least one'))).toBe(
    true,
  );

  // non-array sections
  expect(
    validateRulebook({ schemaVersion: '1', pinned: 'not-array' as any }).some((e) =>
      e.includes('pinned must be an array'),
    ),
  ).toBe(true);
  expect(
    validateRulebook({ schemaVersion: '1', banned: 'not-array' as any }).some((e) =>
      e.includes('banned must be an array'),
    ),
  ).toBe(true);
  expect(
    validateRulebook({ schemaVersion: '1', deferred: 'not-array' as any }).some((e) =>
      e.includes('deferred must be an array'),
    ),
  ).toBe(true);
  expect(
    validateRulebook({ schemaVersion: '1', preferred: 'not-array' as any }).some((e) =>
      e.includes('preferred must be an array'),
    ),
  ).toBe(true);

  // preferred non-array, item not object
  const preferredErrors = validateRulebook({
    schemaVersion: '1',
    preferred: ['not-object' as any, { selector: { name: 'foo' }, context: '' }],
  });
  expect(preferredErrors.some((e) => e.includes('preferred[0] must be an object'))).toBe(true);
  expect(preferredErrors.some((e) => e.includes('preferred[1].context'))).toBe(true);
});

it('covers trend.ts median with even length array', async () => {
  const snap1 = makeSnapshot([makeDep('dep1', { status: 'vulnerable' })]);
  (snap1 as { createdAt: string }).createdAt = '2026-01-01T00:00:00.000Z';
  const snap2 = makeSnapshot([makeDep('dep1', { status: 'current' })]);
  (snap2 as { createdAt: string }).createdAt = '2026-01-02T00:00:00.000Z';
  const snap3 = makeSnapshot([makeDep('dep2', { status: 'vulnerable' })]);
  (snap3 as { createdAt: string }).createdAt = '2026-01-03T00:00:00.000Z';
  const snap4 = makeSnapshot([makeDep('dep2', { status: 'current' })]);
  (snap4 as { createdAt: string }).createdAt = '2026-01-05T00:00:00.000Z';

  const trend = new TrendStore({ listSnapshots: () => [snap1, snap2, snap3, snap4] });
  const report = trend.analyze('proj-1');
  expect(report.vulnerabilityHalfLifeMs).toBeDefined();
});
