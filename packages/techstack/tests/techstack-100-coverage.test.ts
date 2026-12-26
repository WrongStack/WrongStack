import { describe, expect, it, vi } from 'vitest';
import { stripInlineComment } from '../src/adapters/parse-utils.js';
import { workspaceRoot } from '../src/adapters/paths.js';
import * as osvModule from '../src/advisory/osv.js';
import { queryOsvBatch } from '../src/advisory/osv.js';
import { attemptDelivery } from '../src/delivery/coordinator.js';
import { assessLicense, createLicenseFinding } from '../src/policy/license.js';
import { detectWorkspaceMisalignments } from '../src/policy/misalignment.js';
import { satisfiesRange } from '../src/policy/resolver.js';
import { validateRulebook } from '../src/policy/rulebook.js';
import {
  classifyStatus,
  failedLookupStatus,
  privateOrUnresolvedStatus,
} from '../src/policy/status.js';
import * as registryClientModule from '../src/registry/client.js';
import { RegistryAuthError, RegistryNotFoundError } from '../src/registry/client.js';
import { buildPurl, constructPurl, parsePurl } from '../src/registry/purl.js';
import { applyPlan } from '../src/remediation.js';
import { toCycloneDX, toSpdx } from '../src/sbom.js';
import { runEnrichPhase } from '../src/service/enrich-phase.js';
import {
  computeDependencyFingerprint,
  createFindingForStatus,
} from '../src/service/finding-factory.js';
import { runInventoryPhase } from '../src/service/inventory-phase.js';
import { runResearchPhase } from '../src/service/research-phase.js';
import { TechStackEngine } from '../src/service/techstack-engine.js';
import { diffSnapshots } from '../src/snapshot-diff.js';
import { applySchema } from '../src/store/schema.js';
import { TechStackStore } from '../src/store/sqlite.js';
import { renderTrendMarkdown, TrendStore } from '../src/trend.js';
import type { DependencyObservation, Finding, Snapshot, Workspace } from '../src/types.js';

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

describe('service/enrich-phase.ts', () => {
  it('covers all registry and advisory lookup branches in runEnrichPhase', async () => {
    const snap = makeSnapshot([
      makeDep('pkg-success', { purl: 'pkg:npm/pkg-success@1.0.0' }),
      makeDep('pkg-not-found', { purl: 'pkg:npm/pkg-not-found@1.0.0' }),
      makeDep('pkg-auth-err', { purl: 'pkg:npm/pkg-auth-err@1.0.0' }),
      makeDep('pkg-generic-err', { purl: 'pkg:npm/pkg-generic-err@1.0.0' }),
      makeDep('pkg-no-entry', { purl: 'pkg:npm/pkg-no-entry@1.0.0' }),
      makeDep('pkg-path', { sourceType: 'path', purl: undefined }),
    ]);

    vi.spyOn(registryClientModule, 'lookupRegistry').mockImplementation(async (_eco, name) => {
      if (name === 'pkg-success') {
        return {
          name,
          ecosystem: 'npm',
          latestStable: '2.0.0',
          deprecated: true,
          yanked: false,
          license: 'MIT',
          source: 'registry.npmjs.org',
          retrievedAt: new Date().toISOString(),
        };
      }
      if (name === 'pkg-not-found') throw new RegistryNotFoundError(404, name);
      if (name === 'pkg-auth-err') throw new RegistryAuthError(401, name);
      if (name === 'pkg-generic-err') throw new Error('Network timeout');
      return undefined; // pkg-no-entry
    });

    vi.spyOn(osvModule, 'queryOsvBatch').mockImplementation(async (purls) => {
      if (purls.includes('pkg:npm/pkg-success@1.0.0')) {
        return {
          advisories: new Map([
            [
              'pkg:npm/pkg-success@1.0.0',
              [{ id: 'CVE-2026-1', summary: 'vuln', severity: 'high', aliases: [] }],
            ],
          ]),
          evidence: { kind: 'osv', source: 'api.osv.dev', retrievedAt: new Date().toISOString() },
        };
      }
      return {
        advisories: new Map(),
        evidence: { kind: 'osv', source: 'api.osv.dev', retrievedAt: new Date().toISOString() },
      };
    });

    const result = await runEnrichPhase(snap, { online: true });
    expect(result.dependencies.length).toBe(6);
    expect(result.findings.length).toBeGreaterThan(0);

    vi.restoreAllMocks();
  });

  it('throws AbortError when signal is aborted inside runEnrichPhase loop', async () => {
    const snap = makeSnapshot([
      makeDep('pkg-1', { purl: 'pkg:npm/pkg-1@1.0.0' }),
      makeDep('pkg-2', { purl: 'pkg:npm/pkg-2@1.0.0' }),
    ]);
    const ac = new AbortController();
    vi.spyOn(registryClientModule, 'lookupRegistry').mockImplementation(async () => {
      ac.abort();
      return undefined;
    });

    await expect(runEnrichPhase(snap, { online: true, signal: ac.signal })).rejects.toThrow(
      'TechStack job cancelled',
    );

    vi.restoreAllMocks();
  });
});

