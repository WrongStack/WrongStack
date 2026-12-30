/**
 * TechStack — Remediation planning.
 *
 * Generates dry-run upgrade plans from a snapshot's findings. NEVER mutates
 * dependency files — the plan is read-only output that the user must
 * explicitly approve before any `language_package` or `install` tool runs.
 *
 * @see docs/archive/specs/techstack-sdd.md §2 (R25), §9
 */

import { toErrorMessage } from '@wrongstack/core/utils/error';
import type { LanguagePackageInput, LanguageProfileId } from '@wrongstack/tools';
import { loadRulebook } from './policy/rulebook.js';
import { compareVersions } from './policy/status.js';
import { policyDigest } from './service/policy-phase.js';
import type { DependencyObservation, Finding, Snapshot } from './types.js';

export interface UpgradePlanItem {
  readonly parentIds?: readonly string[];
  readonly dependencyName: string;
  readonly ecosystem: string;
  readonly workspaceId: string;
  readonly currentVersion: string | undefined;
  readonly targetVersion: string | undefined;
  readonly action: Finding['action'];
  readonly severity: Finding['severity'];
  readonly rationale: string;
  readonly breakingRisk: string | undefined;
  /** Command suggestion (informational only — never auto-executed). */
  readonly suggestedCommand: string | undefined;
  /** Manifest section, where it is not the runtime one: the upgrade has to stay in it. */
  readonly scope?: 'development' | 'optional';
  /** Whether `language_package` can run the item; clients offer Apply only for these. */
  readonly executable?: boolean;
}

export interface UpgradePlan {
  readonly policyDigest?: string;
  readonly snapshotId: string;
  readonly generatedAt: string;
  readonly items: readonly UpgradePlanItem[];
  readonly summary: {
    readonly total: number;
    readonly patch: number;
    readonly minor: number;
    readonly major: number;
    readonly replace: number;
    readonly remove: number;
    readonly investigate: number;
  };
  readonly warning: string;
}

export interface PackageOperation {
  readonly ecosystem: string;
  readonly workspaceId: string;
  readonly dependencyName: string;
  readonly action: UpgradePlanItem['action'];
  readonly targetVersion?: string | undefined;
  readonly scope?: UpgradePlanItem['scope'];
}

const LANGUAGE_BY_ECOSYSTEM: Readonly<Partial<Record<string, LanguageProfileId>>> = {
  python: 'python',
  rust: 'rust',
  go: 'go',
  php: 'php',
  dotnet: 'csharp',
};

const EXECUTABLE_ECOSYSTEMS = new Set(['npm', ...Object.keys(LANGUAGE_BY_ECOSYSTEM)]);

function versionedPackageName(operation: {
  ecosystem: string;
  dependencyName: string;
  targetVersion?: string | undefined;
}): string {
  const version = operation.targetVersion;
  if (!version) return operation.dependencyName;
  switch (operation.ecosystem) {
    case 'python':
      return `${operation.dependencyName}==${version}`;
    case 'php':
      return `${operation.dependencyName}:${version}`;
    default:
      return `${operation.dependencyName}@${version}`;
  }
}

/** Convert a remediation item into the structured safe package-tool input. */
export function toLanguagePackageInput(
  operation: PackageOperation,
  workspace?: string,
): LanguagePackageInput {
  if (
    operation.action === 'replace' ||
    operation.action === 'investigate' ||
    operation.action === 'none'
  ) {
    throw new Error(`${operation.action} requires a manual package choice`);
  }
  if (!EXECUTABLE_ECOSYSTEMS.has(operation.ecosystem)) {
    throw new Error(`Automated remediation is not supported for ${operation.ecosystem}`);
  }
  const language = LANGUAGE_BY_ECOSYSTEM[operation.ecosystem];
  const base = {
    ...(workspace ? { workspace } : {}),
    ...(language ? { language } : {}),
    allowScripts: false,
  };
  if (operation.action === 'remove') {
    if (operation.ecosystem === 'go') {
      return { ...base, operation: 'add', names: [`${operation.dependencyName}@none`] };
    }
    return { ...base, operation: 'remove', names: [operation.dependencyName] };
  }
  return {
    ...base,
    operation: 'add',
    names: [versionedPackageName(operation)],
    ...(operation.scope ? { scope: operation.scope } : {}),
  };
}

