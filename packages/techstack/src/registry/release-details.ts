import { compareVersions } from '../policy/status.js';
import { requestWithRetry } from './http-fetch.js';
import { type PublishedRelease, type RegistryEntry, readReleases } from './releases.js';

export function mavenPath(name: string) {
  if (!/^[\w-]+(?:\.[\w-]+)*:[\w-]+(?:\.[\w-]+)*$/.test(name))
    throw new Error('Invalid Maven coordinate');
  const split = name.indexOf(':');
  return `${name.slice(0, split).replaceAll('.', '/')}/${name.slice(split + 1)}`;
}
export function mavenReleases(xml: string) {
  return [
    ...xml.replace(/<!--[\s\S]*?-->/g, '').matchAll(/<version>\s*(\d+\.\d+\.\d+)\s*<\/version>/g),
  ]
    .map((m) => ({ version: String(m[1]), requires: { java: 'unknown' } }))
    .sort((a, b) => compareVersions(a.version, b.version));
}
const MAVEN_PREVIEW =
  /[.-](?:alpha|beta|b|rc|cr|m|milestone|snapshot|preview|pre|dev|ea)(?:[.-]?\d|$)/i;
/**
 * The highest release with a plain version. Undefined when a higher one has a qualifier
 * (`33.8.0-jre`, `6.2.0.Final`): the comparison cannot rank those, and an older plain
 * release given as the latest made outdated packages look current.
 */
export function mavenLatest(xml: string): string | undefined {
  let best: string | undefined;
  const qualified: string[] = [];
  for (const [, version = ''] of xml
    .replace(/<!--[\s\S]*?-->/g, '')
    .matchAll(/<version>\s*(\d[^<\s]*)\s*<\/version>/g)) {
    // A date as a version (`20030203.000550`) is older than the numbered releases.
    if (/^\d{8}/.test(version) || MAVEN_PREVIEW.test(version)) continue;
    if (!/^\d+(?:\.\d+)*$/.test(version)) qualified.push(version);
    else if (!best || compareVersions(version, best) > 0) best = version;
  }
  for (const version of qualified) {
    const number = /^\d+(?:\.\d+)*/.exec(version)?.[0] ?? '';
    if (!best || compareVersions(number, best) > 0) return undefined;
  }
  return best;
}
export function hexVersions(rows: unknown) {
  return Array.isArray(rows)
    ? rows.flatMap((row) =>
        row && !row.retirement && typeof row.version === 'string' ? [row.version] : [],
      )
    : [];
}
function record(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object';
}

/** Resolve only plausible fixes, with fixed registry origins, never URLs supplied by a package. */
export async function releaseDetails(
  eco: string,
  name: string,
  entry: RegistryEntry,
  floor: string,
  signal?: AbortSignal,
): Promise<readonly PublishedRelease[]> {
  const releases = entry.releases ?? [];
  if (!['maven', 'gradle', 'dotnet', 'go', 'elixir'].includes(eco)) return releases;
  const get = async (hostname: string, path: string) => {
    const response = await requestWithRetry({
      hostname,
      path,
      signal,
      maxAttempts: 2,
      timeoutMs: 8000,
    });
    if (response.statusCode !== 200) throw new Error('Release metadata unavailable');
    return response.body;
  };
  const result: PublishedRelease[] = [];
  try {
    const module = name.replace(/[A-Z]/g, (c) => `!${c.toLowerCase()}`);
    const versions =
      eco === 'go'
        ? (await get('proxy.golang.org', `/${module}/@v/list`)).split(/\s+/)
        : (entry.listed ?? releases.map((r) => r.version));
    const eligible = versions
      .filter((v) => /^v?\d+\.\d+\.\d+$/.test(v) && compareVersions(v, floor) >= 0)
      .sort(compareVersions);
    for (const version of eligible.slice(0, 8)) {
      signal?.throwIfAborted();
      if (eco === 'go') {
        const mod = await get('proxy.golang.org', `/${module}/@v/${version}.mod`);
        const go = /^go\s+([\d.]+)/m.exec(mod)?.[1];
        if (go && !/^retract\b/m.test(mod)) result.push({ version, requires: { go: `>=${go}` } });
      } else if (eco === 'dotnet') {
        const id = encodeURIComponent(name.toLowerCase());
        const leaf: unknown = JSON.parse(
          await get('api.nuget.org', `/v3/registration5-gz-semver2/${id}/${version}.json`),
        );
        if (!record(leaf) || leaf.listed !== true) continue;
        const spec = await get('api.nuget.org', `/v3-flatcontainer/${id}/${version}/${id}.nuspec`);
        const frameworks = [...spec.matchAll(/<group\s+targetFramework="([^"]+)"/g)].map((m) =>
          String(m[1]),
        );
        result.push({ version, frameworks });
      } else if (eco === 'elixir') {
        const data: unknown = JSON.parse(
          await get('hex.pm', `/api/packages/${encodeURIComponent(name)}/releases/${version}`),
        );
        if (record(data) && data.version === version)
          result.push(...readReleases('elixir', name, { releases: [data] }));
      } else {
        const pom = (
          await get(
            'repo.maven.apache.org',
            `/maven2/${mavenPath(name)}/${version}/${name.split(':')[1]}-${version}.pom`,
          )
        ).replace(/<!--[\s\S]*?-->/g, '');
        const java =
          /<(maven\.compiler\.(?:release|target)|java\.version)>\s*(?:1\.)?(\d+)\s*<\/\1>/.exec(
            pom,
          )?.[2];
        if (java) result.push({ version, requires: { java: `>=${java}` } });
      }
    }
  } catch {
    signal?.throwIfAborted(); /* Incomplete candidates cannot justify an upgrade. */
  }
  return result;
}