describe('advisory/osv.ts', () => {
  it('covers mapSeverity CVSS and database severity mappings', async () => {
    // Mock requestWithRetry to return different vulnerabilities
    const mockVulns = [
      {
        id: 'V1',
        severity: [{ type: 'CVSS_V3', score: '9.5' }],
      },
      {
        id: 'V2',
        severity: [{ type: 'CVSS_V3', score: '7.5' }],
      },
      {
        id: 'V3',
        severity: [{ type: 'CVSS_V2', score: '5.0' }],
      },
      {
        id: 'V4',
        severity: [{ type: 'CVSS_V3', score: '2.0' }],
      },
      {
        id: 'V5',
        severity: [{ type: 'CVSS_V3', score: '0.0' }],
        database_specific: { severity: 'CRITICAL' },
      },
      {
        id: 'V6',
        database_specific: { severity: 'HIGH' },
      },
      {
        id: 'V7',
        database_specific: { severity: 'MODERATE' },
      },
      {
        id: 'V8',
        database_specific: { severity: 'LOW' },
      },
      {
        id: 'V9',
        details: 'fallback details',
        database_specific: { severity: 'UNKNOWN' },
      },
    ];

    const httpFetch = await import('../src/registry/http-fetch.js');
    vi.spyOn(httpFetch, 'requestWithRetry').mockResolvedValueOnce({
      statusCode: 200,
      headers: {},
      body: JSON.stringify({
        results: [{ vulns: mockVulns }],
      }),
    });

    // Hydration is disabled: this test classifies stub-level severity
    // fields via mapSeverity (r26 hydration would otherwise issue live
    // GET /v1/vulns/{id} calls from the spy's real-requestWithRetry
    // fallback).
    const res = await queryOsvBatch(['pkg:npm/test-osv-batch@1.0.0'], {
      maxSeverityLookups: 0,
    });
    const advs = res.advisories.get('pkg:npm/test-osv-batch@1.0.0');
    expect(advs).toHaveLength(9);
    expect(advs?.[0]?.severity).toBe('critical');
    expect(advs?.[1]?.severity).toBe('high');
    expect(advs?.[2]?.severity).toBe('medium');
    expect(advs?.[3]?.severity).toBe('low');
    expect(advs?.[4]?.severity).toBe('critical');
    expect(advs?.[5]?.severity).toBe('high');
    expect(advs?.[6]?.severity).toBe('medium');
    expect(advs?.[7]?.severity).toBe('low');
    expect(advs?.[8]?.severity).toBe('info');
    expect(advs?.[8]?.summary).toBe('fallback details');

    // Status != 200 throws Error
    vi.spyOn(httpFetch, 'requestWithRetry').mockResolvedValueOnce({
      statusCode: 500,
      headers: {},
      body: 'Server error',
    });
    await expect(queryOsvBatch(['pkg:npm/test-osv-batch@1.0.0'])).rejects.toThrow(
      /OSV API returned 500/,
    );

    vi.restoreAllMocks();
  });
});

