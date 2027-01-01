/**
 * `--mcp-config <file|json>` (repeatable; documents merge, a later server of
 * the same name wins) and `--strict-mcp-config`: MCP servers for this process
 * only, never written to config.
 *
 * Accepts Claude Code's `.mcp.json` shape (`{"mcpServers": {name: {type,
 * command, args, env, url, headers}}}`) as well as WrongStack's own
 * `MCPServerConfig` (`transport: 'stdio' | 'sse' | 'streamable-http'`), with or
 * without the `mcpServers` wrapper. An entry with neither `type` nor
 * `transport` is stdio when it has a `command`, and otherwise falls through to
 * the bundled preset of the same name (`{"github": {}}`).
 */
import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import type { MCPServerConfig } from '@wrongstack/contracts/types';
import { repeatedFlagValues } from '../arg-parser.js';

export type LaunchMcpServers = Record<string, Partial<MCPServerConfig>>;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function stringRecord(value: unknown, where: string): Record<string, string> | undefined {
  if (value === undefined) return undefined;
  if (!isRecord(value) || Object.values(value).some((v) => typeof v !== 'string')) {
    throw new Error(`${where} must be an object of strings`);
  }
  return value as Record<string, string>;
}

const LEGACY_PROTOCOL_REVISIONS = new Set(['2024-11-05', '2025-03-26', '2025-06-18']);
const VALID_PROTOCOL_MODES = new Set(['auto', 'modern', 'legacy']);

/**
 * Normalize one server entry (Claude Code `type`, `.mcp.json` `protocol`, or
 * WrongStack `transport`/`protocolMode` form). Throws with the server name on
 * anything unusable. The result carries no `enabled` decision — callers own that.
 */
export function normalizeMcpServerEntry(name: string, raw: unknown): Partial<MCPServerConfig> {
  if (!isRecord(raw)) throw new Error(`server "${name}" must be an object`);
  const where = `server "${name}"`;
  const {
    type,
    transport: rawTransport,
    protocol: rawProtocol,
    protocolMode: rawProtocolMode,
    ...rest
  } = raw;
  let transport: MCPServerConfig['transport'] | undefined;
  if (rawTransport !== undefined) {
    if (rawTransport === 'http') {
      transport = 'streamable-http';
    } else if (
      rawTransport === 'stdio' ||
      rawTransport === 'sse' ||
      rawTransport === 'streamable-http'
    ) {
      transport = rawTransport;
    } else {
      throw new Error(`${where}: unknown transport "${String(rawTransport)}"`);
    }
  } else if (type !== undefined) {
    if (type === 'http' || type === 'streamable-http') transport = 'streamable-http';
    else if (type === 'sse' || type === 'stdio') transport = type;
    else throw new Error(`${where}: unknown type "${String(type)}"`);
  } else if (typeof rest['command'] === 'string') {
    transport = 'stdio';
  } else if (typeof rest['url'] === 'string') {
    transport = 'streamable-http';
  }
  if (transport === 'stdio' && typeof rest['command'] !== 'string') {
    throw new Error(`${where}: stdio needs a "command"`);
  }
  if ((transport === 'sse' || transport === 'streamable-http') && typeof rest['url'] !== 'string') {
    throw new Error(`${where}: ${transport} needs a "url"`);
  }
  if (rest['args'] !== undefined && !Array.isArray(rest['args'])) {
    throw new Error(`${where}: "args" must be an array`);
  }
  let protocolMode: MCPServerConfig['protocolMode'];
  if (rawProtocolMode !== undefined) {
    if (typeof rawProtocolMode !== 'string' || !VALID_PROTOCOL_MODES.has(rawProtocolMode)) {
      throw new Error(`${where}: unknown protocolMode "${String(rawProtocolMode)}"`);
    }
    protocolMode = rawProtocolMode as MCPServerConfig['protocolMode'];
  } else if (rawProtocol !== undefined) {
    if (rawProtocol === '2026-07-28') {
      protocolMode = 'modern';
    } else if (typeof rawProtocol === 'string' && LEGACY_PROTOCOL_REVISIONS.has(rawProtocol)) {
      protocolMode = 'legacy';
    } else {
      throw new Error(`${where}: unknown protocol "${String(rawProtocol)}"`);
    }
  }
  const env = stringRecord(rest['env'], `${where} "env"`);
  const headers = stringRecord(rest['headers'], `${where} "headers"`);
  return {
    ...(rest as Partial<MCPServerConfig>),
    ...(transport ? { transport } : {}),
    ...(protocolMode ? { protocolMode } : {}),
    ...(env ? { env } : {}),
    ...(headers ? { headers } : {}),
  };
}

