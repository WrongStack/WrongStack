import { normalizePypiName, parsePurlEcosystem } from '../registry/purl.js';
import type { DependencyObservation } from '../types.js';
import { parseRange, satisfiesRange } from './resolver.js';
import { compareVersions } from './status.js';

const stable = /^v?\d+\.\d+\.\d+$/;
const ecosystemNames: Record<string, string> = {
  npm: 'npm',
  python: 'PyPI',
  rust: 'crates.io',
  dotnet: 'NuGet',
  php: 'Packagist',
  go: 'Go',
  dart: 'Pub',
  ruby: 'RubyGems',
  elixir: 'Hex',
  maven: 'Maven',
  swift: 'SwiftURL',
  cpp: 'ConanCenter',
};
function record(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object';
}

/** Only consume the closing event of the interval containing this exact installed release.
 * Unknown ranges, open intervals and multiple disjoint tracks require human review. */
export function fixedThreshold(purl: string, affected: unknown): string | undefined {
  const pkg = parsePurlEcosystem(purl);
  if (!pkg?.version || !stable.test(pkg.version) || !Array.isArray(affected)) return;
  const canonical = (name: string) =>
    pkg.ecosystem === 'maven'
      ? name.replace('/', ':')
      : pkg.ecosystem === 'python'
        ? normalizePypiName(name)
        : pkg.ecosystem === 'dotnet'
          ? name.toLowerCase()
          : name;
  const matches = affected.filter(
    (item) =>
      record(item) &&
      record(item.package) &&
      item.package.ecosystem === ecosystemNames[pkg.ecosystem] &&
      typeof item.package.name === 'string' &&
      canonical(item.package.name) === canonical(pkg.name),
  );
  if (matches.length !== 1) return;
  const ranges: unknown = matches[0].ranges;
  if (!Array.isArray(ranges) || ranges.length !== 1) return;
  const range: unknown = ranges[0];
  if (
    !record(range) ||
    (range.type !== 'SEMVER' && range.type !== 'ECOSYSTEM') ||
    !Array.isArray(range.events) ||
    range.events.length !== 2
  )
    return;
  const [start, end] = range.events;
  if (
    !record(start) ||
    !record(end) ||
    typeof start.introduced !== 'string' ||
    typeof end.fixed !== 'string' ||
    !stable.test(end.fixed)
  )
    return;
  if (
    start.introduced !== '0' &&
    (!stable.test(start.introduced) || compareVersions(pkg.version, start.introduced) < 0)
  )
    return;
  return compareVersions(end.fixed, pkg.version) > 0 ? end.fixed : undefined;
}

/** A correction is bounded by the manifest, not by whatever a registry calls latest. */
export function selectCorrection(
  dep: DependencyObservation,
  fixes: readonly (string | undefined)[],
  releases: readonly string[],
): string | undefined {
  const current = dep.locked ?? dep.installed;
  if (
    !current ||
    !stable.test(current) ||
    !fixes.length ||
    !dep.requested ||
    dep.sourceType !== 'registry' ||
    dep.manifestKey
  )
    return;
  let floor = current;
  for (const fix of fixes) {
    if (!fix || !stable.test(fix)) return;
    if (compareVersions(fix, floor) > 0) floor = fix;
  }
  // Bundler and Mix write `>= 7.0`; the parser takes the operator and version as one token.
  let spec = dep.requested.trim().replace(/([<>=])\s+(?=\d)/g, '$1');
  if (dep.ecosystem === 'rust' && /^\d/.test(spec)) spec = `^${spec}`;
  if (dep.ecosystem === 'python' || dep.ecosystem === 'rust') spec = spec.replaceAll(',', ' ');
  if (dep.ecosystem === 'go' && stable.test(spec)) spec = `>=${spec.replace(/^v/, '')}`;
  if (dep.ecosystem === 'ruby' || dep.ecosystem === 'elixir')
    spec = spec
      .replace(/~>\s*(\d+\.\d+\.\d+)(?=[\s,]|$)/g, '~$1')
      .replace(/~>\s*(\d+)\.(\d+)(?=[\s,]|$)/g, '^$1.$2.0')
      .replaceAll(' and ', ' ')
      .replaceAll(' or ', ' || ')
      .replaceAll(',', ' ');
  if (['maven', 'gradle', 'dotnet'].includes(dep.ecosystem)) {
    const bounds = /^\[([\d.]+),\s*([\d.]+)\)$/.exec(spec);
    if (!bounds) return;
    spec = `>=${bounds[1]} <${bounds[2]}`;
  }
  try {
    const range = parseRange(spec);
    let best: string | undefined;
    for (const version of releases) {
      if (
        !stable.test(version) ||
        compareVersions(version, current) <= 0 ||
        compareVersions(version, floor) < 0
      )
        continue;
      const normalized = version.replace(/^v/, '');
      if (
        normalized.split('.')[0] !== current.replace(/^v/, '').split('.')[0] ||
        !satisfiesRange(normalized, range)
      )
        continue;
      if (!best || compareVersions(version, best) < 0) best = version;
    }
    return best;
  } catch {
    return undefined;
  }
}
