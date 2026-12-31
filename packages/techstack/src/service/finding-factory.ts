import { createHash } from 'node:crypto';
import type { OsvAdvisory } from '../advisory/osv.js';
import type { DependencyObservation, Finding } from '../types.js';

export function computeDependencyFingerprint(
  dependencies: readonly DependencyObservation[],
): string {
  const parts = dependencies
    .map((d) =>
      JSON.stringify([
        d.workspaceId,
        d.ecosystem,
        d.name,
        d.manifestKey,
        d.scope,
        d.direct,
        d.sourceType,
        d.requested,
        d.locked,
        d.installed,
        d.purl,
        d.parentIds,
      ]),
    )
    .sort();
  return `ts-v2-${createHash('sha256').update(JSON.stringify(parts)).digest('hex')}`;
}

const SEVERITY_ORDER = ['critical', 'high', 'medium', 'low', 'info'] as const;
const MAX_LISTED_ADVISORIES = 5;

/** One hole often has two records: a rated GHSA and an unrated GO, PYSEC or RUSTSEC one. */
function sameHole(a: OsvAdvisory, b: OsvAdvisory): boolean {
  const ids = new Set([a.id, ...a.aliases]);
  return [b.id, ...b.aliases].some((id) => ids.has(id));
}

/** A vulnerability finding that names its advisories and carries the worst severity. */
export function createVulnerabilityFinding(
  dependencyId: string,
  advisories: readonly OsvAdvisory[],
): Finding {
  const base = createFindingForStatus(dependencyId, 'vulnerable');
  if (advisories.length === 0) return base;
  const worstFirst = [...advisories].sort(
    (a, b) => SEVERITY_ORDER.indexOf(a.severity) - SEVERITY_ORDER.indexOf(b.severity),
  );
  // 'info' is what an advisory without a rating gets, not a harmless one: it counts as `base`,
  // unless another record of the same hole has the rating.
  const rated = advisories.filter((advisory) => advisory.severity !== 'info');
  const unknown = advisories.some(
    (advisory) => advisory.severity === 'info' && !rated.some((other) => sameHole(advisory, other)),
  );
  const worst = [
    ...rated.map((advisory) => advisory.severity),
    ...(unknown ? [base.severity] : []),
  ].sort((a, b) => SEVERITY_ORDER.indexOf(a) - SEVERITY_ORDER.indexOf(b))[0];
  const listed = worstFirst.slice(0, MAX_LISTED_ADVISORIES).map((advisory) => {
    const summary = advisory.summary.replace(/\s+/g, ' ').trim();
    const short =
      summary.length > 120
        ? `${summary
            .slice(0, 119)
            .replace(/[\uD800-\uDBFF]$/, '')
            .trimEnd()}…`
        : summary;
    return `${advisory.id} (${advisory.severity === 'info' ? 'unrated' : advisory.severity}): ${short}`;
  });
  const more = advisories.length - listed.length;
  if (more > 0) listed.push(`and ${more} more`);
  return {
    ...base,
    severity: worst ?? base.severity,
    rationale: `${advisories.length} known security ${advisories.length === 1 ? 'advisory' : 'advisories'}: ${listed.join('; ')}`,
  };
}

/** One finding for all packages whose advisories could not be looked up. */
export function createAdvisoryGapFinding(
  dependencyIds: readonly [string, ...string[]],
  reason: string,
): Finding {
  return {
    id: 'finding-advisory-lookup-failed',
    dependencyId: dependencyIds[0],
    type: 'investigate',
    severity: 'medium',
    action: 'investigate',
    confidence: 1,
    rationale: `Security advisories could not be checked for ${dependencyIds.length} ${dependencyIds.length === 1 ? 'package' : 'packages'}: ${reason}`,
    evidence: [],
  };
}

export function createFindingForStatus(dependencyId: string, status: string): Finding {
  const common = { dependencyId, confidence: 1, evidence: [] as const };
  switch (status) {
    case 'vulnerable':
      return {
        ...common,
        id: `finding-${dependencyId}-vuln`,
        type: 'vulnerability',
        severity: 'high',
        action: 'investigate',
        rationale: 'Known security advisory found for this package',
      };
    case 'deprecated':
      return {
        ...common,
        id: `finding-${dependencyId}-dep`,
        type: 'deprecated',
        severity: 'medium',
        action: 'replace',
        rationale: 'Package is deprecated in the registry',
      };
    case 'yanked':
      return {
        ...common,
        id: `finding-${dependencyId}-yank`,
        type: 'deprecated',
        severity: 'high',
        action: 'replace',
        rationale: 'Package version has been yanked from the registry',
      };
    case 'update_available_safe':
      return {
        ...common,
        id: `finding-${dependencyId}-update`,
        type: 'upgrade',
        severity: 'info',
        action: 'upgrade_minor',
        rationale: 'A newer compatible version is available',
      };
    case 'update_available_breaking':
      return {
        ...common,
        id: `finding-${dependencyId}-major`,
        type: 'upgrade',
        severity: 'low',
        action: 'upgrade_major',
        rationale: 'A newer version is available that may require breaking changes',
      };
    default:
      return {
        ...common,
        confidence: 0.5,
        id: `finding-${dependencyId}-investigate`,
        type: 'investigate',
        severity: 'info',
        action: 'investigate',
        rationale: `Package status is "${status}" — may need investigation`,
      };
  }
}
