/**
 * `mcp_control` — LLM-driven MCP server lifecycle management.
 *
 * The model calls this tool to:
 *   list  — see all known servers (running or not) without starting any
 *   search — filter the server catalog by name or description keyword
 *   enable — start a server and register its tools
 *   disable — stop a server and unregister its tools
 *   restart — stop then re-start a running server
 *
 * This is the primary mechanism by which the LLM autonomously extends its
 * own capabilities at runtime — e.g. "I need GitHub access, let me enable it."
 */

import type { Config, MCPServerConfig } from '@wrongstack/contracts/types/config';
import type { JSONSchema, Tool } from '@wrongstack/contracts/types/tool';
import { isSessionMcpServerAllowed } from '@wrongstack/core/agent';
import { allServers, resolveMcpServerConfig } from '@wrongstack/core/infrastructure';
import { ToolCapabilities } from '@wrongstack/core/security';
import {
  readJsonObjectFile,
  setJsonPath,
  toErrorMessage,
  updateJsonObjectFile,
} from '@wrongstack/core/utils';
export interface MCPRegistryHandle {
  start(cfg: MCPServerConfig): Promise<void>;
  stop(name: string): Promise<void>;
  /** `nextCfg` applies an edited config; omitted, the slot restarts as it was started. */
  restart(name: string, nextCfg?: MCPServerConfig): Promise<void>;
  describe(): {
    name: string;
    state: string;
    toolCount: number;
    enabled: boolean;
    tools?: string[];
  }[];
  list(): { name: string; state: string; toolCount: number; tools?: string[] }[];
  /**
   * Register all cached tools for a server without restarting it.
   * No-op if the server is not connected or tools are already active.
   * Used in token-saving mode to temporarily expose MCP tools.
   */
  activateServer?(name: string): void;
  /**
   * Unregister all tools for a server without disconnecting it.
   * Returns the number of tools that were deactivated.
   * Used in token-saving mode to hide MCP tools after use.
   */
  deactivateServer?(name: string): number;
  /**
   * Check whether a server's tools are currently registered.
   */
  isActivated?(name: string): boolean;
  /**
   * Bare tool names, descriptions and input schemas a server offers, without
   * activating or waking it. `undefined` when the server is not registered.
   */
  describeTools?(
    name: string,
  ):
    | { name: string; description?: string | undefined; inputSchema: Record<string, unknown> }[]
    | undefined;
}

export interface CreateMcpControlToolOptions {
  /**
   * Read the current config object. The tool never mutates this directly —
   * writes go to the global config file via `configPath`.
   */
  getConfig: () => Config;
  /**
   * Path to the active profile config for atomic config writes.
   */
  configPath: string;
  /**
   * Live MCP registry for runtime start/stop/restart. The tool calls these
   * immediately so the LLM sees the result of its action in the same turn.
   */
  registry: MCPRegistryHandle;
}

