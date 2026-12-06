/**
 * Unified ACP coding agent discovery: combines the bundled catalog, the cached
 * official ACP registry, user overrides, real binary resolution (across PATH +
 * vendor install directories), local installation markers, and safe auth/login
 * detection.
 *
 * Unlike naive PATH-only checks:
 *   - Never marks WrongStack itself (`wrongstack` / `wstack`) as an external agent.
 *   - Never false-positives uninstalled `npx`/`uvx` registry entries as installed.
 *   - Finds vendor CLIs installed in non-PATH user directories (e.g. `~/bin`,
 *     `~/.kimi-code/bin`, `~/.minimax/bin`, `~/.grok/bin`, `%LOCALAPPDATA%\agy\bin`).
 *   - Reports login status (`authenticated` / `unauthenticated` / `unknown`)
 *     plus structured install & login commands for every agent.
 */

import { existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import type { AcpAgentCommandOverrides, AcpLiveCatalog } from '../integration/acp-agent-probe.js';
import { resolveAcpAgentCommand } from '../integration/acp-agent-probe.js';
import { detectAcpAgentAuth, findLocalInstallMarker } from './acp-auth-detect.js';
import { type LoadedAcpRegistry, readCachedAcpRegistry } from './acp-registry-cache.js';
import { canonicalAcpAgentId, isSelfAcpAgentId } from './agent-ids.js';
import { resolveAcpCommandPath } from './agent-on-path.js';
import { AGENTS_CATALOG, findAgentDescriptor } from './agents.catalog.js';
import type {
  ACPAgentDescriptor,
  AcpAgentInstallSpec,
  AcpAgentInventoryEntry,
  AcpAgentStatus,
} from './contracts.js';

export interface DiscoverAcpAgentsOptions {
  /** User-configured overrides from `config.acp.agents`. */
  readonly overrides?: AcpAgentCommandOverrides | undefined;
  /** Pre-loaded cached registry snapshot (defaults to reading disk cache). */
  readonly live?: LoadedAcpRegistry | null | undefined;
  /** Custom executable path resolver (for tests). */
  readonly resolveCommandPath?: (command: string) => string | null;
  readonly home?: string;
  readonly env?: NodeJS.ProcessEnv;
  readonly platform?: NodeJS.Platform;
  /** Include non-installed agents in the returned list (default: true). */
  readonly includeNotInstalled?: boolean;
}

const STATUS_RANK: Readonly<Record<AcpAgentStatus, number>> = {
  ready: 0,
  installed: 1,
  'needs-login': 2,
  'not-installed': 3,
  quarantined: 4,
};

function inferRegistryInstallSpec(descriptor: ACPAgentDescriptor): AcpAgentInstallSpec | undefined {
  if (descriptor.install) return descriptor.install;
  const cmd = descriptor.acp.command;
  const args = descriptor.acp.args ?? [];
  if (cmd === 'npx') {
    const pkg = args.find((arg) => arg !== '-y' && !arg.startsWith('-'));
    if (pkg) {
      const barePkg = pkg.replace(/@[^@/]+$/, '');
      return {
        method: 'npm',
        command: 'npm',
        args: ['install', '-g', barePkg],
        package: barePkg,
        hint: `npm install -g ${barePkg}`,
      };
    }
  }
  if (cmd === 'uvx') {
    const pkg = args.find((arg) => !arg.startsWith('-'));
    if (pkg) {
      const barePkg = pkg.split(/[=<>!~]/)[0] ?? pkg;
      return {
        method: 'uv',
        command: 'uv',
        args: ['tool', 'install', barePkg],
        package: barePkg,
        hint: `uv tool install ${barePkg}`,
      };
    }
  }
  if (descriptor.registry?.archive) {
    return { method: 'manual', hint: descriptor.registry.archive };
  }
  if (descriptor.docs) {
    return { method: 'manual', hint: descriptor.docs };
  }
  return undefined;
}

function candidateBinaries(
  descriptor: ACPAgentDescriptor | undefined,
  launchCommand: string | undefined,
): string[] {
  const names = new Set<string>();
  if (
    descriptor?.probe?.command &&
    descriptor.probe.command !== 'npx' &&
    descriptor.probe.command !== 'uvx'
  ) {
    names.add(descriptor.probe.command);
  }
  for (const bin of descriptor?.binaryNames ?? []) {
    if (bin && bin !== 'npx' && bin !== 'uvx') names.add(bin);
  }
  if (launchCommand && launchCommand !== 'npx' && launchCommand !== 'uvx') {
    names.add(launchCommand);
  }
  return [...names];
}

function resolveInstalledBinary(
  canonicalId: string,
  descriptor: ACPAgentDescriptor | undefined,
  launchCommand: string | undefined,
  resolvePath: (command: string) => string | null,
  home: string,
): string | null {
  for (const bin of candidateBinaries(descriptor, launchCommand)) {
    const resolved = resolvePath(bin);
    if (resolved) return resolved;
  }
  return findLocalInstallMarker(canonicalId, { home });
}

function hasKimiMigratedToKimiCode(home: string): boolean {
  return (
    existsSync(join(home, '.kimi', '.migrated-to-kimi-code')) ||
    existsSync(join(home, '.kimi-code', 'credentials'))
  );
}

/**
 * Discover all known ACP coding agents, their local installation status,
 * binary path, authentication/login status, and install recipes.
 */
export function discoverAcpAgents(opts: DiscoverAcpAgentsOptions = {}): AcpAgentInventoryEntry[] {
  const home = opts.home ?? homedir();
  const env = opts.env ?? process.env;
  const platform = opts.platform ?? process.platform;
  const resolvePath =
    opts.resolveCommandPath ?? ((command: string) => resolveAcpCommandPath(command, env, platform));
  const live = opts.live !== undefined ? opts.live : readCachedAcpRegistry();
  const liveById: AcpLiveCatalog | undefined = live?.byId;
  const overrides = opts.overrides;

  // Build deduplicated map of canonicalId -> merged descriptor
  const merged = new Map<
    string,
    {
      descriptor: ACPAgentDescriptor;
      registryVersion?: string | undefined;
      quarantineReason?: string | undefined;
    }
  >();

  for (const entry of AGENTS_CATALOG) {
    if (isSelfAcpAgentId(entry.id)) continue;
    merged.set(entry.id, { descriptor: entry });
  }

  for (const regAgent of live?.agents ?? []) {
    const canonical = canonicalAcpAgentId(regAgent.id);
    if (isSelfAcpAgentId(canonical) || isSelfAcpAgentId(regAgent.id)) continue;
    const existing = merged.get(canonical);
    if (existing) {
      merged.set(canonical, {
        descriptor: existing.descriptor,
        registryVersion: regAgent.registry?.version ?? existing.registryVersion,
        quarantineReason: regAgent.registry?.quarantineReason ?? existing.quarantineReason,
      });
    } else {
      merged.set(canonical, {
        descriptor: { ...regAgent, id: canonical },
        registryVersion: regAgent.registry?.version,
        quarantineReason: regAgent.registry?.quarantineReason,
      });
    }
  }

  for (const overrideId of Object.keys(overrides ?? {})) {
    const canonical = canonicalAcpAgentId(overrideId);
    if (isSelfAcpAgentId(canonical)) continue;
    if (!merged.has(canonical)) {
      const ov = overrides![overrideId]!;
      merged.set(canonical, {
        descriptor: {
          id: canonical,
          displayName: canonical,
          vendor: 'community',
          probe: { command: ov.command, args: ['--version'] },
          acp: {
            command: ov.command,
            ...(ov.args ? { args: ov.args } : {}),
            ...(ov.env ? { env: ov.env } : {}),
          },
          supports: { loadSession: true, promptImages: true, terminal: true, fs: true },
          integration: 'community',
          docs: '',
        },
      });
    }
  }

  const kimiMigrated = hasKimiMigratedToKimiCode(home);
  const results: AcpAgentInventoryEntry[] = [];

  for (const [id, { descriptor, registryVersion, quarantineReason }] of merged) {
    const configured = Boolean(
      overrides &&
        (Object.hasOwn(overrides, id) ||
          Object.keys(overrides).some((key) => canonicalAcpAgentId(key) === id)),
    );

    // Avoid showing duplicate legacy `kimi` when `kimi-code` is installed/migrated
    // unless the user explicitly configured `kimi` in `config.acp.agents`.
    if (id === 'kimi' && kimiMigrated && !configured) {
      continue;
    }

    const launch = resolveAcpAgentCommand(id, overrides, liveById);
    const launchCommand = launch?.command ?? descriptor.acp.command;
    const quarantined = Boolean(quarantineReason && !configured);

    let binaryPath: string | null = null;
    if (!quarantined) {
      binaryPath = resolveInstalledBinary(id, descriptor, launchCommand, resolvePath, home);
      // For adapter-based agents (claude-code, codex-cli, etc.) that launch via
      // npx/uvx, the launcher itself must also be available unless configured.
      if (
        binaryPath &&
        !configured &&
        (launchCommand === 'npx' || launchCommand === 'uvx') &&
        !resolvePath(launchCommand)
      ) {
        binaryPath = null;
      }
    }

    const installed = configured || binaryPath !== null;
    const auth = installed
      ? detectAcpAgentAuth(id, { home, env, platform })
      : { status: 'unauthenticated' as const };

    let status: AcpAgentStatus;
    if (quarantined) {
      status = 'quarantined';
    } else if (!installed) {
      status = 'not-installed';
    } else if (auth.status === 'authenticated') {
      status = 'ready';
    } else if (auth.status === 'unauthenticated') {
      status = 'needs-login';
    } else {
      status = 'installed';
    }

    if (opts.includeNotInstalled === false && !installed) continue;

    const catalogEntry = findAgentDescriptor(id);
    const install = inferRegistryInstallSpec(catalogEntry ?? descriptor);

    results.push({
      id,
      displayName: catalogEntry?.displayName ?? descriptor.displayName,
      vendor: catalogEntry?.vendor ?? descriptor.vendor,
      status,
      installed,
      configured,
      authStatus: installed ? auth.status : 'unauthenticated',
      ...(auth.source ? { authSource: auth.source } : {}),
      ...(binaryPath ? { binaryPath } : {}),
      ...(catalogEntry?.loginCommand ? { loginCommand: catalogEntry.loginCommand } : {}),
      ...(install ? { install } : {}),
      docs: catalogEntry?.docs || descriptor.docs || '',
      ...(registryVersion ? { registryVersion } : {}),
      ...(quarantineReason ? { quarantineReason } : {}),
      ...(catalogEntry?.contextWindow ? { contextWindow: catalogEntry.contextWindow } : {}),
    });
  }

  results.sort(
    (a, b) =>
      STATUS_RANK[a.status] - STATUS_RANK[b.status] || a.displayName.localeCompare(b.displayName),
  );
  return results;
}
