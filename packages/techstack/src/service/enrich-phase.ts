import { type OsvAdvisory, queryOsvBatch } from '../advisory/osv.js';
import { selectCorrection } from '../policy/correction.js';
import { createLicenseFinding } from '../policy/license.js';
import { detectWorkspaceMisalignments } from '../policy/misalignment.js';
import { classifyStatus, type RegistryStatusData } from '../policy/status.js';
import { forRegistryBatch } from '../registry/batch.js';
import {
  lookupRegistry,
  RegistryAuthError,
  type RegistryEntry,
  RegistryNotFoundError,
} from '../registry/client.js';
import { parsePurl } from '../registry/purl.js';
import type { DependencyObservation, EcosystemId, Evidence, Snapshot } from '../types.js';
import {
  createAdvisoryGapFinding,
  createFindingForStatus,
  createVulnerabilityFinding,
} from './finding-factory.js';

/** Ecosystems whose registry lookup carries no license data at all. */
const LICENSE_BLIND_ECOSYSTEMS: ReadonlySet<string> = new Set([
  'go',
  'golang',
  'dotnet',
  'nuget',
  'dart',
  'pub',
  'maven',
  'gradle',
]);

import { compareVersions } from '../policy/status.js';
import { releaseDetails } from '../registry/release-details.js';
import { type CatalogEvidence, compatible, type PublishedRelease } from '../registry/releases.js';
import { parentEvidence } from './release-evidence.js';
export interface EnrichOptions extends CatalogEvidence {
  readonly online?: boolean | undefined;
  readonly signal?: AbortSignal | undefined;
  readonly forceRegistryRefresh?: boolean | undefined;
}