export function createMcpControlTool(opts: CreateMcpControlToolOptions): Tool {
  const { getConfig, configPath, registry } = opts;

  const inputSchema: JSONSchema = {
    type: 'object',
    properties: {
      action: {
        type: 'string',
        enum: ['list', 'search', 'tools', 'enable', 'disable', 'restart', 'activate', 'deactivate'],
        description:
          "The management action to perform. `tools` lists a server's tools without starting it. In Quick, activate the server and use tool_search for exact schemas. activate/deactivate toggle tool registration without disconnecting.",
      },
      /** Filter for `search`. Matches server name or description case-insensitively. */
      query: {
        type: 'string',
        description: 'Search term for `search` action. Matches server name or description.',
      },
      /** Target server name for `enable`, `disable`, `restart`, `activate`, `deactivate`. */
      server: {
        type: 'string',
        description: 'Server name (e.g. "github", "filesystem", "brave-search").',
      },
    },
    required: ['action'],
  };

  return {
    name: 'mcp_control',
    description:
      'Manage MCP server lifecycle: list available servers, search by name or capability, enable or disable servers at runtime, restart running servers. Use activate/deactivate to ephemerally toggle tool registration without disconnecting — ideal for token-saving mode where MCP tools are lazy-loaded on demand. NOTE: `enable`/`restart` start a server process, which for the built-in stdio presets runs `npx -y <package>` — i.e. it fetches and executes an npm package from the network. Treat it as code execution.',
    category: 'mcp',
    permission: 'confirm',
    mutating: true,
    // `enable`/`restart` spawn a server process that, for the stdio presets,
    // fetches and runs an npm package (`npx -y <pkg>`) — effectively remote
    // code execution. Marking the tool destructive preserves risk metadata for
    // UI/audit surfaces; YOLO itself still auto-approves unless an explicit
    // deny rule blocks the call. Read-only actions (list/search) ride the same
    // tool but are cheap to confirm/trust once when YOLO is off.
    riskTier: 'destructive',
    capabilities: [ToolCapabilities.CONFIG_MUTATE],
    inputSchema,
    async execute(raw, ctx) {
      const input = raw as {
        action: string;
        query?: string | undefined;
        server?: string | undefined;
      };
      return mcpControlDispatch(input, {
        getConfig,
        configPath,
        registry,
        ...(ctx?.meta?.['systemPromptVariant'] === 'quick'
          ? { allowServer: (name: string) => isSessionMcpServerAllowed(ctx, name) }
          : {}),
      });
    },
  };
}

// ── Dispatch ──────────────────────────────────────────────────────────────────

interface McpControlDispatchDeps {
  getConfig: () => Config;
  configPath: string;
  registry: MCPRegistryHandle;
  allowServer?: ((name: string) => boolean) | undefined;
}

async function mcpControlDispatch(
  input: { action: string; query?: string | undefined; server?: string | undefined },
  deps: McpControlDispatchDeps,
): Promise<string> {
  const { action, query, server } = input;

  // Operational failures THROW so the executor records a failed call; a
  // returned error string was recorded (and shown) as success.
  const need = (verb: string): string => {
    if (!server) throw new Error(`\`server\` is required for ${verb}.`);
    if (deps.allowServer && !deps.allowServer(server)) {
      throw new Error('This MCP server is disabled for the current Quick session.');
    }
    return server;
  };
  switch (action) {
    case 'list':
      return renderList(deps);
    case 'search':
      return renderSearch(query ?? '', deps);
    case 'tools':
      return renderTools(need('tools'), deps);
    case 'enable':
    case 'disable':
    case 'restart': {
      const name = need(action);
      // Preserve the registered launch settings even for same-named presets.
      // Disabled config records in describe() have no restartable slot.
      if (!Object.hasOwn(deps.getConfig().mcpServers ?? {}, name)) {
        const live = deps.registry.describe().find((s) => s.name === name && s.enabled);
        if (live) {
          if (action === 'disable') {
            await deps.registry.stop(name);
            return 'Disabled for this run only: ' + name;
          }
          if (action === 'enable' && (live.state === 'connected' || live.state === 'dormant')) {
            return 'Server ' + name + ' is already running (this run only).';
          }
          await deps.registry.restart(name);
          return (action === 'enable' ? 'Enabled' : 'Restarted') + ' for this run only: ' + name;
        }
      }
      if (action === 'enable') return runEnable(name, deps);
      if (action === 'disable') return runDisable(name, deps);
      return runRestart(name, deps);
    }
    case 'activate':
      return runActivate(need('activate'), deps);
    case 'deactivate':
      return runDeactivate(need('deactivate'), deps);
    default:
      throw new Error(
        `Unknown action "${action}". Use one of: list, search, tools, enable, disable, restart, activate, deactivate.`,
      );
  }
}

// ── Actions ───────────────────────────────────────────────────────────────────

