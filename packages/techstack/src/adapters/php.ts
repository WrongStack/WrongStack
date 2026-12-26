import { connectLock, type LockNode } from './relationships.js';
/**
 * TechStack — PHP ecosystem adapter.
 *
 * Parses composer.json and composer.lock to produce
 * DependencyObservation[] for PHP workspaces.
 *
 * @see docs/archive/specs/techstack-sdd.md §6 Tier A
 */

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { constructPurl } from '../registry/purl.js';
import type {
  DependencyObservation,
  DependencyScope,
  EcosystemId,
  Evidence,
  Workspace,
} from '../types.js';
import type { EcosystemAdapter, InventoryOptions } from './interface.js';
import { stripBom } from './parse-utils.js';
import {
  fileExists,
  lockfileEvidence,
  manifestEvidence,
  resolveIn,
  workspaceRoot,
} from './paths.js';

// ── Helpers ───────────────────────────────────────────────────────────────

// ── composer.json types ────────────────────────────────────────────────────

interface ComposerJson {
  readonly require?: Record<string, string>;
  readonly 'require-dev'?: Record<string, string>;
}

// ── composer.lock types ───────────────────────────────────────────────────

interface ComposerLockPackage {
  readonly license?: string[];
  readonly name: string;
  readonly version: string;
  readonly type?: string;
  readonly require?: Record<string, string>;
  readonly 'require-dev'?: Record<string, string>;
  readonly dist?: { readonly type?: string };
}

interface ComposerLock {
  readonly packages?: ComposerLockPackage[];
  readonly 'packages-dev'?: ComposerLockPackage[];
}

/**
 * Parse a composer.lock file to extract resolved versions.
 */
function parseComposerLock(
  content: string,
  nodes: LockNode[],
): {
  versions: Map<string, string>;
  pathPackages: Set<string>;
} {
  const versions = new Map<string, string>();
  // Installed from a `path` repository (a local directory): Composer's
  // constraint (`*`, `dev-main`) carries no hint, only the lock's dist does.
  const pathPackages = new Set<string>();
  try {
    const lock = JSON.parse(content) as ComposerLock;
    for (const pkg of [...(lock.packages ?? []), ...(lock['packages-dev'] ?? [])]) {
      versions.set(pkg.name, pkg.version);
      if (pkg.dist?.type === 'path') pathPackages.add(pkg.name);
      else if (typeof pkg.name === 'string' && typeof pkg.version === 'string')
        nodes.push({
          name: pkg.name,
          version: pkg.version,
          children: Object.keys(pkg.require ?? {}).map((name) => ({ name })),
          license: Array.isArray(pkg.license) ? pkg.license.join(' OR ') : undefined,
        });
    }
  } catch {
    // Malformed lockfile
  }
  return { versions, pathPackages };
}

/**
 * Composer "platform packages" are requirements on the runtime ENVIRONMENT, not
 * packages: `php` (plus `php-*` variants), `hhvm`, `ext-*`, `lib-*`, and the
 * `composer*` pseudo-packages (`composer`, `composer-plugin-api`,
 * `composer-runtime-api`). Composer records them in the lockfile's `platform` /
 * `platform-dev` sections, never under `packages`, so they can never resolve to
 * a registry version — emitting them produced phantom dependencies
 * (`pkg:php/ext-json`, no `locked`) in the inventory, the SBOM and every
 * advisory query. Vendor-prefixed names always contain a `/` and are real
 * packages (`composer/composer` must stay), so the slash guard protects them.
 */
function isPlatformRequirement(name: string): boolean {
  if (name.includes('/')) return false;
  return (
    name === 'php' ||
    name.startsWith('php-') ||
    name === 'hhvm' ||
    name.startsWith('ext-') ||
    name.startsWith('lib-') ||
    name === 'composer' ||
    name.startsWith('composer-')
  );
}

/**
 * Determine status from version constraint.
 */
function statusForComposerSpec(spec: string): DependencyObservation['status'] {
  if (spec.startsWith('file:') || spec.startsWith('path:')) return 'local_path';
  if (spec.startsWith('git@') || spec.startsWith('git:') || spec.startsWith('http'))
    return 'git_dependency';
  return 'current';
}

/**
 * Determine sourceType from version constraint.
 */
