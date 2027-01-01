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
 * OSV lists one record per release line. Unknown ranges, an open interval around the release and
 * a later line in the same major (the fix could be affected again) require human review. */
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
  const lines = matches.map(affectedLine);
  let fixed: string | undefined;
  for (const line of lines) {
    if (!line) return;
    const startsAfter = compareVersions(line.introduced, pkg.version) > 0;
    const endsBefore = !!line.fixed && compareVersions(line.fixed, pkg.version) <= 0;
    if (!startsAfter && !endsBefore) {
      if (fixed || !line.fixed || !stable.test(line.fixed)) return;
      fixed = line.fixed;
    } else if (startsAfter && major(line.introduced) === major(pkg.version)) return;
  }
  return fixed;
}

const major = (version: string) => version.replace(/^v/, '').split('.')[0];
const release = /^v?\d+\.\d+\.\d+(?:-[\w.-]+)?$/;

/** The one interval of an OSV `affected` record; undefined when it is not that simple. */
function affectedLine(item: Record<string, unknown>) {
  const range: unknown =
    Array.isArray(item.ranges) && item.ranges.length === 1 ? item.ranges[0] : undefined;
  if (
    !record(range) ||
    (range.type !== 'SEMVER' && range.type !== 'ECOSYSTEM') ||
    !Array.isArray(range.events) ||
    range.events.length > 2
  )
    return;
  const [start, end]: unknown[] = range.events;
  if (!record(start) || typeof start.introduced !== 'string') return;
  if (start.introduced !== '0' && !release.test(start.introduced)) return;
  if (end === undefined) return { introduced: start.introduced };
  if (!record(end) || typeof end.fixed !== 'string' || !release.test(end.fixed)) return;
  return { introduced: start.introduced, fixed: end.fixed };
}

/** A correction is bounded by the manifest, not by whatever a registry calls latest. One exact
 * version there names no compatible range: the release line it belongs to is the bound. */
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
  if (/^={0,3}\s*v?\d+\.\d+\.\d+$/.test(spec)) spec = spec.replace(/^[=\s]*v?/, '^');
  else if (dep.ecosystem === 'ruby' || dep.ecosystem === 'elixir')
    spec = spec
      .replace(/~>\s*(\d+\.\d+\.\d+)(?=[\s,]|$)/g, '~$1')
      .replace(
        /~>\s*(\d+)\.(\d+)(?=[\s,]|$)/g,
        (_m, maj: string, min: string) => `>=${maj}.${min}.0 <${Number(maj) + 1}.0.0`,
      )
      .replaceAll(' and ', ' ')
      .replaceAll(' or ', ' || ')
      .replaceAll(',', ' ');
  if (!spec.startsWith('^') && ['maven', 'gradle', 'dotnet'].includes(dep.ecosystem)) {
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