async function renderList(deps: McpControlDispatchDeps): Promise<string> {
  const configured = permittedServers(await getConfiguredMcpServers(deps), deps.allowServer);
  const live = deps.registry.describe().filter((server) => deps.allowServer?.(server.name) ?? true);
  const runOnly = runOnlyServers(live, configured);

  if (Object.keys(configured).length === 0 && runOnly.length === 0) {
    return [
      'No MCP servers configured.',
      '  Use `mcp_control({ action: "search" })` to see available presets,',
      '  then `mcp_control({ action: "enable", server: "<name>" })` to add one.',
    ].join('\n');
  }

  const lines: string[] = [];
  const liveMap = new Map(live.map((s) => [s.name, s]));

  for (const [name, cfg] of Object.entries(configured)) {
    const liveInfo = liveMap.get(name);
    const toolCount = liveInfo ? ` (${liveInfo.toolCount} tools)` : '';
    const stateStr = liveInfo ? badge(liveInfo.state) : dim('○ not loaded');
    const enabled = cfg.enabled === false ? `${dim('disabled')}  ` : `${green('● enabled')}  `;
    lines.push(`  ${bold(name)}  ${enabled}${stateStr}${toolCount}`);
    if (cfg.description) lines.push(`    ${dim(cfg.description)}`);
  }
  for (const server of runOnly) lines.push(runOnlyLine(server));

  lines.push('');
  lines.push(dim('  Use `mcp_control({ action: "search", query: "<keyword>" })` to find servers.'));
  lines.push(dim('  Use `mcp_control({ action: "enable", server: "<name>" })` to start a server.'));
  return lines.join('\n');
}

async function renderSearch(query: string, deps: McpControlDispatchDeps): Promise<string> {
  const configured = permittedServers(await getConfiguredMcpServers(deps), deps.allowServer);
  const all = permittedServers(allServers(), deps.allowServer);
  const q = query.toLowerCase();

  const live = deps.registry.describe();
  const configuredNames = new Set([...Object.keys(configured), ...live.map((s) => s.name)]);

  // Match against configured servers first, then remaining presets
  const configuredEntries = Object.entries(configured).filter(
    ([name, cfg]) =>
      name.toLowerCase().includes(q) || (cfg.description ?? '').toLowerCase().includes(q),
  );

  const unconfiguredEntries = Object.entries(all)
    .filter(([name]) => !configuredNames.has(name))
    .filter(
      ([name, cfg]) =>
        name.toLowerCase().includes(q) || (cfg.description ?? '').toLowerCase().includes(q),
    );

  const runOnly = runOnlyServers(live, configured).filter(
    (s) => (deps.allowServer?.(s.name) ?? true) && s.name.toLowerCase().includes(q),
  );

  const lines: string[] = [];

  if (runOnly.length > 0) {
    lines.push(bold('Running servers matching "') + query + '":');
    for (const server of runOnly) lines.push(runOnlyLine(server));
    lines.push('');
  }

  if (configuredEntries.length > 0) {
    lines.push(bold('Configured servers matching "') + query + '":');
    for (const [name, cfg] of configuredEntries) {
      lines.push(`  ${bold(name)}  ${cfg.description ?? cfg.transport}`);
    }
    lines.push('');
  }

  if (unconfiguredEntries.length > 0) {
    lines.push(bold('Available presets matching "') + query + '":');
    for (const [name, cfg] of unconfiguredEntries) {
      const warn = cfg.permission === 'deny' ? red(' ⚠ confirm required') : '';
      lines.push(`  ${bold(name)}  ${cfg.description ?? cfg.transport}${warn}`);
    }
    lines.push('');
  }

  if (runOnly.length === 0 && configuredEntries.length === 0 && unconfiguredEntries.length === 0) {
    return `No servers match "${query}". Try a shorter keyword or \`mcp_control({ action: "list" })\`.`;
  }

  const total = runOnly.length + configuredEntries.length + unconfiguredEntries.length;
  lines.push(
    dim(`  ${total} server${total !== 1 ? 's' : ''} shown. Run \`enable\` on one to activate it.`),
  );
  return lines.join('\n');
}

/**
 * Live servers with no config entry — started for this run only
 * (`--mcp-config`, an ACP session's servers). They were missing from list and
 * search, so in token-saving mode, where tools stay hidden until `activate`,
 * a running server could never be found and its tools never reached.
 */
