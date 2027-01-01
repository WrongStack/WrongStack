import { parseRange, satisfiesRange } from '../policy/resolver.js';
import { compareVersions } from '../policy/status.js';

export type RuntimeVersions = Readonly<Record<string, string>>;
export interface PublishedRelease {
  readonly version: string;
  readonly requires?: RuntimeVersions;
  readonly dependencies?: Readonly<Record<string, string>>;
  readonly frameworks?: readonly string[];
}
export interface RegistryEntry {
  readonly listed?: string[];
  readonly releases?: readonly PublishedRelease[];
  readonly candidates?: readonly string[];
  readonly latestStable?: string | undefined;
  readonly license?: string | undefined;
  readonly deprecated?: boolean | undefined;
  readonly yanked?: boolean | undefined;
  readonly retrievedAt: string;
  readonly source: string;
}
export interface CatalogEvidence {
  /** Verified host observations for source-based Swift/C++ distributions. Keyed by dependency id. */
  readonly sourceAssessments?:
    | ReadonlyMap<
        string,
        {
          workspaceId: string;
          name: string;
          ecosystem: 'swift' | 'cpp';
          version: string;
          constraint: string;
          fixed: readonly string[];
          source: string;
          retrievedAt: string;
        }
      >
    | undefined;
  /** Exact target versions, not the scanning host's runtime. */
  readonly runtimes?: RuntimeVersions | undefined;
  /** Scoped by workspace then ecosystem:name. Entries must be published, listed releases. */
  readonly releaseCatalogs?:
    | ReadonlyMap<string, ReadonlyMap<string, readonly PublishedRelease[]>>
    | undefined;
}
function object(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}
function strings(value: unknown) {
  return Object.fromEntries(
    Object.entries(object(value)).filter(
      (pair): pair is [string, string] => typeof pair[1] === 'string',
    ),
  );
}
const stable = /^v?\d+\.\d+\.\d+$/;
export function compatible(
  release: PublishedRelease,
  runtimes: RuntimeVersions = {},
  targets: readonly string[] = [],
): boolean {
  if (!stable.test(release.version)) return false;
  if (
    release.frameworks &&
    (!targets.length || targets.some((t) => !release.frameworks?.includes(t)))
  )
    return false;
  for (const [key, range] of Object.entries(release.requires ?? {})) {
    const runtime = runtimes[key];
    if (!runtime || !/^\d+(?:\.\d+){0,2}$/.test(runtime)) return false;
    try {
      if (
        !satisfiesRange(
          runtime,
          parseRange(
            range
              .replaceAll(',', ' ')
              .replace(/([><=]+)\s+/g, '$1')
              .replaceAll(' and ', ' '),
          ),
        )
      )
        return false;
    } catch {
      return false;
    }
  }
  return true;
}

/** Normalize metadata before caching. Runtime decisions belong to the analysis, never the shared URL cache. */
export function readReleases(
  eco: string,
  name: string,
  data: Record<string, unknown>,
): PublishedRelease[] {
  const result: PublishedRelease[] = [];
  function add(
    version: unknown,
    raw: unknown,
    requirements: unknown = {},
    dependencies: unknown = {},
    frameworks?: readonly string[],
  ) {
    const row = object(raw);
    if (
      typeof version !== 'string' ||
      !stable.test(version) ||
      row.deprecated ||
      row.retracted ||
      row.isRetracted ||
      row.yanked ||
      row.retirement ||
      row.abandoned ||
      row.listed === false ||
      row.prerelease
    )
      return;
    const requires = strings(requirements);
    if (Object.keys(requires).length !== Object.keys(object(requirements)).length) return;
    result.push({
      version,
      requires,
      dependencies: strings(dependencies),
      ...(frameworks ? { frameworks } : {}),
    });
  }
  if (eco === 'npm')
    for (const [v, raw] of Object.entries(object(data.versions))) {
      const row = object(raw);
      if (
        !raw ||
        typeof raw !== 'object' ||
        row.peerDependencies ||
        row.os ||
        row.cpu ||
        row.bundleDependencies ||
        row.bundledDependencies
      )
        continue;
      const deps = strings(row.dependencies);
      for (const key of Object.keys(object(row.optionalDependencies))) delete deps[key];
      add(v, row, row.engines, deps);
    }
  if (eco === 'python')
    for (const [v, files] of Object.entries(object(data.releases)))
      if (Array.isArray(files))
        for (const file of files) {
          const row = object(file);
          if (file && typeof file === 'object')
            add(v, row, row.requires_python ? { python: row.requires_python } : {});
        }
  const packages = object(data.packages)[name];
  const versions =
    eco === 'php'
      ? packages
      : eco === 'elixir'
        ? data.releases
        : eco === 'ruby'
          ? data
          : data.versions;
  let previous: Record<string, unknown> = {};
  if (Array.isArray(versions))
    for (const raw of versions) {
      const row = object(raw);
      switch (eco) {
        case 'rust':
          add(row.num, row, row.rust_version ? { rust: `>=${row.rust_version}` } : {});
          break;
        case 'php': {
          if (data.minified && data.minified !== 'composer/2.0') continue;
          const expanded: Record<string, unknown> = data.minified ? { ...previous, ...row } : row;
          if (Array.isArray(row.__unset))
            for (const field of row.__unset) if (typeof field === 'string') delete expanded[field];
          previous = expanded;
          const req = object(expanded.require);
          add(row.version, expanded, req.php ? { php: req.php } : {}, req);
          break;
        }
        case 'dart': {
          const pub = object(row.pubspec);
          const { sdk, ...env } = object(pub.environment);
          if (pub.environment)
            add(row.version, row, sdk ? { ...env, dart: sdk } : env, pub.dependencies);
          break;
        }
        case 'ruby':
          if (row.platform === 'ruby')
            add(row.number, row, row.ruby_version ? { ruby: row.ruby_version } : {});
          break;
        case 'elixir': {
          const meta = object(row.meta);
          if (meta.elixir) add(row.version, row, { elixir: meta.elixir }, row.requirements);
          break;
        }
        case 'dotnet':
          if (typeof raw === 'string') add(raw, {}, {}, {}, []);
          break;
      }
    }
  return result.sort((a, b) => compareVersions(a.version, b.version));
}

export function releaseSummary(releases: readonly PublishedRelease[], source: string) {
  return {
    source,
    retrievedAt: new Date().toISOString(),
    latestStable: releases.at(-1)?.version,
    releases,
  };
}