function sourceTypeForComposerSpec(
  spec: string,
): Exclude<DependencyObservation['sourceType'], undefined> {
  if (spec.startsWith('file:') || spec.startsWith('path:')) return 'path';
  if (spec.startsWith('git@') || spec.startsWith('git:') || spec.startsWith('http')) return 'git';
  return 'registry';
}

// ── Adapter ────────────────────────────────────────────────────────────────

export class PhpAdapter implements EcosystemAdapter {
  readonly ecosystem: EcosystemId = 'php';

  async inventory(
    workspace: Workspace,
    options: InventoryOptions,
  ): Promise<readonly DependencyObservation[]> {
    const observations: DependencyObservation[] = [];
    const root = workspaceRoot(workspace, options);
    const seen = new Set<string>();

    // Find composer.json
    const rawComposerJsonPath = workspace.manifests.find((m) => m.includes('composer.json'));
    const composerJsonPath = rawComposerJsonPath
      ? resolveIn(root, rawComposerJsonPath)
      : fileExists(join(root, 'composer.json'))
        ? join(root, 'composer.json')
        : undefined;
    if (!composerJsonPath) return [];

    let content: string;
    try {
      content = readFileSync(composerJsonPath, 'utf-8');
    } catch {
      options.signal?.throwIfAborted();
      return [];
    }

    const manifestEv = manifestEvidence(composerJsonPath);

    // Parse composer.json
    let composerJson: ComposerJson;
    try {
      composerJson = JSON.parse(stripBom(content)) as ComposerJson;
    } catch {
      options.signal?.throwIfAborted();
      return [];
    }

    // Parse composer.lock for resolved versions
    const lockPath = join(root, 'composer.lock');
    let lockVersions = new Map<string, string>();
    let pathPackages = new Set<string>();
    const nodes: LockNode[] = [];
    let lockEv: Evidence | undefined;
    try {
      const lockContent = readFileSync(lockPath, 'utf-8');
      ({ versions: lockVersions, pathPackages } = parseComposerLock(lockContent, nodes));
      lockEv = lockfileEvidence(lockPath);
    } catch {
      options.signal?.throwIfAborted();
      // No lockfile
    }

    // Process require (runtime deps) and require-dev (dev deps)
    const sections: Array<{ deps: Record<string, string> | undefined; scope: DependencyScope }> = [
      { deps: composerJson.require, scope: 'runtime' },
      { deps: composerJson['require-dev'], scope: 'development' },
    ];

    for (const { deps, scope } of sections) {
      options.signal?.throwIfAborted();
      if (!deps) continue;
      for (const [name, constraint] of Object.entries(deps)) {
        options.signal?.throwIfAborted();
        // Platform requirements target the runtime, not a registry package.
        if (isPlatformRequirement(name)) continue;
        if (seen.has(name)) continue;
        seen.add(name);

        const locked = lockVersions.get(name);
        const fromPath = pathPackages.has(name);
        const status = fromPath ? 'local_path' : statusForComposerSpec(constraint);
        const sourceType = fromPath ? 'path' : sourceTypeForComposerSpec(constraint);
        const isRegistry = sourceType === 'registry';

        // constructPurl maps the ecosystem id to the canonical PURL type and
        // splits composer vendor/package into namespace/name
        // (`pkg:composer/monolog/monolog`); the raw id built
        // `pkg:php/monolog%2Fmonolog`, a type this package's own
        // parsePurlEcosystem (and OSV) cannot resolve.
        const purl =
          isRegistry && locked
            ? constructPurl('php', name, locked)
            : isRegistry
              ? constructPurl('php', name)
              : undefined;

        const evidence: Evidence[] = [manifestEv];
        if (lockEv && locked) evidence.push(lockEv);

        observations.push({
          id: `dep-${workspace.id}-${name}`,
          workspaceId: workspace.id,
          ...(purl ? { purl } : {}),
          ecosystem: 'php',
          name,
          sourceType,
          direct: true,
          scope,
          requested: constraint,
          ...(locked ? { locked } : {}),
          status,
          evidence,
        });
      }
    }

    options.signal?.throwIfAborted();
    return options.includeTransitive && lockEv
      ? connectLock(observations, nodes, lockEv)
      : observations;
  }
}

/**
 * Default singleton instance.
 */
export const phpAdapter = new PhpAdapter();
