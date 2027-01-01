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
function plainRecord(value: unknown): Record<string, unknown> | undefined {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined;
}

function sameJsonValue(left: unknown, right: unknown): boolean {
  if (Object.is(left, right)) return true;
  if (Array.isArray(left) || Array.isArray(right)) {
    if (!Array.isArray(left) || !Array.isArray(right) || left.length !== right.length) return false;
    return left.every((item, index) => sameJsonValue(item, right[index]));
  }
  const leftObj = plainRecord(left);
  const rightObj = plainRecord(right);
  if (!leftObj || !rightObj) return false;
  const leftKeys = Object.keys(leftObj);
  const rightKeys = Object.keys(rightObj);
  if (leftKeys.length !== rightKeys.length) return false;
  return leftKeys.every(
    (key) => Object.hasOwn(rightObj, key) && sameJsonValue(leftObj[key], rightObj[key]),
  );
}

function hasStructuredMcpKeys(record: Record<string, unknown>): boolean {
  // A single field such as Arguments can be an ordinary parameter of another MCP tool.
  return Object.hasOwn(record, 'ServerName') && Object.hasOwn(record, 'ToolName');
}

interface AntigravityMcpTarget {
  name: string;
  input: Record<string, unknown>;
}

function recordCarriesCommand(record: Record<string, unknown>): boolean {
  if (
    [record.command, record.cmd, record.CommandLine, record.script, record.argv].some(
      (v) => v !== undefined,
    )
  ) {
    return true;
  }
  if (
    record.args !== undefined &&
    (record.args === null || typeof record.args !== 'object' || Array.isArray(record.args))
  ) {
    return true;
  }
  return false;
}

/** Does the request also carry a shell command, in any of the fields that agents use for one? */
function carriesCommand(
  call: AcpPermissionRequest['toolCall'],
  raw: Record<string, unknown>,
): boolean {
  if (recordCarriesCommand(raw)) return true;
  const topArgs = (call as { args?: unknown }).args;
  if (topArgs !== undefined) {
    const argsRecord = plainRecord(topArgs);
    if (!argsRecord || recordCarriesCommand(argsRecord)) return true;
  }
  const content = (call as { content?: unknown }).content;
  if (!Array.isArray(content)) return false;
  return content.some((item: { text?: unknown; content?: { text?: unknown } } | null) =>
    /^\s*Running:/i.test(str(item?.content?.text) ?? str(item?.text) ?? ''),
  );
}

/**
 * Antigravity reports an MCP call with `kind: execute`, the title
 * `MCP Tool <tool>` and the server, tool and arguments in structured fields
 * (`ServerName`, `ToolName`, `Arguments`) of `rawInput`/`args`. Fail closed:
 * every supplied copy (including `_meta`) must agree, no shell command fields
 * may accompany the envelope, the server must be known or registered, and any
 * conflicting `title` or `name` is a refusal.
 */