describe('remediation.ts', () => {
  it('covers applyPlan with dryRun, approval, execute success and failure', async () => {
    const plan = {
      snapshotId: 's1',
      generatedAt: new Date().toISOString(),
      warning: '',
      summary: {
        total: 3,
        patch: 1,
        minor: 1,
        major: 1,
        replace: 0,
        remove: 0,
        investigate: 0,
      },
      items: [
        {
          dependencyName: 'dep-approved',
          ecosystem: 'npm' as const,
          workspaceId: 'ws-1',
          action: 'upgrade_minor' as const,
          currentVersion: '1.0.0',
          targetVersion: '1.1.0',
          severity: 'info' as const,
          rationale: 'Safe',
          breakingRisk: 'low' as const,
          suggestedCommand: 'npm update dep-approved',
        },
        {
          dependencyName: 'dep-rejected',
          ecosystem: 'npm' as const,
          workspaceId: 'ws-1',
          action: 'upgrade_major' as const,
          currentVersion: '1.0.0',
          targetVersion: '2.0.0',
          severity: 'low' as const,
          rationale: 'Major bump',
          breakingRisk: 'high' as const,
          suggestedCommand: 'npm install dep-rejected@2.0.0',
        },
        {
          dependencyName: 'dep-fail',
          ecosystem: 'npm' as const,
          workspaceId: 'ws-1',
          action: 'upgrade_patch' as const,
          currentVersion: '1.0.0',
          targetVersion: '1.0.1',
          severity: 'high' as const,
          rationale: 'Patch',
          breakingRisk: 'none' as const,
          suggestedCommand: 'npm update dep-fail',
        },
      ],
    };

    // 1. dryRun: false without execute throws
    await expect(applyPlan(plan, { dryRun: false })).rejects.toThrow(
      'An execute strategy is required when dryRun is false',
    );

    // 2. dryRun: false with approve and execute
    const res = await applyPlan(plan, {
      dryRun: false,
      approve: async (item) => item.dependencyName !== 'dep-rejected',
      execute: async (item) => {
        if (item.dependencyName === 'dep-fail') throw new Error('Exec failure');
        return { detail: 'Updated successfully' };
      },
    });

    expect(res.items[0]).toMatchObject({ status: 'applied', detail: 'Updated successfully' });
    expect(res.items[1]).toMatchObject({ status: 'skipped', detail: 'Not approved' });
    expect(res.items[2]).toMatchObject({ status: 'failed', detail: 'Exec failure' });

    // 3. Abort signal
    const ac = new AbortController();
    ac.abort();
    await expect(applyPlan(plan, { signal: ac.signal })).rejects.toThrow('Remediation cancelled');
  });
});

describe('trend.ts', () => {
  it('covers vulnerability resolution when dep is removed, and renderTrendMarkdown', () => {
    const snap1 = makeSnapshot([makeDep('vuln-dep', { status: 'vulnerable' })]);
    (snap1 as { createdAt: string }).createdAt = '2026-01-01T00:00:00.000Z';

    // In snap2, vuln-dep is removed (active doesn't have it)
    const snap2 = makeSnapshot([]);
    (snap2 as { createdAt: string }).createdAt = '2026-01-03T00:00:00.000Z';

    const mockSource = {
      listSnapshots: () => [snap1, snap2],
    };
    const trend = new TrendStore(mockSource);
    const report = trend.analyze('proj-1');
    expect(report.vulnerabilityHalfLifeMs).toBeDefined();

    const md = renderTrendMarkdown(report);
    expect(md).toContain('# TechStack Trend');
    expect(md).toContain('Vulnerability half-life:');
  });
});

