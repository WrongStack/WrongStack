/**
 * ACP Doctor — comprehensive health, environment, auth, install, and optional
 * live JSON-RPC handshake diagnostics for all ACP coding agents.
 */

import { existsSync, statSync } from 'node:fs';
import { isAbsolute } from 'node:path';
import type { AcpAgentCommandOverrides, AcpProbeResult } from '../integration/acp-agent-probe.js';
import { probeAcpAgents, resolveAcpAgentCommand } from '../integration/acp-agent-probe.js';
import { type DiscoverAcpAgentsOptions, discoverAcpAgents } from './acp-agent-discovery.js';
import { resolveAcpClientProfile } from './acp-client-profiles.js';
import { acpRegistryCachePath, readCachedAcpRegistry } from './acp-registry-cache.js';
import { canonicalAcpAgentId, isSelfAcpAgentId } from './agent-ids.js';
import { resolveAcpCommandPath } from './agent-on-path.js';
import type { AcpAgentInventoryEntry } from './contracts.js';

export type AcpDoctorSeverity = 'ok' | 'warn' | 'error';
export type AcpDoctorHealth = 'healthy' | 'warning' | 'error' | 'not-installed';

export interface AcpDoctorCheck {
  readonly name: string;
  readonly severity: AcpDoctorSeverity;
  readonly message: string;
  readonly fix?: string;
}

export interface AcpDoctorNextAction {
  readonly kind: 'login' | 'install' | 'sync' | 'probe' | 'config';
  readonly label: string;
  readonly command?: string;
}

export interface AcpDoctorProbeSummary {
  readonly ok: boolean;
  readonly ms: number;
  readonly error?: string;
  readonly capabilities: readonly string[];
}

export interface AcpDoctorAgentReport extends AcpAgentInventoryEntry {
  readonly health: AcpDoctorHealth;
  readonly launchCommand?: string;
  readonly profile: {
    readonly mcpInjection: string;
    readonly systemPromptChannel: string;
    readonly bridgeByDefault: boolean;
  };
  readonly probe?: AcpDoctorProbeSummary;
  readonly checks: readonly AcpDoctorCheck[];
  readonly nextAction?: AcpDoctorNextAction;
}

export interface AcpDoctorEnvironment {
  readonly platform: NodeJS.Platform;
  readonly launchers: {
    readonly npx: string | null;
    readonly npm: string | null;
    readonly uvx: string | null;
    readonly uv: string | null;
    readonly bun: string | null;
  };
  readonly registry: {
    readonly synced: boolean;
    readonly fetchedAt?: string;
    readonly ageHours?: number;
    readonly stale: boolean;
    readonly agentCount: number;
  };
}

export interface AcpDoctorReport {
  readonly checkedAt: string;
  readonly environment: AcpDoctorEnvironment;
  readonly agents: readonly AcpDoctorAgentReport[];
  readonly summary: {
    readonly total: number;
    readonly installed: number;
    readonly ready: number;
    readonly needsLogin: number;
    readonly notInstalled: number;
    readonly healthy: number;
    readonly warnings: number;
    readonly errors: number;
    readonly probed: number;
  };
}

export interface RunAcpDoctorOptions extends DiscoverAcpAgentsOptions {
  /** Filter to specific agent ids (empty = all known agents). */
  readonly agentIds?: readonly string[];
  /** Run live ACP initialize/session handshake probe on installed/requested agents. */
  readonly probe?: boolean;
  /** Working directory for live probes (defaults to `process.cwd()`). */
  readonly projectRoot?: string;
  /** Registry cache directory override (for tests). */
  readonly cacheDir?: string;
  /** Custom probe function override (for tests). */
  readonly probeFn?: typeof probeAcpAgents;
}

const REGISTRY_STALE_HOURS = 24;

function extractProbeCapabilities(probe: AcpProbeResult): string[] {
  const caps = probe.capabilities;
  return [
    ...(caps?.loadSession ? ['load'] : []),
    ...(['resume', 'fork', 'list', 'close', 'delete', 'additionalDirectories'] as const).filter(
      (name) => caps?.sessionCapabilities?.[name],
    ),
    ...(caps?.promptCapabilities?.image ? ['image'] : []),
    ...(caps?.promptCapabilities?.audio ? ['audio'] : []),
    ...(caps?.promptCapabilities?.embeddedContext ? ['embedded-context'] : []),
    ...(caps?.mcpCapabilities?.http ? ['mcp-http'] : []),
    ...(caps?.mcpCapabilities?.sse ? ['mcp-sse'] : []),
    ...(probe.steering ? ['steer'] : []),
  ];
}

