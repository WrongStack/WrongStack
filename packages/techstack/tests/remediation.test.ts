import { describe, expect, it } from 'vitest';
import {
  generateUpgradePlan,
  renderPlanMarkdown,
  toLanguagePackageInput,
} from '../src/remediation.js';
import type { DependencyObservation, Finding, Snapshot } from '../src/types.js';

const DEPS: readonly DependencyObservation[] = [
  {
    id: 'dep-1',
    workspaceId: 'ws-1',
    ecosystem: 'npm',
    name: 'express',
    sourceType: 'registry',
    direct: true,
    scope: 'runtime',
    locked: '4.18.2',
    latestStable: '4.19.0',
    status: 'update_available_safe',
    evidence: [],
  },
  {
    id: 'dep-2',
    workspaceId: 'ws-1',
    ecosystem: 'npm',
    name: 'lodash',
    sourceType: 'registry',
    direct: true,
    scope: 'runtime',
    locked: '4.17.20',
    latestStable: '4.17.21',
    status: 'current',
    evidence: [],
  },
  {
    id: 'dep-3',
    workspaceId: 'ws-1',
    ecosystem: 'npm',
    name: 'old-lib',
    sourceType: 'registry',
    direct: true,
    scope: 'runtime',
    locked: '1.0.0',
    latestStable: '3.0.0',
    status: 'update_available_breaking',
    evidence: [],
  },
  {
    id: 'dep-4',
    workspaceId: 'ws-1',
    ecosystem: 'python',
    name: 'requests',
    sourceType: 'registry',
    direct: true,
    scope: 'runtime',
    locked: '2.28.0',
    latestStable: '2.31.0',
    status: 'vulnerable',
    evidence: [],
  },
];

const FINDINGS: readonly Finding[] = [
  {
    id: 'f-1',
    dependencyId: 'dep-1',
    type: 'upgrade',
    severity: 'info',
    action: 'upgrade_minor',
    confidence: 1,
    rationale: 'A newer compatible version is available',
    evidence: [],
  },
  {
    id: 'f-2',
    dependencyId: 'dep-3',
    type: 'upgrade',
    severity: 'low',
    action: 'upgrade_major',
    confidence: 1,
    rationale: 'Major version available, may require breaking changes',
    breakingRisk: 'API changes in 3.x',
    evidence: [],
  },
  {
    id: 'f-3',
    dependencyId: 'dep-4',
    type: 'vulnerability',
    severity: 'high',
    action: 'upgrade_patch',
    confidence: 1,
    rationale: 'Security advisory: CVE-2023-1234',
    evidence: [],
  },
];

const SNAPSHOT: Snapshot = {
  id: 'snap-test',
  projectId: 'proj-1',
  targetRoot: '/tmp',
  fingerprint: 'ts-test',
  createdAt: '2026-07-16T12:00:00.000Z',
  adapterVersion: '0.1.0',
  coverage: 'full',
  workspaces: [],
  dependencies: DEPS,
  findings: FINDINGS,
};