/** Parse a document already read from disk or given inline. */
export function parseLaunchMcpServers(text: string, source: string): LaunchMcpServers {
  let doc: unknown;
  try {
    // A leading UTF-8 BOM (PowerShell 5 `Set-Content -Encoding UTF8`, Notepad)
    // is ignorable per RFC 8259; config loading strips it the same way.
    doc = JSON.parse(text.replace(/^\uFEFF/, ''));
  } catch (err) {
    throw new Error(`--mcp-config: ${source} is not valid JSON (${(err as Error).message})`);
  }
  if (!isRecord(doc)) throw new Error(`--mcp-config: ${source} must be a JSON object`);
  const servers = isRecord(doc['mcpServers']) ? doc['mcpServers'] : doc;
  const out: LaunchMcpServers = {};
  for (const [name, raw] of Object.entries(servers)) {
    if (name === '$schema' && typeof raw === 'string') continue;
    try {
      // Named on the command line: the operator asked for it to run.
      Object.defineProperty(out, name, {
        value: { ...normalizeMcpServerEntry(name, raw), enabled: true },
        enumerable: true,
        writable: true,
        configurable: true,
      });
    } catch (err) {
      throw new Error(`--mcp-config: ${source}: ${(err as Error).message}`);
    }
  }
  return out;
}

async function resolveOneMcpConfig(value: string, cwd: string): Promise<LaunchMcpServers> {
  const trimmed = value.trim();
  if (!trimmed) throw new Error('--mcp-config needs a JSON file path or an inline JSON object');
  if (trimmed.startsWith('{')) return parseLaunchMcpServers(trimmed, 'inline JSON');
  const file = path.resolve(cwd, trimmed);
  let text: string;
  try {
    text = await fs.readFile(file, 'utf8');
  } catch (err) {
    const reason = (err as NodeJS.ErrnoException).code ?? String(err);
    throw new Error(`--mcp-config: cannot read ${file} (${reason})`);
  }
  return parseLaunchMcpServers(text, file);
}

/**
 * Resolve the flag: inline JSON when the value starts with `{`, otherwise a
 * path relative to `cwd`. `undefined` when the flag is absent. The flag may be
 * given more than once; the documents are merged in command-line order, and a
 * server defined in a later document replaces one of the same name from an
 * earlier one.
 */
export async function resolveLaunchMcpServers(
  flags: Readonly<Record<string, string | boolean>>,
  cwd: string,
): Promise<LaunchMcpServers | undefined> {
  const values = repeatedFlagValues(flags, 'mcp-config');
  if (values.length === 0) return undefined;
  let merged: LaunchMcpServers = {};
  for (const value of values) merged = { ...merged, ...(await resolveOneMcpConfig(value, cwd)) };
  return merged;
}

/**
 * The server set this process starts: config servers (unless strict) with the
 * launch servers layered on top — a launch entry replaces a config entry of the
 * same name rather than merging into it.
 */
export function effectiveMcpServers(
  configured: Readonly<Record<string, Partial<MCPServerConfig>>> | undefined,
  launch: LaunchMcpServers | undefined,
  strict: boolean,
): Record<string, Partial<MCPServerConfig>> {
  return { ...(strict ? {} : (configured ?? {})), ...(launch ?? {}) };
}
