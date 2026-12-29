/**
 * TechStack — SBOM (Software Bill of Materials) export.
 *
 * Converts a Snapshot into SPDX or CycloneDX JSON format.
 *
 * @see docs/archive/specs/techstack-sdd.md §9
 */

import type { Snapshot } from './types.js';

// ── SPDX ────────────────────────────────────────────────────────────────

function relationships(snapshot: Snapshot) {
  const index = new Map<string, number | undefined>();
  snapshot.dependencies.forEach((dep, i) => {
    index.set(dep.id, index.has(dep.id) ? undefined : i);
  });
  const children = new Map<number, number[]>();
  snapshot.dependencies.forEach((dep, child) => {
    if (!dep.parentIds || index.get(dep.id) !== child) return;
    for (const id of new Set(dep.parentIds)) {
      const parent = index.get(id);
      if (parent === undefined || parent === child) continue;
      const owner = snapshot.dependencies[parent];
      if (owner?.workspaceId !== dep.workspaceId || owner?.ecosystem !== dep.ecosystem) continue;
      const list = children.get(parent) ?? [];
      list.push(child);
      children.set(parent, list);
    }
  });
  return [...children];
}

// Unknown names must not be presented as standard identifiers.
function knownId(value: string) {
  return /^(?:MIT|ISC|Apache-2\.0|BSD-[23]-Clause|0BSD|Unlicense|CC0-1\.0|MPL-2\.0|Zlib|BSL-1\.0|(?:L?GPL-(?:2\.0|3\.0)|LGPL-2\.1|AGPL-3\.0)-(?:only|or-later))$/.test(
    value,
  );
}
function expression(value: string) {
  const parts = value.split(/\s+(?:AND|OR)\s+/);
  return parts.length > 1 && parts.every(knownId);
}
export interface SpdxDocument {
  relationships?: Array<{
    spdxElementId: string;
    relationshipType: string;
    relatedSpdxElement: string;
  }>;
  spdxVersion: string;
  dataLicense: string;
  SPDXID: string;
  name: string;
  documentNamespace: string;
  creationInfo: {
    created: string;
    creators: string[];
  };
  packages: Array<{
    name: string;
    SPDXID: string;
    versionInfo?: string | undefined;
    externalRefs?: Array<{
      referenceCategory: string;
      referenceType: string;
      referenceLocator: string;
    }>;
    comment?: string;
    downloadLocation?: string | undefined;
    filesAnalyzed: boolean;
    licenseConcluded?: string | undefined;
    licenseDeclared?: string | undefined;
    supplier: string;
    copyrightText: string;
  }>;
}

export function toSpdx(snapshot: Snapshot): SpdxDocument {
  // SPDX 2.3 §6.9 has no fractional seconds: YYYY-MM-DDThh:mm:ssZ.
  const created = snapshot.createdAt.replace(/\.\d+(?=Z$)/, '');
  return {
    spdxVersion: 'SPDX-2.3',
    dataLicense: 'CC0-1.0',
    SPDXID: 'SPDXRef-DOCUMENT',
    // The WebUI uses the project's path as its id, and an SBOM is made to be shared.
    name: `TechStack-SBOM-${snapshot.projectId.split(/[\\/]/).filter(Boolean).at(-1) ?? 'project'}`,
    documentNamespace: `https://wrongstack.dev/spdx/${encodeURIComponent(snapshot.id)}`,
    creationInfo: {
      created,
      creators: ['Tool: WrongStack TechStack Engine'],
    },
    relationships: relationships(snapshot).flatMap(([parent, children]) =>
      children.map((child) => ({
        spdxElementId: `SPDXRef-Package-${parent}`,
        relationshipType: 'DEPENDS_ON',
        relatedSpdxElement: `SPDXRef-Package-${child}`,
      })),
    ),
    packages: snapshot.dependencies.map((dep, index) => {
      const purl = dep.purl?.trim();
      const license = dep.license?.trim();
      return {
        name: dep.name,
        SPDXID: `SPDXRef-Package-${index}`,
        versionInfo: dep.locked ?? dep.installed ?? dep.requested,
        downloadLocation: 'NOASSERTION',
        ...(purl
          ? {
              externalRefs: [
                {
                  referenceCategory: 'PACKAGE-MANAGER',
                  referenceType: 'purl',
                  referenceLocator: purl,
                },
              ],
            }
          : {}),
        comment: `Scope: ${dep.scope}; ecosystem: ${dep.ecosystem}; source: ${dep.sourceType}; frameworks: ${dep.frameworks?.join(', ') ?? 'unspecified'}; version source: ${dep.locked ? 'lockfile' : dep.installed ? 'installed' : 'manifest (unverified)'}${license ? `; reported license: ${license}` : ''}`,
        filesAnalyzed: false,
        licenseConcluded: 'NOASSERTION',
        licenseDeclared:
          license && (knownId(license) || expression(license)) ? license : 'NOASSERTION',
        supplier: 'NOASSERTION',
        copyrightText: 'NOASSERTION',
      };
    }),
  };
}

// ── CycloneDX ───────────────────────────────────────────────────────────

export interface CycloneDXBom {
  bomFormat: string;
  specVersion: string;
  version: number;
  metadata: {
    timestamp: string;
    tools: Array<{ name: string; version: string }>;
  };
  dependencies?: Array<{ ref: string; dependsOn: string[] }>;
  components: Array<{
    'bom-ref'?: string;
    properties?: Array<{ name: string; value: string }>;
    type: string;
    name: string;
    version?: string | undefined;
    purl?: string | undefined;
    licenses?:
      | Array<{ license: { id: string } | { name: string } } | { expression: string }>
      | undefined;
  }>;
}

export function toCycloneDX(snapshot: Snapshot): CycloneDXBom {
  return {
    bomFormat: 'CycloneDX',
    specVersion: '1.5',
    version: 1,
    metadata: {
      timestamp: snapshot.createdAt,
      tools: [{ name: 'WrongStack TechStack Engine', version: snapshot.adapterVersion }],
    },
    dependencies: relationships(snapshot).map(([parent, children]) => ({
      ref: `component-${parent}`,
      dependsOn: children.map((child) => `component-${child}`),
    })),
    components: snapshot.dependencies.map((dep, index) => {
      const purl = dep.purl?.trim();
      const license = dep.license?.trim();
      return {
        type: 'library',
        'bom-ref': `component-${index}`,
        properties: [
          { name: 'wrongstack:ecosystem', value: dep.ecosystem },
          { name: 'wrongstack:source', value: dep.sourceType },
          { name: 'wrongstack:workspace', value: dep.workspaceId },
          { name: 'wrongstack:direct', value: String(dep.direct) },
          ...(dep.frameworks ?? []).map((value) => ({ name: 'wrongstack:framework', value })),
          { name: 'wrongstack:scope', value: dep.scope ?? 'unknown' },
          {
            name: 'wrongstack:version-source',
            value: dep.locked ? 'lockfile' : dep.installed ? 'installed' : 'manifest',
          },
        ],
        name: dep.name,
        version: dep.locked ?? dep.installed ?? dep.requested,
        ...(purl ? { purl } : {}),
        ...(license
          ? {
              licenses: [
                expression(license)
                  ? { expression: license }
                  : { license: knownId(license) ? { id: license } : { name: license } },
              ],
            }
          : {}),
      };
    }),
  };
}