describe('sbom.ts', () => {
  it('covers toSpdx and toCycloneDX fallbacks for missing purl and license', () => {
    const snap = makeSnapshot([
      makeDep('pkg-bare', {
        purl: undefined,
        license: undefined,
        locked: undefined,
        requested: undefined,
      }),
    ]);

    const spdx = toSpdx(snap);
    expect(spdx.packages[0]?.downloadLocation).toBe('NOASSERTION');
    expect(spdx.packages[0]?.licenseConcluded).toBe('NOASSERTION');

    const cdx = toCycloneDX(snap);
    expect(cdx.components[0]?.purl).toBeUndefined();
    expect(cdx.components[0]?.licenses).toBeUndefined();
  });
});

describe('snapshot-diff.ts', () => {
  it('covers diffSnapshots with nullish transitions', () => {
    const oldSnap = makeSnapshot([makeDep('pkg', { locked: '1.0.0', latestStable: undefined })]);
    const newSnap = makeSnapshot([makeDep('pkg', { locked: undefined, latestStable: '2.0.0' })]);

    const diff = diffSnapshots(oldSnap, newSnap);
    expect(diff.changed.some((c) => c.field === 'locked')).toBe(true);
    expect(diff.changed.some((c) => c.field === 'latestStable')).toBe(true);
  });
});

describe('delivery/coordinator.ts', () => {
  it('covers un-claimable outbox and summary with critical findings', async () => {
    const store = new TechStackStore({ projectSlug: 'test-proj', dbPath: ':memory:' });
    const snap = makeSnapshot([makeDep('vuln-pkg')]);
    (snap as unknown as { findings: Finding[] }).findings = [
      {
        id: 'f1',
        dependencyId: 'dep-vuln-pkg',
        type: 'vulnerability',
        severity: 'critical',
        action: 'upgrade_patch',
        rationale: 'Critical CVE',
        confidence: 1,
        evidence: [],
      },
    ];
    store.saveSnapshot(snap);

    store.createOutbox('del-1', snap.id, 'sess-1');

    // Claim outbox fails CAS
    vi.spyOn(store, 'claimOutbox').mockReturnValueOnce(false);

    const res = await attemptDelivery('del-1', {
      store,
      deliverToSession: async () => true,
      isRunInProgress: () => false,
    });
    expect(res.delivered).toBe(false);
    vi.restoreAllMocks();

    // Now reset to pending and let attemptDelivery deliver with summary
    (store as any).stmt("UPDATE outbox SET status = 'pending' WHERE delivery_id = ?").run('del-1');
    let deliveredSummary = '';
    const res2 = await attemptDelivery('del-1', {
      store,
      deliverToSession: async (_s, _r, summary) => {
        deliveredSummary = summary;
        return true;
      },
      isRunInProgress: () => false,
    });
    expect(res2.delivered).toBe(true);
    expect(deliveredSummary).toContain('Critical CVE');
  });
});

describe('service/finding-factory.ts', () => {
  it('covers createFindingForStatus for yanked, update safe and breaking, and default', () => {
    expect(createFindingForStatus('d1', 'yanked').severity).toBe('high');
    expect(createFindingForStatus('d2', 'update_available_safe').severity).toBe('info');
    expect(createFindingForStatus('d3', 'update_available_breaking').severity).toBe('low');
    expect(createFindingForStatus('d4', 'custom_unknown').type).toBe('investigate');
  });

  it('covers computeDependencyFingerprint with requested fallback and unknown fallback', () => {
    const d1 = [makeDep('p1', { locked: undefined, requested: '^1.0.0' })];
    const d2 = [makeDep('p2', { locked: undefined, requested: undefined })];
    expect(computeDependencyFingerprint(d1)).toBeDefined();
    expect(computeDependencyFingerprint(d2)).toBeDefined();
  });
});

