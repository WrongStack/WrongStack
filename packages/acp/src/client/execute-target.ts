import type { PermissionRequest as AcpPermissionRequest } from './permission.js';

const str = (v: unknown): string | undefined => (typeof v === 'string' && v ? v : undefined);

const MCP_TOOL = /^mcp__[A-Za-z0-9][A-Za-z0-9._-]*__[A-Za-z0-9._-]+$/;
const VALID_MCP_SEGMENT = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;

/** Known WrongStack bridge MCP server names that may appear in non-Claude tool titles. */
const DEFAULT_KNOWN_MCP_SERVERS: ReadonlySet<string> = new Set([
  'wrongstack-sage',
  'wrongstack-index',
  'wrongstack-kanban',
  'wrongstack-mailbox',
  'wrongstack-intake',
  'wrongstack-fleet',
]);

/**
 * Exact bare tool names exposed by WrongStack's internal MCP servers.
 * Some ACP clients (e.g. GitHub Copilot CLI) send only the bare tool name
 * (like `codebase_stats`) in `session/request_permission`. Mapping only this
 * exact allowlist keeps unknown tool names fail-closed.
 */
const KNOWN_BRIDGE_TOOL_TO_SERVER: Readonly<Record<string, string>> = {
  // wrongstack-index
  codebase_context: 'wrongstack-index',
  codebase_search: 'wrongstack-index',
  codebase_stats: 'wrongstack-index',
  codebase_package_graph: 'wrongstack-index',
  codebase_file_graph: 'wrongstack-index',
  codebase_symbol_graph: 'wrongstack-index',
  codebase_incoming_calls: 'wrongstack-index',
  codebase_outgoing_calls: 'wrongstack-index',
  codebase_read_symbol: 'wrongstack-index',
  codebase_skeleton: 'wrongstack-index',
  codebase_impact_analysis: 'wrongstack-index',
  codebase_repo_map: 'wrongstack-index',
  codebase_invariant_check: 'wrongstack-index',
  codebase_diff_impact: 'wrongstack-index',
  codebase_flow_trace: 'wrongstack-index',
  codebase_onboard: 'wrongstack-index',
  codebase_atlas: 'wrongstack-index',

  // wrongstack-sage
  memory_for_file: 'wrongstack-sage',
  memory_for_path: 'wrongstack-sage',
  memory_search: 'wrongstack-sage',
  memory_search_explain: 'wrongstack-sage',
  memory_graph: 'wrongstack-sage',
  memory_gather_batch: 'wrongstack-sage',
  memory_candidates: 'wrongstack-sage',
  // wrongstack-kanban
  kanban_read: 'wrongstack-kanban',
  kanban_watch: 'wrongstack-kanban',
  kanban_manage: 'wrongstack-kanban',
  kanban_destructive: 'wrongstack-kanban',
  // wrongstack-mailbox
  mailbox_read: 'wrongstack-mailbox',
  mailbox_watch: 'wrongstack-mailbox',
  mailbox_manage: 'wrongstack-mailbox',
  mailbox_admin: 'wrongstack-mailbox',
  // wrongstack-intake
  requirement_intake_list: 'wrongstack-intake',
  requirement_intake_submit: 'wrongstack-intake',
};

/**
 * Normalize an MCP tool call from any ACP client into WrongStack's canonical
 * `mcp__<server>__<tool>` form so user deny rules on `mcp__*` bind uniformly.
 *
 * Recognizes:
 * - Claude Code `_meta.claudeCode.toolName` or title matching `mcp__<server>__<tool>`
 * - Structured `_meta.mcp` (`{ serverName, toolName }` or `{ server, tool }`)
 * - Non-Claude client title conventions (`<server>/<tool>`, `<server>:<tool>`,
 *   `<server>.<tool>`, `<server>__<tool>`, `<tool> on <server>`) when `<server>`
 *   is a registered/known MCP server (fail-closed: unknown strings are rejected).
 */
