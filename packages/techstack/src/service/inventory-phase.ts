import { randomUUID } from 'node:crypto';
import { cppAdapter } from '../adapters/cpp.js';
import { dartAdapter } from '../adapters/dart.js';
import { dotNetAdapter } from '../adapters/dotnet.js';
import { elixirAdapter } from '../adapters/elixir.js';
import { goAdapter } from '../adapters/go.js';
import { gradleAdapter } from '../adapters/gradle.js';
import type { EcosystemAdapter, InventoryOptions } from '../adapters/interface.js';
import { mavenAdapter } from '../adapters/maven.js';
import { npmAdapter } from '../adapters/npm.js';
import { phpAdapter } from '../adapters/php.js';
import { pythonAdapter } from '../adapters/python.js';
import { rubyAdapter } from '../adapters/ruby.js';
import { rustAdapter } from '../adapters/rust.js';
import { swiftAdapter } from '../adapters/swift.js';
import { discoverWorkspaces } from '../discovery/workspace.js';
import type { TechStackStore } from '../store/sqlite.js';
import type { Coverage, DependencyObservation, EcosystemId, Snapshot } from '../types.js';
import { computeDependencyFingerprint } from './finding-factory.js';
import { shareLockfileRows } from './shared-lockfile-rows.js';

export const ADAPTER_VERSION = '0.1.0';

const ADAPTERS: Readonly<Record<EcosystemId, EcosystemAdapter>> = {
  npm: npmAdapter,
  python: pythonAdapter,
  rust: rustAdapter,
  go: goAdapter,
  dotnet: dotNetAdapter,
  php: phpAdapter,
  dart: dartAdapter,
  maven: mavenAdapter,
  gradle: gradleAdapter,
  ruby: rubyAdapter,
  swift: swiftAdapter,
  elixir: elixirAdapter,
  cpp: cppAdapter,
};

export interface InventoryPhaseOptions extends InventoryOptions {
  readonly publish?: boolean;
  readonly onProgress?: ((phase: string, completed: number, total: number) => void) | undefined;
}

/**
 * Fold a workspace's coverage into the snapshot's.
 *
 * An inventory is only as deterministic as its least-supported ecosystem, so the
 * weakest workspace wins: a Tier B workspace (`'partial'` — maven, gradle, ruby,
 * swift, elixir, `ECOSYSTEM_TIER`) used to leave the snapshot claiming `'full'`
 * even though every workspace it contained said `'partial'`. An `'unsupported'`
 * workspace (Tier C) still degrades the snapshot to `'partial'`: a snapshot that
 * inventoried something is never reported as fully unsupported.
 */
function aggregateCoverage(current: Coverage, workspace: Coverage): Coverage {
  if (workspace === 'unsupported') return current === 'unsupported' ? current : 'partial';
  if (workspace === 'partial') return current === 'full' ? 'partial' : current;
  return current;
}

export async function runInventoryPhase(
  store: TechStackStore,
  projectId: string,
  targetRoot: string,
  options: InventoryPhaseOptions = {},
): Promise<Snapshot> {
  options.onProgress?.('discovering', 0, 1);
  const workspaces = await discoverWorkspaces(targetRoot, { signal: options.signal });
  options.onProgress?.('inventorying', 0, workspaces.length);
  const observed: DependencyObservation[] = [];
  const diagnostics: string[] = [];
  let coverage: Coverage = workspaces.length ? 'full' : 'unsupported';
  if (!workspaces.length) diagnostics.push('No supported workspaces discovered');
  let completed = 0;
  for (const workspace of workspaces) {
    if (options.signal?.aborted) throw new DOMException('TechStack job cancelled', 'AbortError');
    try {
      observed.push(
        ...(await ADAPTERS[workspace.ecosystem].inventory(workspace, {
          projectRoot: targetRoot,
          includeTransitive: options.includeTransitive ?? true,
          signal: options.signal,
        })),
      );
    } catch (error) {
      if (options.signal?.aborted || (error instanceof Error && error.name === 'AbortError'))
        throw error;
      diagnostics.push(`Inventory failed: ${workspace.relativeRoot} (${workspace.ecosystem})`);
      // One malformed workspace must not discard other ecosystem inventories.
      coverage = 'partial';
    }
    coverage = aggregateCoverage(coverage, workspace.coverage);
    completed++;
    options.onProgress?.('inventorying', completed, workspaces.length);
  }
  // The final progress callback can cancel after the last workspace is read.
  if (options.signal?.aborted) throw new DOMException('TechStack job cancelled', 'AbortError');
  const dependencies = shareLockfileRows(observed, workspaces);
  const snapshot: Snapshot = {
    id: randomUUID(),
    projectId,
    targetRoot,
    fingerprint: computeDependencyFingerprint(dependencies),
    createdAt: new Date().toISOString(),
    workspaces,
    dependencies,
    findings: [],
    depth: 'inventory',
    diagnostics,
    coverage,
    adapterVersion: ADAPTER_VERSION,
  };
  if (options.publish !== false) store.saveSnapshot(snapshot);
  return snapshot;
}