describe('service/inventory-phase.ts and research-phase.ts', () => {
  it('covers inventory phase AbortError and workspace unsupported coverage', async () => {
    const store = new TechStackStore({ projectSlug: 'test-proj', dbPath: ':memory:' });
    const ac = new AbortController();
    const discoveryModule = await import('../src/discovery/workspace.js');
    vi.spyOn(discoveryModule, 'discoverWorkspaces').mockResolvedValueOnce([
      { id: 'w1', ecosystem: 'npm', relativeRoot: '', manifests: ['package.json'] } as never,
      {
        id: 'w2',
        ecosystem: 'npm',
        relativeRoot: 'pkg2',
        manifests: ['package.json'],
      } as never,
    ]);
    const npmModule = await import('../src/adapters/npm.js');
    vi.spyOn(npmModule.npmAdapter, 'inventory').mockImplementationOnce(async () => {
      ac.abort();
      return [];
    });

    await expect(
      runInventoryPhase(store, 'proj-1', process.cwd(), { signal: ac.signal }),
    ).rejects.toThrow('TechStack job cancelled');

    vi.restoreAllMocks();
  });

  it('covers research phase researcher exception and 0 findings', async () => {
    const snap = makeSnapshot([makeDep('dep-breaking', { status: 'update_available_breaking' })]);

    // 1. Researcher throws
    const res1 = await runResearchPhase(snap, {
      researcher: {
        research: async () => {
          throw new Error('Research crash');
        },
      },
    });
    expect(res1).toEqual({ ...snap, researchOutcome: 'failed' });

    // 2. Researcher returns empty array
    const res2 = await runResearchPhase(snap, {
      researcher: {
        research: async () => [],
      },
    });
    expect(res2).toEqual({ ...snap, researchOutcome: 'completed' });

    // 3. Researcher returns findings
    const mockFinding: Finding = {
      id: 'f-res',
      dependencyId: snap.dependencies[0]!.id,
      type: 'upgrade',
      severity: 'info',
      action: 'upgrade_minor',
      confidence: 0.9,
      evidence: [],
      rationale: 'research passed',
    };
    const res3 = await runResearchPhase(snap, {
      researcher: {
        research: async () => [mockFinding],
      },
    });
    expect(res3.findings).toHaveLength(1);
  });
});

describe('service/techstack-engine.ts', () => {
  it('triggers researcher onProgress callback during engine analyze', async () => {
    const store = new TechStackStore({ projectSlug: 'test-proj', dbPath: ':memory:' });
    const engine = new TechStackEngine(store);

    // Mock inventory & enrich
    vi.spyOn(engine, 'inventory').mockResolvedValue(
      makeSnapshot([makeDep('pkg', { status: 'update_available_breaking' })]),
    );
    vi.spyOn(engine, 'enrich').mockImplementation(async (s) => s);

    let progressCalled = false;
    await engine.analyze('proj-1', {
      targetRoot: '/fake/root',
      online: true,
      researcher: {
        research: async (_c, opts) => {
          opts?.onProgress?.(1, 1);
          progressCalled = true;
          return [];
        },
      },
    });
    expect(progressCalled).toBe(true);
  });
});

describe('store/sqlite.ts and store/schema.ts', () => {
  it('covers schema version upgrade in applySchema', () => {
    const store = new TechStackStore({ projectSlug: 'test-proj', dbPath: ':memory:' });
    // Reset version to 0
    (store as any).stmt('UPDATE techstack_schema_version SET version = 0').run();
    // Re-run applySchema
    applySchema((store as any).db);
    const row = (store as any).stmt('SELECT version FROM techstack_schema_version').get() as {
      version: number;
    };
    expect(row.version).toBeGreaterThan(0);
  });

  it('handles corrupted JSON in snapshots and research_cache', () => {
    const store = new TechStackStore({ projectSlug: 'test-proj', dbPath: ':memory:' });
    (store as any)
      .stmt(
        'INSERT INTO snapshots (id, project_id, target_root, fingerprint, created_at, raw_json) VALUES (?, ?, ?, ?, ?, ?)',
      )
      .run('corrupt-snap', 'p1', '/root', 'fp', new Date().toISOString(), '{ corrupt json');

    expect(store.getSnapshotById('corrupt-snap')).toBeUndefined();

    (store as any)
      .stmt(
        'INSERT INTO research_cache (cache_key, findings_json, created_at, expires_at) VALUES (?, ?, ?, ?)',
      )
      .run(
        'corrupt-cache',
        '{ corrupt json',
        new Date().toISOString(),
        new Date(Date.now() + 10000).toISOString(),
      );

    expect(store.getCachedResearch('corrupt-cache')).toBeNull();
  });
});