export function acpMcpToolName(
  call: AcpPermissionRequest['toolCall'],
  knownServers: ReadonlySet<string> = DEFAULT_KNOWN_MCP_SERVERS,
): string | undefined {
  const meta = (
    call as {
      _meta?: {
        claudeCode?: { toolName?: unknown };
        mcp?: { serverName?: unknown; server?: unknown; toolName?: unknown; tool?: unknown };
      };
    }
  )._meta;

  const metaServer = str(meta?.mcp?.serverName) ?? str(meta?.mcp?.server);
  const metaTool = str(meta?.mcp?.toolName) ?? str(meta?.mcp?.tool);
  if (
    metaServer &&
    metaTool &&
    VALID_MCP_SEGMENT.test(metaServer) &&
    VALID_MCP_SEGMENT.test(metaTool)
  ) {
    return `mcp__${metaServer}__${metaTool}`;
  }

  const rawName = str(meta?.claudeCode?.toolName) ?? str(call.title);
  if (!rawName) return undefined;
  const trimmed = rawName.trim();
  if (MCP_TOOL.test(trimmed)) return trimmed;

  // `<tool> on <server>` (format emitted by WrongStack's adaptNames() for non-Claude agents)
  const onMatch = /^([A-Za-z0-9][A-Za-z0-9._-]*)\s+on\s+([A-Za-z0-9][A-Za-z0-9._-]*)$/.exec(
    trimmed,
  );
  if (onMatch?.[1] && onMatch[2] && knownServers.has(onMatch[2])) {
    return `mcp__${onMatch[2]}__${onMatch[1]}`;
  }

  // `mcp.<server>.<tool>`, `mcp:<server>:<tool>`, `mcp/<server>/<tool>` (e.g. codex-acp)
  const prefixedMatch =
    /^mcp(?:\.|:|\/)([A-Za-z0-9][A-Za-z0-9_-]*)(?:\.|:|\/)([A-Za-z0-9][A-Za-z0-9._-]*)$/.exec(
      trimmed,
    );
  if (prefixedMatch?.[1] && prefixedMatch[2] && knownServers.has(prefixedMatch[1])) {
    return `mcp__${prefixedMatch[1]}__${prefixedMatch[2]}`;
  }

  // `<server>/<tool>`, `<server>:<tool>`, `<server>.<tool>`, `<server>__<tool>`
  const sepMatch = /^([A-Za-z0-9][A-Za-z0-9_-]*)(?:\/|:|\.|__)([A-Za-z0-9][A-Za-z0-9._-]*)$/.exec(
    trimmed,
  );
  if (sepMatch?.[1] && sepMatch[2] && knownServers.has(sepMatch[1])) {
    return `mcp__${sepMatch[1]}__${sepMatch[2]}`;
  }

  // `<tool> (<knownServer> MCP Server)[: ...]` (format used by Qwen Code)
  const parenServerMatch =
    /^([A-Za-z0-9][A-Za-z0-9._-]*)\s+\(([A-Za-z0-9][A-Za-z0-9_-]*)(?:\s+MCP\s+Server)?\)(?::.*)?$/i.exec(
      trimmed,
    );
  if (parenServerMatch?.[1] && parenServerMatch[2] && knownServers.has(parenServerMatch[2])) {
    return `mcp__${parenServerMatch[2]}__${parenServerMatch[1]}`;
  }

  // `<knownServer>: <humanized tool name>[ · <arg summary>]` (format used by Goose)
  const colonSpaceMatch = /^([A-Za-z0-9][A-Za-z0-9_-]*):\s+([^·]+?)(?:\s+·.*)?$/.exec(trimmed);
  if (colonSpaceMatch?.[1] && colonSpaceMatch[2] && knownServers.has(colonSpaceMatch[1])) {
    const normalizedTool = colonSpaceMatch[2].trim().toLowerCase().replace(/\s+/g, '_');
    if (VALID_MCP_SEGMENT.test(normalizedTool)) {
      return `mcp__${colonSpaceMatch[1]}__${normalizedTool}`;
    }
  }

  // `<knownServer>-<tool>` (format used by GitHub Copilot CLI, e.g. `wrongstack-index-codebase_stats`)
  // Match longest server prefix first so `github` does not steal `github-enterprise-create_issue`.
  const serversByLongest = [...knownServers].sort((a, b) => b.length - a.length);
  for (const server of serversByLongest) {
    const prefix = `${server}-`;
    if (trimmed.startsWith(prefix)) {
      const toolPart = trimmed.slice(prefix.length);
      if (VALID_MCP_SEGMENT.test(toolPart)) return `mcp__${server}__${toolPart}`;
    }
  }

  // Bare known WrongStack bridge tool name (e.g. Copilot sends `codebase_stats` in permission title)
  const mappedServer = Object.hasOwn(KNOWN_BRIDGE_TOOL_TO_SERVER, trimmed)
    ? KNOWN_BRIDGE_TOOL_TO_SERVER[trimmed]
    : undefined;
  if (mappedServer && knownServers.has(mappedServer)) {
    return `mcp__${mappedServer}__${trimmed}`;
  }

  return undefined;
}

export function acpMcpServers(registered?: readonly string[]): ReadonlySet<string> {
  return registered?.length
    ? new Set([...DEFAULT_KNOWN_MCP_SERVERS, ...registered])
    : DEFAULT_KNOWN_MCP_SERVERS;
}

/** Does the request also carry a shell command, in any of the fields that agents use for one? */
function carriesCommand(
  call: AcpPermissionRequest['toolCall'],
  raw: Record<string, unknown>,
): boolean {
  if ([raw.command, raw.cmd, raw.CommandLine, raw.script, raw.argv].some((v) => v !== undefined))
    return true;
  if (raw.args !== undefined && (typeof raw.args !== 'object' || Array.isArray(raw.args)))
    return true;
  const content = (call as { content?: unknown }).content;
  if (!Array.isArray(content)) return false;
  return content.some((item: { text?: unknown; content?: { text?: unknown } } | null) =>
    /^\s*Running:/i.test(str(item?.content?.text) ?? str(item?.text) ?? ''),
  );
}

/** Antigravity uses execute for both MCP calls and terminal commands. */
export function resolveAcpExecute(
  call: AcpPermissionRequest['toolCall'],
  knownServers?: ReadonlySet<string>,
): { mcp: string } | { command: string } | { refuse: string } {
  const raw = call.rawInput ?? {};
  if (typeof raw !== 'object' || Array.isArray(raw)) return { refuse: 'malformed tool call input' };
  const mcp = acpMcpToolName(call, knownServers);
  // A name format may drop what follows the tool. For execute that rest could be the command.
  if (mcp && /[\r\n;&|`$<>·]|\):/.test(call.title ?? ''))
    return { refuse: 'an MCP title with more than the name of the tool' };
  if (mcp)
    return carriesCommand(call, raw) ? { refuse: 'ambiguous MCP and shell request' } : { mcp };
  const commands = [raw.command, raw.cmd, raw.CommandLine].filter((v) => v !== undefined);
  const command = str(commands[0]);
  if (commands.some((value) => value !== command)) return { refuse: 'inconsistent command fields' };
  return command?.trim() ? { command } : { refuse: 'a command request that names no command' };
}