/** Why a person has to write the new version, where the package tool would not or not as declared. */
function manualEdit(dep: DependencyObservation): string | undefined {
  if (dep.ecosystem === 'python')
    return 'Write the version in requirements.txt or pyproject.toml: pip changes only the active Python';
  if (dep.ecosystem === 'rust' && /^\s*=/.test(dep.requested ?? ''))
    return 'Write the exact version in Cargo.toml: cargo add would allow newer ones';
  return undefined;
}

function isExecutable(dep: DependencyObservation, action: Finding['action']): boolean {
  if (dep.ecosystem === 'python' || !EXECUTABLE_ECOSYSTEMS.has(dep.ecosystem)) return false;
  return action === 'remove' || (action.startsWith('upgrade_') && !manualEdit(dep));
}

/**
 * `language_package` reports a run that failed in its output and does not throw. A long
 * output is stored in a file, and the note that says so then comes before the status line.
 */
const FAILED_OPERATION =
  /^(?:\[full tool output: [^\n]*\n)?status=(?:failed|unavailable|cancelled|timed_out)\b/;

export type PackageOperationExecutor = (
  operation: PackageOperation,
) => Promise<{ readonly detail?: string | undefined } | void>;

export interface ApplyPlanOptions {
  /** Trusted host root, never a path supplied by a reviewed plan. */
  readonly projectRoot?: string | undefined;
  /** Defaults to true. Set false only after explicit user approval. */
  readonly dryRun?: boolean | undefined;
  /** Permission gate evaluated independently for every plan item. */
  readonly approve?:
    | ((item: UpgradePlanItem, index: number) => boolean | Promise<boolean>)
    | undefined;
  /** Structured language-package executor; shell command strings are never run here. */
  readonly execute?: PackageOperationExecutor | undefined;
  readonly signal?: AbortSignal | undefined;
}

export interface ApplyPlanResult {
  readonly dryRun: boolean;
  readonly items: ReadonlyArray<{
    readonly dependencyName: string;
    readonly status: 'planned' | 'skipped' | 'applied' | 'failed';
    readonly detail?: string | undefined;
  }>;
}

/**
 * Suggest a package-manager command for a given ecosystem + action.
 * This is purely informational — the actual execution goes through the
 * permission-gated `language_package` tool.
 */
function suggestCommand(
  ecosystem: string,
  name: string,
  action: Finding['action'],
  targetVersion?: string,
  scope?: UpgradePlanItem['scope'],
): string | undefined {
  if (action === 'replace' || action === 'investigate' || action === 'none') {
    return undefined;
  }
  // Python has none: pip leaves the project's files as they are.
  // Mirror the executable path's requested version without inventing
  // `@latest`/`:latest` when no target is known. Dotnet translates its
  // structured `name@version` input to `name --version version`.
  const specifier = versionedPackageName({ ecosystem, dependencyName: name, targetVersion });
  const dev = scope === 'development' ? '--dev ' : '';
  switch (ecosystem) {
    case 'npm':
      if (action === 'remove') return `npm uninstall ${name}`;
      return `npm install ${scope ? `--save-${dev ? 'dev' : 'optional'} ` : ''}${specifier}`;
    case 'rust':
      if (action === 'remove') return `cargo remove ${name}`;
      return `cargo add ${dev}${specifier}`;
    case 'go':
      if (action === 'remove') return `go get ${name}@none`;
      return `go get ${specifier}`;
    case 'php':
      if (action === 'remove') return `composer remove ${name}`;
      return `composer require ${dev}${specifier}`;
    case 'dotnet':
      if (action === 'remove') return `dotnet remove package ${name}`;
      return targetVersion
        ? `dotnet add package ${name} --version ${targetVersion}`
        : `dotnet add package ${name}`;
    default:
      return undefined;
  }
}

function planFinding(
  finding: Finding,
  dep: DependencyObservation,
  target: string | undefined,
  invalidPolicy: boolean,
  parents: readonly string[],
): Finding {
  const manual = (reason: string): Finding => ({
    ...finding,
    action: 'investigate',
    rationale: `${finding.rationale}; ${reason}`,
  });
  if (invalidPolicy || dep.policyBlock) return manual(dep.policyBlock ?? 'Invalid project policy');
  if (!dep.direct && dep.parentIds?.length)
    return manual(`Review parent dependencies: ${parents.join(', ')}`);
  if (
    !dep.direct ||
    dep.sourceType !== 'registry' ||
    dep.manifestKey ||
    // The package tool has no option for this section and would add a runtime dependency.
    dep.scope === 'build' ||
    dep.ecosystem === 'cpp' ||
    dep.ecosystem === 'swift'
  )
    return manual('Review the parent or original manifest declaration');
  if (
    dep.advisory === 'affected' &&
    (finding.type === 'vulnerability' || finding.action.startsWith('upgrade_'))
  ) {
    if (!dep.correctiveVersion)
      return manual('No compatible published fix verified for every advisory');
    finding = {
      ...finding,
      action: 'upgrade_patch',
      rationale: `${finding.rationale}; compatible correction ${dep.correctiveVersion}`,
    };
  }
  if (!finding.action.startsWith('upgrade_')) return finding;
  const current = dep.locked ?? dep.installed;
  const stable = /^v?\d+\.\d+\.\d+$/;
  if (
    !target ||
    !current ||
    !stable.test(current) ||
    !stable.test(target) ||
    compareVersions(current, target) >= 0
  )
    return manual('No verified newer target');
  const [major, minor] = current.replace(/^v/, '').split('.');
  const [nextMajor, nextMinor] = target.replace(/^v/, '').split('.');
  const action =
    major !== nextMajor ? 'upgrade_major' : minor !== nextMinor ? 'upgrade_minor' : 'upgrade_patch';
  const edit = manualEdit(dep);
  return {
    ...finding,
    action,
    ...(edit ? { rationale: `${finding.rationale}; ${edit}` } : {}),
    ...(action === 'upgrade_major' || dep.status === 'update_available_breaking'
      ? { breakingRisk: finding.breakingRisk ?? 'Check compatibility before upgrading' }
      : {}),
  };
}

/**
 * Generate a dry-run upgrade plan from a snapshot.
 *
 * This function is **read-only** — it never touches manifests, lockfiles,
 * or the filesystem. It only reads the snapshot's findings and produces
 * a structured plan the user can review.
 *
 * @param snapshot The enriched snapshot to plan from.
 * @returns A structured upgrade plan.
 */
export function generateUpgradePlan(snapshot: Snapshot): UpgradePlan {
  const findings = snapshot.findings as readonly Finding[];
  const severityOrder = new Map([
    ['critical', 0],
    ['high', 1],
    ['medium', 2],
    ['low', 3],
    ['info', 4],
  ]);
  const actionRank = new Map<Finding['action'], number>([
    ['remove', 6],
    ['replace', 5],
    ['investigate', 4],
    ['upgrade_major', 3],
    ['upgrade_minor', 2],
    ['upgrade_patch', 1],
    ['none', 0],
  ]);
  const byDepId = new Map<string, { item: UpgradePlanItem; rationales: string[] }>();

  const index = new Map(snapshot.dependencies.map((dep) => [dep.id, dep]));
  for (const original of findings) {
    if (
      original.action === 'none' ||
      original.origin === 'research' ||
      original.id.startsWith('research-')
    )
      continue;
    const dep = index.get(original.dependencyId);
    if (!dep) continue;
    const candidateTargetVersion =
      dep.correctiveVersion ?? dep.resolvable ?? dep.wanted ?? dep.latestStable;
    const parents: string[] = [];
    const queue = [...(dep.parentIds ?? [])];
    const visited = new Set([dep.id]);
    for (const id of queue) {
      if (visited.has(id)) continue;
      visited.add(id);
      const parent = index.get(id);
      if (!parent || parent.workspaceId !== dep.workspaceId || parent.ecosystem !== dep.ecosystem)
        continue;
      parents.push(
        `${parent.name}@${parent.locked ?? parent.installed ?? '?'}${parent.direct ? ' (direct)' : ''}`,
      );
      if (!parent.direct) for (const ancestor of parent.parentIds ?? []) queue.push(ancestor);
    }
    for (const fix of dep.parentCorrections ?? []) {
      const parent = index.get(fix.parentId);
      if (
        parent &&
        !parent.policyBlock &&
        snapshot.policy?.state !== 'malformed' &&
        parent.workspaceId === dep.workspaceId &&
        parent.ecosystem === dep.ecosystem &&
        dep.parentIds?.includes(parent.id)
      )
        parents.push(
          `${parent.name}@${fix.parentVersion} pins ${dep.name}@${fix.childVersion} (${fix.resolution?.state === 'verified' ? `native ${fix.resolution.manager ?? 'npm'} verified ${fix.resolution.copies.length} copies across ${fix.resolution.packages} packages` : fix.resolution?.state === 'other-versions' ? `other versions remain: ${fix.resolution.copies.join(', ')}` : `published edge only; ${fix.resolution?.state ?? 're-resolve and check other paths'}`})`,
        );
    }
    const finding = planFinding(
      original,
      dep,
      candidateTargetVersion,
      snapshot.policy?.state === 'malformed',
      parents.length ? parents : (dep.parentIds ?? []),
    );
    const isUpgradeAction = (act: Finding['action']): boolean =>
      act === 'upgrade_patch' || act === 'upgrade_minor' || act === 'upgrade_major';
    const targetVersion = isUpgradeAction(finding.action) ? candidateTargetVersion : undefined;
    const existing = byDepId.get(dep.id);
    const scope = dep.scope === 'development' || dep.scope === 'optional' ? dep.scope : undefined;

    if (!existing) {
      const item: UpgradePlanItem = {
        ...(dep.parentIds?.length ? { parentIds: dep.parentIds } : {}),
        dependencyName: dep.name,
        ecosystem: dep.ecosystem,
        workspaceId: dep.workspaceId,
        currentVersion: dep.locked ?? dep.installed ?? dep.requested,
        targetVersion,
        action: finding.action,
        severity: finding.severity,
        rationale: finding.rationale,
        breakingRisk: finding.breakingRisk,
        suggestedCommand: suggestCommand(
          dep.ecosystem,
          dep.name,
          finding.action,
          targetVersion,
          scope,
        ),
        ...(scope ? { scope } : {}),
        executable: isExecutable(dep, finding.action),
      };
      byDepId.set(dep.id, { item, rationales: finding.rationale.split('; ') });
      continue;
    }

    const prevItem = existing.item;
    const nextSeverity =
      (severityOrder.get(finding.severity) ?? 5) < (severityOrder.get(prevItem.severity) ?? 5)
        ? finding.severity
        : prevItem.severity;
    const nextAction =
      (actionRank.get(finding.action) ?? 0) > (actionRank.get(prevItem.action) ?? 0)
        ? finding.action
        : prevItem.action;
    const nextTargetVersion = isUpgradeAction(nextAction) ? candidateTargetVersion : undefined;
    // Two findings of one package often end with the same reason.
    for (const reason of finding.rationale.split('; ')) {
      if (!existing.rationales.includes(reason)) existing.rationales.push(reason);
    }
    existing.item = {
      ...prevItem,
      targetVersion: nextTargetVersion,
      action: nextAction,
      severity: nextSeverity,
      rationale: existing.rationales.join('; '),
      breakingRisk: prevItem.breakingRisk || finding.breakingRisk,
      suggestedCommand: suggestCommand(
        dep.ecosystem,
        dep.name,
        nextAction,
        nextTargetVersion,
        scope,
      ),
      executable: isExecutable(dep, nextAction),
    };
  }

  const items: UpgradePlanItem[] = [...byDepId.values()].map((entry) => entry.item);

  // Sort by severity (critical first, then high, medium, low, info)
  items.sort((a, b) => {
    const sa = severityOrder.get(a.severity) ?? 5;
    const sb = severityOrder.get(b.severity) ?? 5;
    return sa - sb;
  });

  const summary = {
    total: items.length,
    patch: items.filter((i) => i.action === 'upgrade_patch').length,
    minor: items.filter((i) => i.action === 'upgrade_minor').length,
    major: items.filter((i) => i.action === 'upgrade_major').length,
    replace: items.filter((i) => i.action === 'replace').length,
    remove: items.filter((i) => i.action === 'remove').length,
    investigate: items.filter((i) => i.action === 'investigate').length,
  };

  return {
    snapshotId: snapshot.id,
    ...(snapshot.policy?.digest ? { policyDigest: snapshot.policy.digest } : {}),
    generatedAt: new Date().toISOString(),
    items,
    summary,
    warning:
      'This plan is read-only. No dependency files will be modified unless you explicitly approve and execute each item.',
  };
}

/**
 * Render an upgrade plan as Markdown for the report endpoint or CLI display.
 */
export function renderPlanMarkdown(plan: UpgradePlan): string {
  const lines: string[] = [
    '# TechStack Remediation Plan',
    '',
    `**Generated:** ${plan.generatedAt}`,
    `**Snapshot:** ${plan.snapshotId}`,
    `**Total items:** ${plan.summary.total}`,
    '',
    `> ⚠️ ${plan.warning}`,
    '',
  ];

  if (plan.items.length === 0) {
    lines.push('_No remediation actions identified — check analysis coverage._');
    return lines.join('\n');
  }

  // Summary table
  lines.push('## Summary', '');
  lines.push('| Action | Count |');
  lines.push('|---|---|');
  lines.push(`| Patch upgrade | ${plan.summary.patch} |`);
  lines.push(`| Minor upgrade | ${plan.summary.minor} |`);
  lines.push(`| Major upgrade | ${plan.summary.major} |`);
  lines.push(`| Replace | ${plan.summary.replace} |`);
  lines.push(`| Remove | ${plan.summary.remove} |`);
  lines.push(`| Investigate | ${plan.summary.investigate} |`);
  lines.push('');

  // Detail items
  lines.push('## Items', '');
  for (const item of plan.items) {
    const icon =
      item.severity === 'critical'
        ? '🔴'
        : item.severity === 'high'
          ? '🟠'
          : item.severity === 'medium'
            ? '🟡'
            : item.severity === 'low'
              ? '🔵'
              : 'ℹ️';

    lines.push(`### ${icon} ${item.dependencyName} (${item.ecosystem})`, '');
    lines.push(`- **Action:** ${item.action}`);
    lines.push(`- **Current:** ${item.currentVersion ?? 'unknown'}`);
    lines.push(`- **Target:** ${item.targetVersion ?? 'not established'}`);
    lines.push(`- **Severity:** ${item.severity}`);
    lines.push(`- **Rationale:** ${item.rationale}`);
    if (item.breakingRisk) lines.push(`- **Breaking risk:** ${item.breakingRisk}`);
    if (item.suggestedCommand) {
      lines.push(`- **Suggested command:** \`${item.suggestedCommand}\``);
    }
    lines.push('');
  }

  return lines.join('\n');
}

/**
 * Apply explicitly approved remediation items through a structured,
 * permission-gated package executor. The safe default is a dry run.
 */
export async function applyPlan(
  plan: UpgradePlan,
  options: ApplyPlanOptions = {},
): Promise<ApplyPlanResult> {
  const dryRun = options.dryRun !== false;
  const execute = options.execute;
  if (!dryRun && !execute) throw new Error('An execute strategy is required when dryRun is false');
  const results: ApplyPlanResult['items'][number][] = [];
  for (const [index, item] of plan.items.entries()) {
    if (options.signal?.aborted) throw new DOMException('Remediation cancelled', 'AbortError');
    if (dryRun) {
      results.push({ dependencyName: item.dependencyName, status: 'planned' });
      continue;
    }
    if (
      item.action === 'investigate' ||
      item.action === 'replace' ||
      item.action === 'none' ||
      item.executable === false
    ) {
      results.push({
        dependencyName: item.dependencyName,
        status: 'skipped',
        detail: 'Manual review required',
      });
      continue;
    }
    const approved = options.approve ? await options.approve(item, index) : false;
    // Approval may be asynchronous (for example, a prompt can remain open
    // while the caller cancels). Re-check cancellation at the side-effect
    // boundary so an approval that arrives after cancellation cannot start an
    // install/remove operation.
    if (options.signal?.aborted) throw new DOMException('Remediation cancelled', 'AbortError');
    if (!approved) {
      results.push({
        dependencyName: item.dependencyName,
        status: 'skipped',
        detail: 'Not approved',
      });
      continue;
    }
    if (options.projectRoot || plan.policyDigest) {
      const current = options.projectRoot ? await loadRulebook(options.projectRoot) : undefined;
      if (options.signal?.aborted) throw new DOMException('Remediation cancelled', 'AbortError');
      const same =
        current?.kind === 'loaded'
          ? policyDigest(current.rulebook) === plan.policyDigest
          : current?.kind === 'absent' && !plan.policyDigest;
      if (!same) {
        results.push({
          dependencyName: item.dependencyName,
          status: 'skipped',
          detail: 'Project policy changed or unavailable; reanalyze before applying',
        });
        continue;
      }
    }
    try {
      if (!execute) throw new Error('An execute strategy is required when dryRun is false');
      const response = await execute({
        ecosystem: item.ecosystem,
        workspaceId: item.workspaceId,
        dependencyName: item.dependencyName,
        action: item.action,
        ...(item.targetVersion ? { targetVersion: item.targetVersion } : {}),
        ...(item.scope ? { scope: item.scope } : {}),
      });
      results.push({
        dependencyName: item.dependencyName,
        status: FAILED_OPERATION.test(response?.detail ?? '') ? 'failed' : 'applied',
        ...(response?.detail ? { detail: response.detail } : {}),
      });
    } catch (error) {
      results.push({
        dependencyName: item.dependencyName,
        status: 'failed',
        detail: toErrorMessage(error),
      });
    }
  }
  return { dryRun, items: results };
}
