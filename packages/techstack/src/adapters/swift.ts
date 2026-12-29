/** Swift Package Manager manifest and resolved-file adapter. */

import { readFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { buildPurl } from '../registry/purl.js';
import type { DependencyObservation, EcosystemId, Evidence, Workspace } from '../types.js';
import type { EcosystemAdapter, InventoryOptions } from './interface.js';
import { stripSlashComments } from './parse-utils.js';
import {
  fileExists,
  lockfileEvidence,
  manifestEvidence,
  resolveIn,
  workspaceRoot,
} from './paths.js';

interface SwiftManifestDependency {
  readonly identity: string;
  readonly requested?: string | undefined;
  readonly sourceType: 'git' | 'path';
}

function identityFromLocation(location: string): string {
  return basename(location.replace(/[\\/]$/, ''))
    .replace(/\.git$/i, '')
    .toLowerCase();
}

function parsePackageSwift(content: string): SwiftManifestDependency[] {
  const deps: SwiftManifestDependency[] = [];
  // Three requirement spellings follow the location:
  //   from: "1.0.0"                  legacy labelled form
  //   .upToNextMajor(from: "1.0.0")  Swift 5.2+ static members — also
  //   .upToNextMinor(from:), .exact("1.0.0"), .branch("main"), .revision("abc")
  //   "1.0.0"..<"2.0.0"              Swift 5.5+ half-open RANGE string
  //   "1.0.0"..."2.0.0"              closed RANGE string — same lower bound
  // The older pattern accepted only the labelled form AND required the closing
  // paren straight after it, so a static-member requirement made the whole
  // declaration unmatchable and the dependency vanished from the inventory.
  // The range spelling then had no alternative at all: the group matched
  // nothing, the following comma was not the mandatory `)`, and the whole
  // declaration was dropped — the dependency never appeared as a direct row.
  // `"1.0.0"..<"2.0.0"` and the closed form `"1.0.0"..."2.0.0"` both record
  // their LOWER bound, the version the manifest actually asks for.
  const packageRegex =
    /\.package\s*\(\s*(?:name:\s*["'][^"']+["'],\s*)?(url|path):\s*["']([^"']+)["']\s*(?:,\s*(?:(?:from|exact|branch|revision):\s*["']([^"']+)["']|\.(?:upToNextMajor|upToNextMinor|exact|branch|revision)\s*\(\s*(?:from:\s*)?["']([^"']+)["']\s*\)|["']([^"']+)["']\s*\.\.(?:\.|<?)?\s*["'][^"']*["']))?(?=\s*[,)])/g;
  // What follows the matched part is left alone: a requirement in another form
  // (`from: Version(3, 0, 0)`) or a later argument (`traits: […]`) used to drop
  // the whole package.
  // A commented-out `.package(…)` is not a dependency.
  for (const match of stripSlashComments(content).matchAll(packageRegex)) {
    const location = match[2];
    if (!location) continue;
    deps.push({
      identity: identityFromLocation(location),
      // match[3] = labelled form, match[4] = static-member form,
      // match[5] = range form (lower bound).
      requested: match[3] ?? match[4] ?? match[5],
      sourceType: match[1] === 'path' ? 'path' : 'git',
    });
  }
  return deps;
}

function parsePackageResolved(
  content: string,
): Map<string, { version?: string; revision?: string }> {
  const pins = new Map<string, { version?: string; revision?: string }>();
  try {
    interface ResolvedPin {
      readonly identity?: string;
      readonly package?: string;
      readonly location?: string;
      readonly repositoryURL?: string;
      readonly state?: { readonly version?: string; readonly revision?: string };
    }
    const json = JSON.parse(content) as {
      pins?: ResolvedPin[];
      object?: { pins?: ResolvedPin[] };
    };
    for (const pin of json.pins ?? json.object?.pins ?? []) {
      // A v1 pin's `package` is the deprecated display name (`Firebase` for
      // firebase-ios-sdk.git); SwiftPM derives its identity from repositoryURL,
      // as the manifest rows do. Keyed by name, such a pin never met its direct
      // row and came back as a second, transitive row.
      const identity = (
        pin.identity ??
        (pin.location ? identityFromLocation(pin.location) : undefined) ??
        (pin.repositoryURL ? identityFromLocation(pin.repositoryURL) : undefined) ??
        pin.package
      )?.toLowerCase();
      if (identity)
        pins.set(identity, {
          ...(pin.state?.version ? { version: pin.state.version } : {}),
          ...(pin.state?.revision ? { revision: pin.state.revision } : {}),
        });
    }
  } catch {
    // Malformed resolved file yields no lock evidence.
  }
  return pins;
}

export class SwiftAdapter implements EcosystemAdapter {
  readonly ecosystem: EcosystemId = 'swift';

  async inventory(
    workspace: Workspace,
    options: InventoryOptions,
  ): Promise<readonly DependencyObservation[]> {
    const root = workspaceRoot(workspace, options);
    const rawManifestPath = workspace.manifests.find((path) => path.endsWith('Package.swift'));
    const manifestPath = rawManifestPath
      ? resolveIn(root, rawManifestPath)
      : join(root, 'Package.swift');
    if (!fileExists(manifestPath)) return [];
    const direct = parsePackageSwift(readFileSync(manifestPath, 'utf8'));
    const rawResolvedPath = workspace.lockfiles.find((path) => path.endsWith('Package.resolved'));
    const resolvedPath = rawResolvedPath
      ? resolveIn(root, rawResolvedPath)
      : join(root, 'Package.resolved');
    const pins = fileExists(resolvedPath)
      ? parsePackageResolved(readFileSync(resolvedPath, 'utf8'))
      : new Map<string, { version?: string; revision?: string }>();
    const manifestEv = manifestEvidence(manifestPath);
    const lockEv = pins.size > 0 ? lockfileEvidence(resolvedPath) : undefined;
    const observations: DependencyObservation[] = [];
    const seen = new Set<string>();

    const add = (
      identity: string,
      requested: string | undefined,
      sourceType: 'git' | 'path',
      isDirect: boolean,
    ): void => {
      if (seen.has(identity)) return;
      seen.add(identity);
      const pin = pins.get(identity);
      const version = pin?.version ?? pin?.revision ?? requested;
      const evidence: Evidence[] = isDirect ? [manifestEv] : [];
      if (lockEv && pin) evidence.push(lockEv);
      observations.push({
        id: `dep-${workspace.id}-${identity}`,
        workspaceId: workspace.id,
        ...(sourceType === 'git'
          ? { purl: buildPurl({ type: 'swift', name: identity, ...(version ? { version } : {}) }) }
          : {}),
        ecosystem: 'swift',
        name: identity,
        sourceType,
        direct: isDirect,
        scope: isDirect ? 'runtime' : 'transitive',
        ...(requested ? { requested } : {}),
        ...(pin?.version ? { locked: pin.version } : pin?.revision ? { locked: pin.revision } : {}),
        status: sourceType === 'path' ? 'local_path' : 'git_dependency',
        evidence,
      });
    };

    for (const dep of direct) add(dep.identity, dep.requested, dep.sourceType, true);
    if (options.includeTransitive) {
      for (const [identity] of pins) add(identity, undefined, 'git', false);
    }
    options.signal?.throwIfAborted();
    return observations;
  }
}

export const swiftAdapter = new SwiftAdapter();