describe('policy/rulebook.ts', () => {
  it('covers validateRulebook validation errors for selector, deprecates, packageManager, advisorHints', () => {
    const errors = validateRulebook({
      name: 'test-rules',
      preferred: [
        {
          selector: {} as any, // selector without fields
          context: 'use this',
          deprecates: {} as any, // deprecates without fields
        },
      ],
      packageManager: 'not-an-object' as any,
      advisorHints: 123 as any,
    });

    expect(
      errors.some((e) => e.includes('must set at least one of name/namePattern/ecosystem')),
    ).toBe(true);
    expect(errors.some((e) => e.includes('deprecates must be a valid selector'))).toBe(true);
    expect(errors.some((e) => e.includes('packageManager must be an object'))).toBe(true);
    expect(errors.some((e) => e.includes('advisorHints must be a string'))).toBe(true);

    // Oversized advisorHints
    const errors2 = validateRulebook({
      name: 'test-rules',
      advisorHints: 'A'.repeat(9000),
    });
    expect(errors2.some((e) => e.includes('exceeds the 8192-byte limit'))).toBe(true);
  });
});

describe('policy/resolver.ts', () => {
  it('covers satisfiesRange comparators and fallbacks', () => {
    expect(satisfiesRange('2.0.0', { kind: 'comparator', op: '>', version: '1.0.0' })).toBe(true);
    expect(satisfiesRange('1.0.0', { kind: 'comparator', op: '=', version: '1.0.0' })).toBe(true);
    expect(satisfiesRange('1.0.0', { kind: 'comparator', op: '!=' as any, version: '1.0.0' })).toBe(
      false,
    );
    expect(satisfiesRange('1.0.0', { kind: 'unknown' as any } as never)).toBe(false);
  });
});

describe('policy/status.ts', () => {
  it('covers isBreakingUpgrade and classifyStatus edge cases', () => {
    // classifyStatus with major upgrade
    const depMajor = makeDep('pkg-major', { locked: '1.0.0', requested: '>=1.0.0' });
    expect(classifyStatus(depMajor, { latestStable: '2.0.0' })).toBe('update_available_breaking');

    // classifyStatus with minor upgrade
    const depMinor = makeDep('pkg-minor', { locked: '1.0.0', requested: '>=1.0.0' });
    expect(classifyStatus(depMinor, { latestStable: '1.1.0' })).toBe('update_available_safe');

    // locked > latestStable
    const depAhead = makeDep('pkg-ahead', { locked: '2.0.0', requested: '^1.0.0' });
    expect(classifyStatus(depAhead, { latestStable: '1.0.0' })).toBe('current');

    // local_path and git_dependency holdover
    const depLocal = makeDep('pkg-local', { status: 'local_path' });
    expect(classifyStatus(depLocal)).toBe('local_path');

    // privateOrUnresolvedStatus and failedLookupStatus helpers
    const priv = privateOrUnresolvedStatus('my-registry', 'detail');
    expect(priv.privateOrUnresolved).toBe(true);

    const failed = failedLookupStatus('my-registry', 'detail');
    expect(failed.lookupFailed).toBe(true);
  });
});

describe('policy/license.ts', () => {
  it('evaluates gpl and unknown licenses', () => {
    const gpl = assessLicense('GPL-3.0');
    expect(gpl.category).toBe('strong_copyleft');
    expect(gpl.isCopyleft).toBe(true);

    const unk = assessLicense('MyCompany-Proprietary-Custom');
    expect(unk.category).toBe('unknown');

    expect(createLicenseFinding('dep-1', 'pkg-1', 'GPL-3.0')).toBeDefined();
  });
});