function inspectRegistryHealth(
  live: ReturnType<typeof readCachedAcpRegistry>,
  cacheDir?: string,
): AcpDoctorEnvironment['registry'] {
  const cachePath = acpRegistryCachePath(cacheDir);
  if (!live || live.agents.length === 0) {
    return { synced: false, stale: true, agentCount: 0 };
  }
  let fetchedMs = live.fetchedAt ? Date.parse(live.fetchedAt) : Number.NaN;
  if (Number.isNaN(fetchedMs) && existsSync(cachePath)) {
    try {
      fetchedMs = statSync(cachePath).mtimeMs;
    } catch {
      fetchedMs = Number.NaN;
    }
  }
  const ageHours = Number.isNaN(fetchedMs)
    ? undefined
    : Math.max(0, Math.round(((Date.now() - fetchedMs) / 3_600_000) * 10) / 10);
  const stale = ageHours === undefined || ageHours > REGISTRY_STALE_HOURS;
  return {
    synced: true,
    ...(live.fetchedAt ? { fetchedAt: live.fetchedAt } : {}),
    ...(ageHours !== undefined ? { ageHours } : {}),
    stale,
    agentCount: live.agents.length,
  };
}

function formatLaunchCommand(
  id: string,
  overrides: AcpAgentCommandOverrides | undefined,
  liveById: NonNullable<ReturnType<typeof readCachedAcpRegistry>>['byId'] | undefined,
): string | undefined {
  const cmd = resolveAcpAgentCommand(id, overrides, liveById);
  if (!cmd) return undefined;
  return [cmd.command, ...(cmd.args ?? [])].join(' ');
}

/**
 * The configured command, when it certainly cannot start. A path relative to the
 * project, and a command with its own PATH, cannot be judged from here; the
 * npx/uvx launchers have their own check.
 */
function missingConfiguredCommand(
  launch: ReturnType<typeof resolveAcpAgentCommand>,
  resolvePath: (command: string) => string | null,
): string | undefined {
  if (!launch || launch.command === 'npx' || launch.command === 'uvx') return undefined;
  if (/[/\\]/.test(launch.command) && !isAbsolute(launch.command)) return undefined;
  if (Object.keys(launch.env ?? {}).some((key) => key.toUpperCase() === 'PATH')) return undefined;
  return resolvePath(launch.command) ? undefined : launch.command;
}

/**
 * Run comprehensive diagnostics across environment launchers, official ACP
 * registry freshness, installed agents, login state, and optional live
 * JSON-RPC handshakes.
 */