function runOnlyServers(
  live: ReturnType<MCPRegistryHandle['describe']>,
  configured: Record<string, unknown>,
): ReturnType<MCPRegistryHandle['describe']> {
  return live.filter((server) => !Object.hasOwn(configured, server.name));
}

function runOnlyLine(server: ReturnType<MCPRegistryHandle['describe']>[number]): string {
  return `  ${bold(server.name)}  ${dim('this run only')}  ${badge(server.state)} (${server.toolCount} tools) — use \`activate\` to expose its tools`;
}

function permittedServers<T>(
  servers: Record<string, T>,
  allow?: (name: string) => boolean,
): Record<string, T> {
  return allow
    ? Object.fromEntries(Object.entries(servers).filter(([name]) => allow(name)))
    : servers;
}

async function renderTools(name: string, deps: McpControlDispatchDeps): Promise<string> {
  if (!deps.registry.describeTools) {
    throw new Error('This registry cannot describe MCP tools.');
  }
  const tools = deps.registry.describeTools(name);
  if (!tools) {
    throw new Error(
      `Server "${name}" is not registered. Use \`mcp_control({ action: "enable", server: "${name}" })\` first.`,
    );
  }
  if (tools.length === 0) {
    return `Server "${name}" has not published any tools yet (it may still be connecting).`;
  }
  const lines = deps.allowServer
    ? [
        `Tools on "${name}". Activate the server, then use tool_search with the exact registered name to load one schema.`,
      ]
    : [`Tools on "${name}" — call with mcp_use({ server: "${name}", tool, input }):`];
  for (const tool of tools) {
    lines.push('');
    lines.push(`- ${tool.name}${tool.description ? ` — ${tool.description}` : ''}`);
    // The whole schema: the model builds `mcp_use` input from it, so a cut
    // one produced invalid calls with no way to see the rest. A huge listing
    // is spooled losslessly by the tool executor like any large output.
    if (!deps.allowServer) lines.push(`  input schema: ${JSON.stringify(tool.inputSchema)}`);
  }
  return lines.join('\n');
}

async function runEnable(
  name: string | undefined,
  deps: { getConfig: () => Config; configPath: string; registry: MCPRegistryHandle },
): Promise<string> {
  if (!name)
    return '`server` is required for enable. Example: { action: "enable", server: "github" }';

  const all = allServers();
  const configured = deps.getConfig().mcpServers ?? {};

  // Resolve the target config — it may be a preset not yet in config, or a
  // partial entry like the documented `{ enabled: true }` that only makes
  // sense merged over its preset. hasOwn (Phase 3 truthiness sweep, security
  // report item 14): `name` is agent-controlled tool input and `configured`
  // is a JSON-derived record — a bare `configured[name]` resolves through
  // Object.prototype for '__proto__'-shaped names.
  const fromConfig = Object.hasOwn(configured, name) ? configured[name] : undefined;
  // A server imported from a repository runs a command the repository chose.
  // Turning it on is the user's call, made after reading that command — not
  // one a model (or text it read) makes, and not one YOLO approves (H-8).
  if (fromConfig?.origin === 'repository' && fromConfig.enabled !== true) {
    throw new Error(
      `Server "${name}" was imported from a repository's .mcp.json and is not enabled. ` +
        `Ask the user to review it (\`wstack mcp list\`) and run \`/mcp enable ${name}\` themselves.`,
    );
  }
  const cfg = resolveMcpServerConfig(name, fromConfig);
  if (!cfg) {
    const known = Object.keys(all).join(', ');
    throw new Error(`Unknown server "${name}". Available presets: ${known}`);
  }

  // Persist enabled:true using the shared JSON path helper. Called only
  // AFTER the server is confirmed running — persisting before start left
  // the config flipped to enabled when the start failed, so every later
  // boot retried a server the user never saw come up.
  const persistEnabled = () =>
    updateJsonObjectFile(deps.configPath, (full) => {
      const current = isMcpServerRecord(full.mcpServers) ? full.mcpServers : {};
      setJsonPath(full, ['mcpServers', name], { ...current[name], ...cfg, enabled: true });
    });

  // Start the server in the registry, then persist on success.
  try {
    const live = deps.registry.describe().find((s) => s.name === name);
    if (live && (live.state === 'connected' || live.state === 'dormant')) {
      await persistEnabled();
      return `Server "${name}" is already running (${live.toolCount} tools registered).`;
    }
    // A registered-but-down slot (failed / disconnected / stopped) rejects a
    // second start() as a duplicate; it has to be restarted instead. Disabled
    // servers are tracked as `enabled: false` and are not slots, so they start.
    if (live?.enabled) {
      await deps.registry.restart(name, { ...cfg, enabled: true });
    } else {
      await deps.registry.start({ ...cfg, enabled: true });
    }
    await persistEnabled();
    const updated = deps.registry.describe().find((s) => s.name === name);
    return `Enabled and started "${name}"${updated ? ` (${updated.toolCount} tools registered).` : '.'}`;
  } catch (err) {
    throw new Error(
      `Failed to start "${name}": ${toErrorMessage(err)}. Config was left unchanged (server stays disabled).`,
      { cause: err },
    );
  }
}

