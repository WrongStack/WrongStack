import { type LanguagePackageToolOutput, languagePackageTool } from '@wrongstack/tools';
import { describe, expect, it, vi } from 'vitest';
import {
  applyPlan,
  generateUpgradePlan,
  type PackageOperation,
  toLanguagePackageInput,
} from '../src/remediation.js';
import type { DependencyObservation, Snapshot } from '../src/types.js';

const dependency = (change: Partial<DependencyObservation> = {}): DependencyObservation => ({
  id: 'd',
  workspaceId: 'w',
  ecosystem: 'npm',
  name: 'pkg',
  direct: true,
  sourceType: 'registry',
  scope: 'runtime',
  status: 'update_available_safe',
  requested: '^1.0.0',
  locked: '1.0.0',
  latestStable: '1.1.0',
  evidence: [],
  ...change,
});

function plan(
  change: Partial<DependencyObservation> = {},
  action: 'upgrade_minor' | 'replace' = 'upgrade_minor',
) {
  const row = dependency(change);
  const snapshot: Snapshot = {
    id: 's',
    projectId: 'p',
    targetRoot: '/none',
    fingerprint: 'f',
    createdAt: '2026-01-01',
    adapterVersion: '1',
    coverage: 'full',
    workspaces: [],
    dependencies: [row],
    findings: [
      {
        id: 'f',
        dependencyId: row.id,
        type: 'upgrade',
        severity: 'info',
        action,
        confidence: 1,
        rationale: 'r',
        evidence: [],
      },
    ],
  };
  return generateUpgradePlan(snapshot);
}

/** What the package tool is asked to do for the only item of the plan. */
async function requested(change: Partial<DependencyObservation>) {
  const operations: PackageOperation[] = [];
  await applyPlan(plan(change), {
    dryRun: false,
    approve: () => true,
    execute: async (operation) => {
      operations.push(operation);
    },
  });
  return operations.map((operation) => toLanguagePackageInput(operation));
}

describe('plan items a client can apply', () => {
  it('marks an upgrade the package tool can run', () => {
    for (const ecosystem of ['npm', 'rust', 'go', 'php', 'dotnet'] as const)
      expect(plan({ ecosystem }).items[0]?.executable, ecosystem).toBe(true);
  });

  // `pip install` changes the active Python and leaves the project's files as they are.
  it('leaves a Python upgrade to a person and never runs it', async () => {
    const item = plan({ ecosystem: 'python', requested: '==1.0.0' }).items[0];
    expect(item).toMatchObject({
      action: 'upgrade_minor',
      targetVersion: '1.1.0',
      executable: false,
    });
    expect(item?.rationale).toMatch(/requirements\.txt or pyproject\.toml/);
    expect(await requested({ ecosystem: 'python' })).toEqual([]);
  });

  it('leaves an exact Cargo version to a person, because cargo add would loosen it', () => {
    expect(plan({ ecosystem: 'rust', requested: '=1.0.0' }).items[0]).toMatchObject({
      action: 'upgrade_minor',
      executable: false,
      rationale: expect.stringContaining('Cargo.toml'),
    });
  });

  it('does not mark what needs a person', () => {
    expect(plan({ ecosystem: 'ruby' }).items[0]?.executable).toBe(false);
    expect(plan({}, 'replace').items[0]?.executable).toBe(false);
    expect(plan({ policyBlock: 'Pin' }).items[0]).toMatchObject({
      action: 'investigate',
      executable: false,
    });
  });
});

describe('manifest section of an applied upgrade', () => {
  it('stays the section the dependency is declared in', async () => {
    expect(await requested({ ecosystem: 'rust', scope: 'development' })).toMatchObject([
      { operation: 'add', names: ['pkg@1.1.0'], scope: 'development' },
    ]);
    expect(await requested({ scope: 'optional' })).toMatchObject([{ scope: 'optional' }]);
    expect((await requested({ scope: 'runtime' }))[0]).not.toHaveProperty('scope');
  });

  it('shows the same section in the suggested command', () => {
    const command = (
      ecosystem: DependencyObservation['ecosystem'],
      scope: DependencyObservation['scope'],
    ) => plan({ ecosystem, scope }).items[0]?.suggestedCommand;
    expect(command('rust', 'development')).toBe('cargo add --dev pkg@1.1.0');
    expect(command('php', 'development')).toBe('composer require --dev pkg:1.1.0');
    expect(command('npm', 'development')).toBe('npm install --save-dev pkg@1.1.0');
    expect(command('npm', 'optional')).toBe('npm install --save-optional pkg@1.1.0');
    expect(command('python', 'development')).toBeUndefined();
    expect(command('rust', 'runtime')).toBe('cargo add pkg@1.1.0');
  });

  it('leaves a build dependency to a person: the package tool cannot name that section', () => {
    expect(plan({ ecosystem: 'rust', scope: 'build' }).items[0]).toMatchObject({
      action: 'investigate',
      suggestedCommand: undefined,
    });
  });
});

describe('result of an applied item', () => {
  const apply = async (detail: string) =>
    (
      await applyPlan(plan(), {
        dryRun: false,
        approve: () => true,
        execute: async () => ({ detail }),
      })
    ).items[0];

  const text = (status: LanguagePackageToolOutput['status']) =>
    languagePackageTool.serialize?.(
      {
        status,
        mutations: [],
        vulnerabilities: [],
        outdated: [],
        manifestsChanged: [],
        lockfilesChanged: [],
        output: 'npm error E404',
      },
      { operation: 'add' },
    ) ?? '';

  // language_package reports a failed run in its output and does not throw.
  it.each(['failed', 'unavailable', 'cancelled', 'timed_out'] as const)(
    'is failed when the package tool says %s',
    async (status) => {
      const detail = text(status);
      expect(await apply(detail)).toMatchObject({ status: 'failed', detail });
      // The tool executor puts this note before an output it stored in a file.
      const stored = `[full tool output: 90000 bytes at /x.log; read it]\n${detail}`;
      expect((await apply(stored))?.status).toBe('failed');
    },
  );

  it('is applied otherwise', async () => {
    expect((await apply(text('passed')))?.status).toBe('applied');
    expect((await apply('installed; exit status=failed is only text here'))?.status).toBe(
      'applied',
    );
  });

  it('rejects action="none" in toLanguagePackageInput and skips it in applyPlan', async () => {
    expect(() =>
      toLanguagePackageInput({
        ecosystem: 'npm',
        workspaceId: 'root',
        dependencyName: 'lodash',
        action: 'none',
      }),
    ).toThrow(/manual package choice/);

    const execute = vi.fn(async () => ({ detail: 'status=passed' }));
    const res = await applyPlan(
      {
        snapshotId: 'snap-none',
        generatedAt: '2026-01-01T00:00:00.000Z',
        items: [
          {
            dependencyName: 'lodash',
            ecosystem: 'npm',
            workspaceId: 'root',
            currentVersion: '4.17.21',
            targetVersion: undefined,
            action: 'none',
            severity: 'info',
            rationale: 'no action',
            breakingRisk: undefined,
            suggestedCommand: undefined,
          },
        ],
        summary: {
          total: 1,
          patch: 0,
          minor: 0,
          major: 0,
          replace: 0,
          remove: 0,
          investigate: 0,
        },
        warning: 'read-only',
      },
      { dryRun: false, approve: () => true, execute },
    );
    expect(execute).not.toHaveBeenCalled();
    expect(res.items[0]?.status).toBe('skipped');
  });
});