export async function runAcpDoctor(opts: RunAcpDoctorOptions = {}): Promise<AcpDoctorReport> {
  const env = opts.env ?? process.env;
  const platform = opts.platform ?? process.platform;
  const resolvePath =
    opts.resolveCommandPath ?? ((command: string) => resolveAcpCommandPath(command, env, platform));
  const live = opts.live !== undefined ? opts.live : readCachedAcpRegistry(opts.cacheDir);

  const environment: AcpDoctorEnvironment = {
    platform,
    launchers: {
      npx: resolvePath('npx'),
      npm: resolvePath('npm'),
      uvx: resolvePath('uvx'),
      uv: resolvePath('uv'),
      bun: resolvePath('bun'),
    },
    registry: inspectRegistryHealth(live, opts.cacheDir),
  };

  const discovered = discoverAcpAgents({
    ...opts,
    live,
    resolveCommandPath: resolvePath,
    includeNotInstalled: true,
  });

  const requestedRaw = (opts.agentIds ?? []).filter((id) => id.trim().length > 0);
  const requestedIds = requestedRaw
    .map((id) => canonicalAcpAgentId(id.trim().toLowerCase()))
    .filter((id) => id.length > 0 && !isSelfAcpAgentId(id));
  // An OMITTED list (`agentIds` undefined or all-blank) means "every agent".
  // An EXPLICIT list that resolves to nothing after dropping self/blank ids
  // means the caller asked for something we don't check — `wstack acp doctor
  // wrongstack` names this session's own agent. Collapsing that to `null` (all
  // agents) turned a targeted request into probing the whole inventory.
  const requestedSet = requestedIds.length > 0 ? new Set(requestedIds) : null;
  if (requestedRaw.length > 0 && requestedSet === null) {
    // Nothing the caller named is checkable here — return an empty report
    // rather than silently widening to every agent.
    return {
      checkedAt: new Date().toISOString(),
      environment,
      agents: [],
      summary: {
        total: 0,
        installed: 0,
        ready: 0,
        needsLogin: 0,
        notInstalled: 0,
        healthy: 0,
        warnings: 0,
        errors: 0,
        probed: 0,
      },
    };
  }

  const selected = requestedSet
    ? discovered.filter((entry) => requestedSet.has(entry.id))
    : discovered;

  const probeMap = new Map<string, AcpDoctorProbeSummary>();
  if (opts.probe) {
    const probeIds = selected
      .filter((entry) => (requestedSet ? true : entry.installed))
      .filter((entry) => Boolean(resolveAcpAgentCommand(entry.id, opts.overrides, live?.byId)))
      .map((entry) => entry.id);

    if (probeIds.length > 0) {
      const runProbe = opts.probeFn ?? probeAcpAgents;
      const results = await runProbe({
        agentIds: probeIds,
        resolveCmd: (id) => resolveAcpAgentCommand(id, opts.overrides, live?.byId),
        projectRoot: opts.projectRoot ?? process.cwd(),
      });
      for (const res of results) {
        probeMap.set(res.id, {
          ok: res.ok,
          ms: res.ms,
          ...(res.error ? { error: res.error } : {}),
          capabilities: res.ok ? extractProbeCapabilities(res) : [],
        });
      }
    }
  }

  const agents: AcpDoctorAgentReport[] = selected.map((entry) => {
    const profile = resolveAcpClientProfile(entry.id);
    const launch = resolveAcpAgentCommand(entry.id, opts.overrides, live?.byId);
    const launchCommand = formatLaunchCommand(entry.id, opts.overrides, live?.byId);
    const probe = probeMap.get(entry.id);
    const checks: AcpDoctorCheck[] = [];
    let nextAction: AcpDoctorNextAction | undefined;
    const missingCommand = entry.configured
      ? missingConfiguredCommand(launch, resolvePath)
      : undefined;

    if (entry.quarantineReason && !entry.configured) {
      checks.push({
        name: 'registry',
        severity: 'error',
        message: `Quarantined upstream: ${entry.quarantineReason}`,
      });
    } else if (!entry.installed) {
      checks.push({
        name: 'binary',
        severity: 'warn',
        message: 'CLI binary not found on this machine',
        ...(entry.install?.hint ? { fix: entry.install.hint } : {}),
      });
      if (entry.install?.hint) {
        nextAction = {
          kind: 'install',
          label: `Install ${entry.displayName}`,
          command: entry.install.hint,
        };
      }
    } else {
      checks.push(
        missingCommand
          ? {
              name: 'binary',
              severity: 'error',
              message: `Configured command "${missingCommand}" was not found`,
              fix: `Correct acp.agents.${entry.id}.command in your config`,
            }
          : {
              name: 'binary',
              severity: 'ok',
              message: entry.binaryPath
                ? `Found at ${entry.binaryPath}`
                : 'Configured via override',
            },
      );

      if (launch && (launch.command === 'npx' || launch.command === 'uvx')) {
        const launcherPath =
          launch.command === 'npx' ? environment.launchers.npx : environment.launchers.uvx;
        checks.push(
          launcherPath
            ? { name: 'launcher', severity: 'ok', message: `${launch.command} available` }
            : {
                name: 'launcher',
                severity: 'error',
                message: `Required adapter launcher "${launch.command}" is missing from PATH`,
                fix:
                  launch.command === 'npx'
                    ? 'Install Node.js (includes npx)'
                    : 'Install uv (includes uvx)',
              },
        );
      }

      if (entry.authStatus === 'authenticated') {
        checks.push({
          name: 'auth',
          severity: 'ok',
          message: entry.authSource ? `Logged in (${entry.authSource})` : 'Logged in',
        });
      } else if (entry.authStatus === 'unauthenticated') {
        checks.push({
          name: 'auth',
          severity: 'warn',
          message: 'Not logged in',
          ...(entry.loginCommand ? { fix: entry.loginCommand } : {}),
        });
        nextAction = {
          kind: 'login',
          label: `Sign in to ${entry.displayName}`,
          ...(entry.loginCommand ? { command: entry.loginCommand } : {}),
        };
      } else {
        checks.push({
          name: 'auth',
          severity: 'ok',
          message: 'Auth marker not tracked locally',
        });
      }

      if (probe) {
        if (probe.ok) {
          checks.push({
            name: 'handshake',
            severity: 'ok',
            message: `ACP handshake ok (${probe.ms}ms)`,
          });
        } else {
          checks.push({
            name: 'handshake',
            severity: 'error',
            message: `ACP handshake failed: ${probe.error ?? 'unknown error'}`,
            ...(entry.loginCommand ? { fix: entry.loginCommand } : {}),
          });
          if (!nextAction) {
            nextAction = {
              kind: 'probe',
              label: `Inspect ${entry.displayName} handshake failure`,
              command: `wstack acp probe ${entry.id}`,
            };
          }
        }
      }
    }

    if (missingCommand) {
      // Signing in or probing cannot help while the command itself is missing.
      nextAction = {
        kind: 'config',
        label: `Fix the configured command for ${entry.displayName}`,
      };
    }

    let health: AcpDoctorHealth;
    if (!entry.installed && !entry.quarantineReason) {
      health = 'not-installed';
    } else if (checks.some((c) => c.severity === 'error')) {
      health = 'error';
    } else if (checks.some((c) => c.severity === 'warn')) {
      health = 'warning';
    } else {
      health = 'healthy';
    }

    return {
      ...entry,
      health,
      ...(launchCommand ? { launchCommand } : {}),
      profile: {
        mcpInjection: profile.mcpInjection,
        systemPromptChannel: profile.systemPromptChannel,
        bridgeByDefault: profile.bridgeByDefault,
      },
      ...(probe ? { probe } : {}),
      checks,
      ...(nextAction ? { nextAction } : {}),
    };
  });

  const installedAgents = agents.filter((a) => a.installed);
  return {
    checkedAt: new Date().toISOString(),
    environment,
    agents,
    summary: {
      total: agents.length,
      installed: installedAgents.length,
      ready: installedAgents.filter((a) => a.status === 'ready').length,
      needsLogin: installedAgents.filter((a) => a.status === 'needs-login').length,
      notInstalled: agents.filter((a) => !a.installed).length,
      healthy: installedAgents.filter((a) => a.health === 'healthy').length,
      warnings: installedAgents.filter((a) => a.health === 'warning').length,
      errors: installedAgents.filter((a) => a.health === 'error').length,
      probed: probeMap.size,
    },
  };
}