describe('policy/misalignment.ts', () => {
  it('covers workspace misalignment edge cases', () => {
    // 1. Single workspace or empty deps
    expect(detectWorkspaceMisalignments([], [])).toEqual([]);

    // 2. Dep without duplicate across workspaces
    const ws1 = {
      id: 'ws-1',
      ecosystem: 'npm',
      relativeRoot: '',
      manifests: [],
    } as unknown as Workspace;
    const ws2: Workspace = {
      id: 'ws-2',
      ecosystem: 'npm',
      relativeRoot: 'packages/sub',
      manifests: [],
    } as unknown as Workspace;
    const deps = [
      makeDep('unique-pkg', { workspaceId: 'ws-1' }),
      makeDep('same-ver-pkg', { workspaceId: 'ws-1', locked: '1.0.0' }),
      makeDep('same-ver-pkg', { workspaceId: 'ws-2', locked: '1.0.0' }),
    ];
    expect(detectWorkspaceMisalignments(deps, [ws1, ws2])).toEqual([]);

    // 3. Unknown workspace id fallback
    const depsDiff = [
      makeDep('diff-pkg', { id: 'd1', workspaceId: 'unknown-ws-1', locked: '1.0.0' }),
      makeDep('diff-pkg', { id: 'd2', workspaceId: 'unknown-ws-2', locked: '2.0.0' }),
    ];
    const findings = detectWorkspaceMisalignments(depsDiff, [ws1, ws2]);
    expect(findings.length).toBe(2);
  });
});

describe('adapters/paths.ts and parse-utils.ts', () => {
  it('covers workspaceRoot with empty relativeRoot', () => {
    const root = workspaceRoot(
      { id: 'w', ecosystem: 'npm', relativeRoot: '', manifests: [] } as unknown as Workspace,
      {},
    );
    expect(root).toBeDefined();
  });

  it('covers stripInlineComment with escaped quotes and comments', async () => {
    const res = stripInlineComment('key = "escaped \\" quote" # comment');
    expect(res).toBe('key = "escaped \\" quote"');
    expect(stripInlineComment('plain # comment')).toBe('plain');
    expect(stripInlineComment("key = 'single quote' # comment")).toBe("key = 'single quote'");

    const { parseTomlKeyValue, parseXmlAttributes, xmlTagValue } = await import(
      '../src/adapters/parse-utils.js'
    );
    expect(parseTomlKeyValue('invalid line without equals')).toBeUndefined();
    expect(parseTomlKeyValue('"quoted-key" = "value"')).toEqual({
      key: 'quoted-key',
      value: '"value"',
    });
    expect(parseTomlKeyValue("'single-key' = 'value'")).toEqual({
      key: 'single-key',
      value: "'value'",
    });
    expect(parseTomlKeyValue('plain_key = 123')).toEqual({ key: 'plain_key', value: '123' });

    const attrs = parseXmlAttributes('<tag id="1" name=\'test\' />');
    expect(attrs.get('id')).toBe('1');
    expect(attrs.get('name')).toBe('test');

    expect(xmlTagValue('<item>hello</item>', 'item')).toBe('hello');
    expect(xmlTagValue('<empty />', 'missing')).toBeUndefined();
  });
});

describe('registry/purl.ts', () => {
  it('constructs and parses PURL with qualifiers and subpaths', () => {
    const purl = buildPurl({
      type: 'npm',
      name: 'mypkg',
      version: '1.0.0',
      qualifiers: new Map([['arch', 'x64']]),
      subpath: 'dist/index.js',
    });
    expect(purl).toContain('?arch=x64#dist%2Findex.js');

    const parsed = parsePurl(purl);
    expect(parsed?.subpath).toBe('dist/index.js');
    expect(parsed?.qualifiers?.get('arch')).toBe('x64');

    expect(constructPurl('npm', 'test-pkg', '1.0.0')).toBe('pkg:npm/test-pkg@1.0.0');
  });
});