describe('generateUpgradePlan', () => {
  it('includes only actionable findings (action !== none)', () => {
    const plan = generateUpgradePlan(SNAPSHOT);
    expect(plan.items).toHaveLength(3);
    expect(plan.items.every((i) => i.action !== 'none')).toBe(true);
  });

  it('sorts by severity (critical/high first)', () => {
    const plan = generateUpgradePlan(SNAPSHOT);
    expect(plan.items[0]?.severity).toBe('high');
    expect(plan.items[1]?.severity).toBe('low');
    expect(plan.items[2]?.severity).toBe('info');
  });

  it('populates version info correctly', () => {
    const plan = generateUpgradePlan(SNAPSHOT);
    const expressItem = plan.items.find((i) => i.dependencyName === 'express');
    expect(expressItem?.currentVersion).toBe('4.18.2');
    expect(expressItem?.targetVersion).toBe('4.19.0');
  });

  it('suggests correct commands per ecosystem', () => {
    const plan = generateUpgradePlan(SNAPSHOT);
    const npmItem = plan.items.find((i) => i.ecosystem === 'npm' && i.dependencyName === 'express');
    expect(npmItem?.suggestedCommand).toContain('npm install express');
    const pyItem = plan.items.find((i) => i.ecosystem === 'python');
    expect(pyItem?.suggestedCommand).toContain('pip install requests');
  });

  // pip joins a version with `==` (PEP 508); `requests@2.31.0` is npm syntax and
  // pip rejects it. The displayed command must carry the package token the
  // executable path builds, and must not invent a version when none is known.
  it('suggests pip-syntax commands that match the executable package token', () => {
    const plan = generateUpgradePlan(SNAPSHOT);
    const pyItem = plan.items.find((i) => i.ecosystem === 'python');
    expect(pyItem?.suggestedCommand).toBe('pip install requests==2.31.0');

    const structured = toLanguagePackageInput({
      ecosystem: 'python',
      workspaceId: 'ws-1',
      dependencyName: 'requests',
      action: 'upgrade_patch',
      targetVersion: '2.31.0',
    });
    const specifier = structured.names?.at(0) ?? '';
    expect(pyItem?.suggestedCommand?.split(/\s+/)).toContain(specifier);
  });

  it('suggests a versioned dotnet command using the CLI --version syntax', () => {
    const dependency: DependencyObservation = {
      ...DEPS[0]!,
      id: 'dep-dotnet',
      ecosystem: 'dotnet',
      name: 'Newtonsoft.Json',
      locked: '1.0.0',
      latestStable: '2.0.0',
    };
    const snapshot: Snapshot = {
      ...SNAPSHOT,
      dependencies: [dependency],
      findings: [{ ...FINDINGS[0]!, dependencyId: dependency.id }],
    };
    const item = generateUpgradePlan(snapshot).items[0];
    expect(item?.suggestedCommand).toBe('dotnet add package Newtonsoft.Json --version 2.0.0');
    expect(
      toLanguagePackageInput({
        ecosystem: 'dotnet',
        workspaceId: 'ws-1',
        dependencyName: dependency.name,
        action: 'upgrade_minor',
        targetVersion: '2.0.0',
      }).names,
    ).toEqual(['Newtonsoft.Json@2.0.0']);
  });

  it('does not invent latest specifiers when no target version is known', () => {
    for (const [ecosystem, name, prefix] of [
      ['npm', 'lodash', 'npm install'],
      ['rust', 'serde', 'cargo add'],
      ['go', 'example.com/module', 'go get'],
      ['php', 'monolog/monolog', 'composer require'],
      ['dotnet', 'Newtonsoft.Json', 'dotnet add package'],
      ['python', 'requests', 'pip install'],
    ] as const) {
      const dependency: DependencyObservation = {
        ...DEPS[0]!,
        id: `dep-${ecosystem}`,
        ecosystem,
        name,
        latestStable: undefined,
      };
      const snapshot: Snapshot = {
        ...SNAPSHOT,
        dependencies: [dependency],
        findings: [{ ...FINDINGS[0]!, dependencyId: dependency.id }],
      };
      const item = generateUpgradePlan(snapshot).items[0];
      const specifier = toLanguagePackageInput({
        ecosystem,
        workspaceId: 'ws-1',
        dependencyName: name,
        action: 'upgrade_minor',
      }).names?.[0];
      expect(specifier).toBe(name);
      expect(item?.suggestedCommand, prefix).toBeUndefined();
      expect(item?.action).toBe('investigate');
    }
  });

  it('summary counts match items', () => {
    const plan = generateUpgradePlan(SNAPSHOT);
    expect(plan.summary.total).toBe(3);
    expect(plan.summary.patch).toBe(0);
    expect(plan.summary.minor).toBe(2);
    expect(plan.summary.major).toBe(1);
    expect(plan.summary.replace).toBe(0);
    expect(plan.summary.remove).toBe(0);
  });

  it('includes the read-only warning', () => {
    const plan = generateUpgradePlan(SNAPSHOT);
    expect(plan.warning).toContain('read-only');
    expect(plan.warning).toContain('explicitly approve');
  });

  it('returns empty plan for clean snapshot and falls back to resolvable/wanted when latestStable is undefined', () => {
    const cleanSnapshot: Snapshot = { ...SNAPSHOT, findings: [] };
    const plan = generateUpgradePlan(cleanSnapshot);
    expect(plan.items).toHaveLength(0);
    expect(plan.summary.total).toBe(0);

    const fallbackDep: DependencyObservation = {
      ...DEPS[0]!,
      id: 'dep-resolvable',
      latestStable: undefined,
      resolvable: '4.18.3',
    };
    const fallbackPlan = generateUpgradePlan({
      ...SNAPSHOT,
      dependencies: [fallbackDep],
      findings: [{ ...FINDINGS[0]!, dependencyId: 'dep-resolvable' }],
    });
    expect(fallbackPlan.items[0]?.targetVersion).toBe('4.18.3');
  });
});

describe('renderPlanMarkdown', () => {
  it('renders a structured Markdown document', () => {
    const plan = generateUpgradePlan(SNAPSHOT);
    const md = renderPlanMarkdown(plan);
    expect(md).toContain('# TechStack Remediation Plan');
    expect(md).toContain('## Summary');
    expect(md).toContain('## Items');
    expect(md).toContain('express');
    expect(md).toContain('old-lib');
    expect(md).toContain('requests');
    expect(md).toContain('npm install express');
    expect(md).toContain('⚠️');
  });

  it('renders "no actions" for clean snapshot', () => {
    const cleanSnapshot: Snapshot = { ...SNAPSHOT, findings: [] };
    const plan = generateUpgradePlan(cleanSnapshot);
    const md = renderPlanMarkdown(plan);
    expect(md).toContain('No remediation actions identified');
  });
});