function antigravityMcpTarget(
  call: AcpPermissionRequest['toolCall'],
  knownServers: ReadonlySet<string>,
): AntigravityMcpTarget | 'refuse' | undefined {
  const rawValue = call.rawInput;
  const topArgs = (call as { args?: unknown }).args;
  const rawRecord = plainRecord(rawValue);
  const argsRecord = plainRecord(topArgs);
  const callName = str((call as { name?: unknown }).name)?.trim();
  const title = str(call.title)?.trim();
  const meta = (
    call as {
      _meta?: {
        claudeCode?: unknown;
        mcp?: unknown;
      };
    }
  )._meta;
  const attempted = Boolean(
    (rawRecord && hasStructuredMcpKeys(rawRecord)) ||
      (argsRecord && hasStructuredMcpKeys(argsRecord)) ||
      callName === 'call_mcp_tool' ||
      (!meta?.mcp && !meta?.claudeCode && title?.startsWith('MCP Tool')),
  );
  if (!attempted) return undefined;
  if (rawValue !== undefined && !rawRecord) return 'refuse';
  if (topArgs !== undefined && !argsRecord) return 'refuse';
  if (carriesCommand(call, rawRecord ?? {})) return 'refuse';

  const sources = [rawRecord, argsRecord].filter(
    (value): value is Record<string, unknown> => value !== undefined,
  );
  if (sources.length === 0) return 'refuse';

  let server: string | undefined;
  let tool: string | undefined;
  let sawArguments: boolean | undefined;
  let comparedArgs: Record<string, unknown> | undefined;
  let input: Record<string, unknown> = {};
  for (const source of sources) {
    const sourceServer = str(source['ServerName']);
    const sourceTool = str(source['ToolName']);
    if (
      !sourceServer ||
      !sourceTool ||
      !VALID_MCP_SEGMENT.test(sourceServer) ||
      !VALID_MCP_SEGMENT.test(sourceTool) ||
      !knownServers.has(sourceServer)
    ) {
      return 'refuse';
    }
    if (server !== undefined && (server !== sourceServer || tool !== sourceTool)) return 'refuse';
    server = sourceServer;
    tool = sourceTool;
    const hasArgs = Object.hasOwn(source, 'Arguments');
    if (sawArguments !== undefined && sawArguments !== hasArgs) return 'refuse';
    sawArguments = hasArgs;
    if (hasArgs) {
      const args = plainRecord(source['Arguments']);
      if (!args) return 'refuse';
      if (comparedArgs !== undefined && !sameJsonValue(comparedArgs, args)) return 'refuse';
      comparedArgs = args;
      input = args;
    }
  }
  if (server === undefined || tool === undefined) return 'refuse';

  const canonical = `mcp__${server}__${tool}`;
  if (meta?.mcp !== undefined) {
    const mcpMeta = plainRecord(meta.mcp);
    if (!mcpMeta) return 'refuse';
    if (
      (mcpMeta['serverName'] !== undefined && str(mcpMeta['serverName']) !== server) ||
      (mcpMeta['server'] !== undefined && str(mcpMeta['server']) !== server) ||
      (mcpMeta['toolName'] !== undefined && str(mcpMeta['toolName']) !== tool) ||
      (mcpMeta['tool'] !== undefined && str(mcpMeta['tool']) !== tool)
    ) {
      return 'refuse';
    }
  }
  if (meta?.claudeCode !== undefined) {
    const claudeMeta = plainRecord(meta.claudeCode);
    if (!claudeMeta) return 'refuse';
    if (claudeMeta['toolName'] !== undefined && str(claudeMeta['toolName'])?.trim() !== canonical) {
      return 'refuse';
    }
  }
  if (
    callName !== undefined &&
    callName !== 'call_mcp_tool' &&
    callName !== tool &&
    callName !== canonical
  ) {
    return 'refuse';
  }
  if (title !== undefined) {
    const validTitle =
      title === 'call_mcp_tool' ||
      title === tool ||
      title === canonical ||
      /^MCP Tool\s+(\S+)$/.exec(title)?.[1] === tool ||
      title === `${server}/${tool}` ||
      title === `${server}:${tool}` ||
      title === `${server}.${tool}` ||
      title === `${server}__${tool}` ||
      title === `${tool} on ${server}`;
    if (!validTitle) return 'refuse';
  }
  return { name: canonical, input };
}

/**
 * The unwrapped `Arguments` of a structured MCP call (`{}` when the envelope
 * omits `Arguments`), or `'refuse'` when the envelope is malformed or mixed.
 */
export function acpMcpToolInput(
  call: AcpPermissionRequest['toolCall'],
  knownServers: ReadonlySet<string> = DEFAULT_KNOWN_MCP_SERVERS,
): Record<string, unknown> | 'refuse' | undefined {
  const target = antigravityMcpTarget(call, knownServers);
  if (target === undefined || target === 'refuse') return target;
  return target.input;
}

export function acpMcpToolName(
  call: AcpPermissionRequest['toolCall'],
  knownServers: ReadonlySet<string> = DEFAULT_KNOWN_MCP_SERVERS,
): string | undefined {
  const structured = antigravityMcpTarget(call, knownServers);
  if (structured === 'refuse') return undefined;
  if (structured !== undefined) return structured.name;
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

/** Antigravity uses execute for both MCP calls and terminal commands. */
export function resolveAcpExecute(
  call: AcpPermissionRequest['toolCall'],
  knownServers?: ReadonlySet<string>,
): { mcp: string; input?: Record<string, unknown> } | { command: string } | { refuse: string } {
  const raw = call.rawInput ?? {};
  if (typeof raw !== 'object' || Array.isArray(raw)) return { refuse: 'malformed tool call input' };
  const servers = knownServers ?? DEFAULT_KNOWN_MCP_SERVERS;
  const structured = antigravityMcpTarget(call, servers);
  if (structured === 'refuse') return { refuse: 'malformed or inconsistent MCP tool call' };
  const mcp = structured?.name ?? acpMcpToolName(call, servers);
  // A name format may drop what follows the tool. For execute that rest could be the command.
  if (mcp && /[\r\n;&|`$<>·]|\):/.test(call.title ?? ''))
    return { refuse: 'an MCP title with more than the name of the tool' };
  if (mcp) {
    if (carriesCommand(call, raw)) return { refuse: 'ambiguous MCP and shell request' };
    return structured?.input === undefined ? { mcp } : { mcp, input: structured.input };
  }
  const commands = [raw.command, raw.cmd, raw.CommandLine].filter((v) => v !== undefined);
  const command = str(commands[0]);
  if (commands.some((value) => value !== command)) return { refuse: 'inconsistent command fields' };
  return command?.trim() ? { command } : { refuse: 'a command request that names no command' };
}