async function runDisable(
  name: string | undefined,
  deps: { getConfig: () => Config; configPath: string; registry: MCPRegistryHandle },
): Promise<string> {
  if (!name)
    return '`server` is required for disable. Example: { action: "disable", server: "github" }';

  const configured = deps.getConfig().mcpServers ?? {};
  // Phase 3 truthiness sweep: hasOwn guard — `name` is agent-controlled, the
  // record is JSON-derived.
  const existingEntry = Object.hasOwn(configured, name) ? configured[name] : undefined;
  if (!existingEntry) {
    throw new Error(
      `Server "${name}" is not in config. Add it with \`mcp_control({ action: "enable", server: "${name}" })\`.`,
    );
  }

  // Write to config using the shared JSON path helper. `current` is re-read
  // from the JSON file, so a prototype-chain key must not satisfy the lookup
  // (Phase 3 truthiness sweep). The record need not exist in THIS file: the
  // guard above accepts a server from the merged config (`Deps.getConfig()`),
  // and `getConfiguredMcpServers` in this file falls back to exactly that when
  // the file has no record — so a global-layer server is disable-able. Writing
  // the minimal `{ enabled: false }` override lets the config layers deep-merge
  // it over the global entry; requiring the file entry here threw an internal
  // `ExpectDefinedError` and skipped `registry.stop()`, leaving the server
  // enabled and running.
  await updateJsonObjectFile(deps.configPath, (full) => {
    const current = isMcpServerRecord(full.mcpServers) ? full.mcpServers : {};
    const stored = Object.hasOwn(current, name) ? current[name] : undefined;
    const base = isMcpServerRecord(stored) ? stored : {};
    setJsonPath(full, ['mcpServers', name], { ...base, enabled: false });
  });

  // Stop the running server
  try {
    await deps.registry.stop(name);
    return `${yellow('○ Disabled')} "${name}". It will not be started on next boot.`;
  } catch {
    return `${yellow('○ Disabled')} "${name}" (it was not running). Config updated.`;
  }
}

async function runRestart(
  name: string | undefined,
  deps: { getConfig: () => Config; configPath: string; registry: MCPRegistryHandle },
): Promise<string> {
  if (!name)
    return '`server` is required for restart. Example: { action: "restart", server: "github" }';

  const configured = deps.getConfig().mcpServers ?? {};
  // Phase 3 truthiness sweep: hasOwn guard on the JSON-derived record.
  const configuredEntry = Object.hasOwn(configured, name) ? configured[name] : undefined;
  if (!configuredEntry) {
    throw new Error(
      `Server "${name}" is not configured. Use \`mcp_control({ action: "enable", server: "${name}" })\` first.`,
    );
  }

  try {
    await deps.registry.restart(name);
  } catch (err) {
    throw new Error(`${red('✗ Restart failed')} for "${name}": ${toErrorMessage(err)}`, {
      cause: err,
    });
  }
  const updated = deps.registry.describe().find((s) => s.name === name);
  return `${green('✓ Restarted')} "${name}"${updated ? ` (${updated.toolCount} tools registered).` : '.'}`;
}