/** Render a human-readable ACP Doctor report for CLI and chat slash output. */
export function formatAcpDoctorReport(
  report: AcpDoctorReport,
  opts: { includeNotInstalled?: boolean } = {},
): string {
  const pad = (value: string, width: number) =>
    value.length >= width ? value : value + ' '.repeat(width - value.length);
  const { environment, summary } = report;
  const launchers = (['npx', 'npm', 'uvx', 'uv', 'bun'] as const)
    .map((name) => `${environment.launchers[name] ? '✓' : '✗'} ${name}`)
    .join('  ');
  const regLine = environment.registry.synced
    ? `✓ synced (${environment.registry.agentCount} agents${environment.registry.ageHours !== undefined ? `, ${environment.registry.ageHours}h ago` : ''}${environment.registry.stale ? ' · stale, run /acp sync' : ''})`
    : '✗ not synced (using bundled offline catalog · run /acp sync)';

  const lines: string[] = [
    'WrongStack ACP Doctor',
    '═════════════════════',
    `Launchers: ${launchers}`,
    `Registry : ${regLine}`,
    '',
  ];

  const shown = opts.includeNotInstalled ? report.agents : report.agents.filter((a) => a.installed);

  if (shown.length === 0) {
    lines.push(
      'No installed ACP coding agents detected. Run `wstack acp list` or `wstack acp install <id>`.',
    );
  } else {
    lines.push(
      `${pad('AGENT', 18)} ${pad('HEALTH', 10)} ${pad('AUTH', 16)} ${pad('HANDSHAKE', 24)} NEXT ACTION`,
    );
    for (const a of shown) {
      const healthMark =
        a.health === 'healthy'
          ? '✓ healthy'
          : a.health === 'warning'
            ? '◐ warn'
            : a.health === 'error'
              ? '✗ error'
              : '· missing';
      const authText = !a.installed
        ? '-'
        : a.authStatus === 'authenticated'
          ? 'logged in'
          : a.authStatus === 'unauthenticated'
            ? 'needs login'
            : 'unknown';
      const handshake = a.probe
        ? a.probe.ok
          ? `ok (${a.probe.ms}ms)`
          : `fail: ${a.probe.error ?? 'error'}`
        : '-';
      const action = a.nextAction?.command ?? a.nextAction?.label ?? '-';
      lines.push(
        `${pad(a.id, 18)} ${pad(healthMark, 10)} ${pad(authText, 16)} ${pad(handshake.slice(0, 23), 24)} ${action}`,
      );
    }
  }

  lines.push('');
  lines.push(
    `Summary: ${summary.installed} installed (${summary.ready} ready, ${summary.needsLogin} needs login, ${summary.errors} errors) · ${summary.notInstalled} available to install.`,
  );
  if (summary.probed === 0 && summary.installed > 0) {
    lines.push('Tip: run `wstack acp doctor --probe` to test live ACP JSON-RPC handshakes.');
  }
  return lines.join('\n');
}