export async function runEnrichPhase(
  snapshot: Snapshot,
  options: EnrichOptions = {},
): Promise<Snapshot> {
  if (options.online === false || options.signal?.aborted || !snapshot.dependencies.length)
    return snapshot;
  const grouped = new Map<EcosystemId, Map<string, DependencyObservation[]>>();
  const purls = new Set<string>();
  for (const dep of snapshot.dependencies) {
    if (
      !dep.purl ||
      dep.sourceType !== 'registry' ||
      (options.sourceAssessments?.has(dep.id) && dep.ecosystem === 'cpp')
    )
      continue;
    const group = grouped.get(dep.ecosystem) ?? new Map<string, DependencyObservation[]>();
    grouped.set(dep.ecosystem, group);
    const rows = group.get(dep.name) ?? [];
    rows.push(dep);
    group.set(dep.name, rows);
    const version = parsePurl(dep.purl)?.version;
    if (version && /^v?\d[\w.-]*(?:\+[\w.-]+)?$/.test(version) && !/(?:^|\.)x$/i.test(version))
      purls.add(dep.purl);
  }
  const enriched = new Map<string, DependencyObservation>();
  const findings = snapshot.findings.filter((f) => f.origin !== 'enrichment');
  const prior = findings.length;
  for (const row of snapshot.dependencies) {
    const info = options.sourceAssessments?.get(row.id);
    if (
      !info ||
      info.ecosystem !== row.ecosystem ||
      info.name !== row.name ||
      info.workspaceId !== row.workspaceId ||
      !info.fixed.length ||
      row.sourceType === 'path' ||
      (row.locked && row.locked !== info.version)
    )
      continue;
    const releases =
      options.releaseCatalogs?.get(row.workspaceId)?.get(`${row.ecosystem}:${row.name}`) ?? [];
    const candidates = releases
      .filter((r) => compatible(r, options.runtimes))
      .map((r) => r.version);
    const correctiveVersion = info.fixed.every((v) => compareVersions(v, info.version) > 0)
      ? selectCorrection(
          { ...row, sourceType: 'registry', requested: info.constraint, locked: info.version },
          info.fixed,
          candidates,
        )
      : undefined;
    const proof: Evidence = {
      kind: 'audit',
      source: info.source,
      retrievedAt: info.retrievedAt,
      detail: `Host observed ${info.version}`,
    };
    enriched.set(row.id, {
      ...row,
      advisory: 'affected',
      correctiveVersion,
      evidence: [...row.evidence, proof],
    });
    findings.push({
      ...createFindingForStatus(row.id, 'vulnerable'),
      action: 'investigate',
      evidence: [proof],
      rationale: `Source assessment for ${row.name}@${info.version}: ${correctiveVersion ? 'review ' + correctiveVersion : 'no verified target'}`,
    });
  }
  const unchecked: string[] = [];
  let uncheckedReason = '';
  const advisories = new Map<string, readonly OsvAdvisory[]>();
  const checked = new Map<string, Evidence>();
  const unique = [...purls];
  for (let offset = 0; offset < unique.length; offset += 500) {
    const chunk = unique.slice(offset, offset + 500);
    try {
      const result = await queryOsvBatch(chunk, { signal: options.signal });
      for (const purl of chunk) {
        const items = result.advisories.get(purl);
        if (items) {
          advisories.set(purl, items);
          checked.set(purl, result.evidence);
        }
      }
    } catch (error) {
      if (options.signal?.aborted) throw new DOMException('TechStack job cancelled', 'AbortError');
      uncheckedReason ||= error instanceof Error ? error.message : 'Lookup failed';
    }
  }
  const catalogs = new Map<string, readonly PublishedRelease[]>();
  const floors = new Map<string, string>();
  for (const row of snapshot.dependencies) {
    const fixes = advisories.get(row.purl ?? '')?.map((item) => item.fixed);
    if (fixes?.length && fixes.every((v): v is string => !!v)) {
      const floor = fixes.sort(compareVersions).at(-1);
      if (floor) floors.set(row.id, floor);
    }
  }
  for (const [ecosystem, group] of grouped) {
    const outcomes = new Map<
      string,
      { registryStatus: RegistryStatusData; registryEntry: RegistryEntry | undefined }
    >();
    await forRegistryBatch([...group.keys()], async (name) => {
      if (options.signal?.aborted) throw new DOMException('TechStack job cancelled', 'AbortError');
      let registryEntry: RegistryEntry | undefined;
      let registryStatus: RegistryStatusData | undefined;
      try {
        registryEntry = await lookupRegistry(ecosystem, name, {
          signal: options.signal,
          force: options.forceRegistryRefresh,
          strictErrors: true,
        });
        registryStatus = registryEntry
          ? {
              latestStable: registryEntry.latestStable,
              deprecated: registryEntry.deprecated,
              yanked: registryEntry.yanked,
              evidence: [
                {
                  kind: 'registry',
                  source: registryEntry.source,
                  retrievedAt: registryEntry.retrievedAt,
                  detail: `latestStable: ${registryEntry.latestStable ?? 'N/A'}, license: ${registryEntry.license ?? 'N/A'}`,
                },
              ],
            }
          : { privateOrUnresolved: true };
      } catch (error) {
        if (options.signal?.aborted) {
          throw new DOMException('TechStack job cancelled', 'AbortError');
        }
        const unresolved =
          error instanceof RegistryNotFoundError || error instanceof RegistryAuthError;
        registryStatus = unresolved
          ? {
              privateOrUnresolved: true,
              evidence: [
                {
                  kind: 'registry',
                  source: `${ecosystem} registry for ${name}`,
                  retrievedAt: new Date().toISOString(),
                  detail: error.message,
                },
              ],
            }
          : {
              lookupFailed: true,
              evidence: [
                {
                  kind: 'registry',
                  source: `${ecosystem} registry for ${name}`,
                  retrievedAt: new Date().toISOString(),
                  detail: error instanceof Error ? error.message : 'Registry lookup failed',
                },
              ],
            };
      }
      const rows = group.get(name) ?? [];
      // Details are bounded per floor. One lookup from the lowest floor spent that bound on
      // the oldest workspace's release line and left the others without a fix.
      const details = new Map<string, readonly PublishedRelease[]>();
      const wanted = new Set(rows.flatMap((row) => floors.get(row.id) ?? []));
      if (registryEntry)
        for (const floor of [...wanted].sort(compareVersions))
          details.set(
            floor,
            await releaseDetails(ecosystem, name, registryEntry, floor, options.signal),
          );
      const [lowest = registryEntry?.releases] = details.values();
      for (const row of rows) {
        const source =
          options.releaseCatalogs?.get(row.workspaceId)?.get(`${ecosystem}:${name}`) ??
          details.get(floors.get(row.id) ?? '') ??
          lowest;
        if (source)
          catalogs.set(
            row.id,
            source.filter((release) => compatible(release, options.runtimes, row.frameworks)),
          );
      }
      outcomes.set(name, { registryStatus, registryEntry });
    });
    for (const [name, dependencies] of group) {
      const outcome = outcomes.get(name);
      if (!outcome) continue;
      const { registryStatus, registryEntry } = outcome;
      for (const dependency of dependencies) {
        const purl = dependency.purl ?? '';
        const items = advisories.get(purl);
        const proof = checked.get(purl);
        const advisory = items?.length
          ? 'affected'
          : proof
            ? 'clear'
            : purls.has(purl)
              ? 'failed'
              : 'unchecked';
        if (advisory === 'failed') unchecked.push(dependency.id);
        const status = classifyStatus({ ...dependency, status: 'unknown' }, registryStatus, {
          hasAdvisory: advisory === 'affected',
        });
        const evidence: Evidence[] = [
          ...dependency.evidence.filter((e) => e.kind !== 'registry' && e.kind !== 'osv'),
          ...(registryStatus?.evidence ?? []),
          ...(proof ? [proof] : []),
        ];
        const license = dependency.license ?? registryEntry?.license;
        enriched.set(dependency.id, {
          ...dependency,
          latestStable: registryEntry?.latestStable ?? dependency.latestStable,
          license,
          deprecated: registryEntry?.deprecated ?? dependency.deprecated,
          yanked: registryEntry?.yanked ?? dependency.yanked,
          status,
          advisory,
          correctiveVersion:
            items?.length && !registryEntry?.deprecated && !registryEntry?.yanked
              ? selectCorrection(
                  dependency,
                  items.map((item) => item.fixed),
                  catalogs.get(dependency.id)?.map((r) => r.version) ??
                    registryEntry?.candidates ??
                    [],
                )
              : undefined,
          registryOutcome: registryEntry
            ? 'available'
            : registryStatus.privateOrUnresolved
              ? 'unresolved'
              : 'failed',
          evidence,
        });
        if (items?.length)
          findings.push({
            ...createVulnerabilityFinding(dependency.id, items),
            evidence: proof ? [proof] : [],
          });
        // Nobody upgrades a transitive package by itself: only a defect in it is a finding.
        const currency = classifyStatus(
          { ...dependency, status: 'unknown' },
          { ...registryStatus, deprecated: false, yanked: false },
        );
        if (registryStatus.deprecated)
          findings.push(createFindingForStatus(dependency.id, 'deprecated'));
        if (registryStatus.yanked) findings.push(createFindingForStatus(dependency.id, 'yanked'));
        if (
          dependency.direct &&
          currency !== 'current' &&
          (currency !== 'unknown' ||
            (!items?.length && !registryStatus.deprecated && !registryStatus.yanked))
        )
          findings.push({
            ...createFindingForStatus(dependency.id, currency),
            evidence: registryStatus.evidence ?? [],
          });
        // A registry that never publishes licenses says nothing about the
        // package's license; "No license declared" at confidence 1.0 was
        // raised for every Go, NuGet and pub dependency.
        const licenseFinding =
          license === undefined && (!registryEntry || LICENSE_BLIND_ECOSYSTEMS.has(ecosystem))
            ? null
            : createLicenseFinding(dependency.id, dependency.name, license);
        if (licenseFinding) findings.push(licenseFinding);
      }
    }
  }
  const [firstUnchecked, ...otherUnchecked] = unchecked;
  if (firstUnchecked !== undefined)
    findings.push(
      createAdvisoryGapFinding(
        [firstUnchecked, ...otherUnchecked],
        uncheckedReason || 'Missing result',
      ),
    );
  const enrichedDeps = snapshot.dependencies.map(
    (dependency) => enriched.get(dependency.id) ?? dependency,
  );
  // A lockfile may hold several versions of a transitive package; only declared ones can be aligned.
  const misalignmentFindings = detectWorkspaceMisalignments(
    enrichedDeps.filter((dependency) => dependency.direct),
    snapshot.workspaces,
  );
  findings.push(...misalignmentFindings);
  return {
    ...snapshot,
    depth: snapshot.depth === 'full' ? 'full' : 'enrich',
    dependencies: parentEvidence(enrichedDeps, catalogs, floors),
    findings: findings.map((item, i) => (i < prior ? item : { ...item, origin: 'enrichment' })),
  };
}