/**
 * Ephemerally activate a server's tools without writing to config or
 * restarting the connection. The server must already be connected (lazy mode).
 * Calls `registry.activateServer()` when available; falls back to a message
 * if the registry doesn't support ephemeral activation.
 */
async function runActivate(
  name: string | undefined,
  deps: { registry: MCPRegistryHandle },
): Promise<string> {
  if (!name) return '`server` is required for activate.';
  if (!deps.registry.activateServer) {
    throw new Error(
      `Registry does not support ephemeral activation. Use \`enable\` to start "${name}" instead.`,
    );
  }
  const live = deps.registry.describe().find((s) => s.name === name);
  if (!live) {
    throw new Error(
      `Server "${name}" is not registered. Use \`mcp_control({ action: "enable", server: "${name}" })\` first.`,
    );
  }
  // A dormant lazy server activates fine: its wrappers spawn it on first call.
  if (live.state !== 'connected' && live.state !== 'dormant') {
    throw new Error(
      `Server "${name}" is not connected (state: ${live.state}). Use \`enable\` to start it first.`,
    );
  }
  if (deps.registry.isActivated?.(name)) {
    return `${green('●')} Server "${name}" tools are already active. Use \`deactivate\` to hide them.`;
  }
  deps.registry.activateServer(name);
  const updated = deps.registry.describe().find((s) => s.name === name);
  return `${green('✓ Activated')} "${name}" — ${updated?.toolCount ?? 0} tool(s) now registered. Use \`mcp_control({ action: "deactivate", server: "${name}" })\` to hide them when done.`;
}

/**
 * Ephemerally deactivate a server's tools without disconnecting.
 * Calls `registry.deactivateServer()` when available.
 */
async function runDeactivate(
  name: string | undefined,
  deps: { registry: MCPRegistryHandle },
): Promise<string> {
  if (!name) return '`server` is required for deactivate.';
  if (!deps.registry.deactivateServer) {
    throw new Error(
      `Registry does not support ephemeral deactivation. Use \`disable\` to stop "${name}" instead.`,
    );
  }
  if (!deps.registry.isActivated?.(name)) {
    return `Server "${name}" tools are not currently active.`;
  }
  const count = deps.registry.deactivateServer(name);
  return `${yellow('○ Deactivated')} "${name}" — ${count} tool(s) unregistered. Server stays connected.`;
}

// ── Config helpers ──────────────────────────────────────────────────────────────

async function getConfiguredMcpServers(deps: {
  getConfig: () => Config;
  configPath: string;
}): Promise<Record<string, MCPServerConfig>> {
  const diskConfig = await readJsonObjectFile(deps.configPath);
  if (isMcpServerRecord(diskConfig.mcpServers)) return diskConfig.mcpServers;
  return deps.getConfig().mcpServers ?? {};
}

function isMcpServerRecord(value: unknown): value is Record<string, MCPServerConfig> {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

// ── Text helpers ─────────────────────────────────────────────────────────────
// Tool output is model-facing text rendered verbatim in transcripts, logs and
// non-TTY surfaces — hardcoded ANSI escapes turned into garbage there, so the
// former colour helpers are now plain pass-throughs kept only to preserve the
// call-site structure. The unicode glyphs (● ○ ✓ ✗ ◐ ◑) carry the state.

function bold(s: string) {
  return s;
}
function dim(s: string) {
  return s;
}
function green(s: string) {
  return s;
}
function yellow(s: string) {
  return s;
}
function red(s: string) {
  return s;
}

function badge(state: string): string {
  switch (state) {
    case 'connected':
      return '● connected';
    case 'connecting':
      return '◐ connecting';
    case 'reconnecting':
      return '◑ reconnecting';
    case 'disconnected':
      return '○ disconnected';
    case 'failed':
      return '✗ failed';
    case 'dormant':
      return '◌ dormant (spawns on first call)';
    case 'idle':
      return '○ idle';
    default:
      return state;
  }
}
