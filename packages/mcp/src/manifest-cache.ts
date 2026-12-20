/**
 * On-disk cache of MCP server capability manifests.
 *
 * Lazy-connect needs to register a server's tools WITHOUT spawning it. That is
 * only possible once we have seen the tool list at least once — so the first
 * successful connect persists the discovered `tools/list` here, and later boots
 * register resolver-backed wrappers straight from this cache.
 *
 * A `configHash` (over the connection-defining fields) is stored alongside the
 * tools so that changing a server's command/args/url/transport invalidates the
 * stale manifest and forces a fresh discovery connect.
 *
 * All operations are best-effort: a read miss or IO error simply means "no
 * cache", which falls back to a normal connect.
 */
import { createHash, randomBytes } from 'node:crypto';
import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import { mcpEnvPlaceholders } from './config-env.js';
import type { MCPTool } from './contracts.js';
import {
  type MCPPrompt,
  type MCPResource,
  type MCPResourceTemplate,
  type MCPServerMetadata,
  parseListPromptsResult,
  parseListResourcesResult,
  parseListResourceTemplatesResult,
  parseServerMetadata,
} from './protocol.js';

interface ManifestFile {
  version?: number | undefined;
  savedAt?: number;
  configHash: string;
  tools: MCPTool[];
  serverMetadata?: MCPServerMetadata | undefined;
  resources?: MCPResource[] | undefined;
  resourceTemplates?: MCPResourceTemplate[] | undefined;
  prompts?: MCPPrompt[] | undefined;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function isCachedTool(value: unknown): value is MCPTool {
  return (
    isRecord(value) &&
    typeof value['name'] === 'string' &&
    value['name'].trim().length > 0 &&
    (value['description'] === undefined || typeof value['description'] === 'string') &&
    isRecord(value['inputSchema']) &&
    (value['outputSchema'] === undefined || isRecord(value['outputSchema']))
  );
}

export interface MCPCapabilityManifest {
  tools: MCPTool[];
  serverMetadata?: MCPServerMetadata | undefined;
  resources?: MCPResource[] | undefined;
  resourceTemplates?: MCPResourceTemplate[] | undefined;
  prompts?: MCPPrompt[] | undefined;
}

/** Stable hash of the fields that define how/where we connect to a server. */
export function manifestConfigHash(
  cfg: {
    protocolMode?: string | undefined;
    transport: string;
    command?: string | undefined;
    args?: string[] | undefined;
    url?: string | undefined;
    env?: Record<string, string> | undefined;
    headers?: Record<string, string> | undefined;
    bearerTokenEnv?: string | undefined;
    passthroughEnv?: string[] | undefined;
  },
  cwd = process.cwd(),
): string {
  const placeholders = mcpEnvPlaceholders(cfg);
  const basis = JSON.stringify({
    cwd: cfg.transport === 'stdio' ? path.resolve(cwd) : null,
    protocolMode: cfg.protocolMode ?? 'auto',
    transport: cfg.transport,
    command: cfg.command ?? null,
    args: cfg.args ?? null,
    url: cfg.url ?? null,
    env: sortedEntries(cfg.env),
    headers: sortedEntries(cfg.headers),
    bearerTokenEnv: cfg.bearerTokenEnv ?? null,
    ...(cfg.bearerTokenEnv ? { bearerToken: process.env[cfg.bearerTokenEnv.trim()] ?? null } : {}),
    passthroughEnv: passthroughEntries(cfg.passthroughEnv),
    ...(placeholders.length > 0 ? { placeholderEnv: passthroughEntries(placeholders) } : {}),
  });
  return createHash('sha256').update(basis).digest('hex').slice(0, 16);
}

function sortedEntries(values: Record<string, string> | undefined): [string, string][] | null {
  return values
    ? Object.entries(values).sort(([left], [right]) => left.localeCompare(right))
    : null;
}

function passthroughEntries(names: string[] | undefined): [string, string | null][] | null {
  return names ? [...new Set(names)].sort().map((name) => [name, process.env[name] ?? null]) : null;
}

// A 255-byte filename component must also fit `.json.<pid>.<12 hex>.tmp`.
// Reserve ten decimal digits for the PID so identity never depends on the writer.
const MAX_LEGACY_NAME_CHARS = 222;

/** Filesystem-safe file name for a server within the manifest cache dir. */
function manifestFile(cacheDir: string, name: string): string {
  const safe = name.replace(/[^a-zA-Z0-9._-]/g, '_');
  // Preserve legacy paths only for short, already-safe lowercase names. A lossy
  // sanitizer makes `team/api` collide with `team_api`, and Windows makes
  // `Team.json` collide with `team.json`. Longer names need the bounded hash
  // path or the atomic temporary filename exceeds the filesystem limit.
  if (safe === name && name === name.toLowerCase() && name.length <= MAX_LEGACY_NAME_CHARS) {
    return path.join(cacheDir, 'mcp-tools', `${safe}.json`);
  }
  const identity = createHash('sha256').update(name).digest('hex');
  // A separate namespace prevents a literal lowercase server name from
  // claiming the filename generated for an unsafe or case-sensitive name.
  return path.join(cacheDir, 'mcp-tools', 'identities', `${identity}.json`);
}

/**
 * Read a server's cached tools. Returns null when there is no cache or when the
 * stored `configHash` no longer matches (server config changed → stale).
 */
export async function readManifest(
  cacheDir: string,
  name: string,
  configHash: string,
): Promise<MCPTool[] | null> {
  const manifest = await readCapabilityManifest(cacheDir, name, configHash);
  return manifest?.tools ?? null;
}

/**
 * Read a complete capability manifest. Legacy tools-only files are accepted and
 * upgraded in memory, so existing lazy caches remain valid.
 */
export async function readCapabilityManifest(
  cacheDir: string,
  name: string,
  configHash: string,
): Promise<MCPCapabilityManifest | null> {
  try {
    const raw = await fs.readFile(manifestFile(cacheDir, name), 'utf8');
    const parsed = JSON.parse(raw) as ManifestFile;
    const savedAt =
      parsed.savedAt ??
      (parsed.version === undefined || parsed.version === 2
        ? Math.floor((await fs.stat(manifestFile(cacheDir, name))).mtimeMs)
        : undefined);
    if (
      parsed.configHash !== configHash ||
      !Number.isSafeInteger(savedAt) ||
      typeof savedAt !== 'number' ||
      savedAt > Date.now() ||
      Date.now() - savedAt >= 86_400_000 ||
      !Array.isArray(parsed.tools) ||
      !parsed.tools.every(isCachedTool)
    )
      return null;
    return {
      tools: parsed.tools,
      serverMetadata:
        parsed.serverMetadata === undefined
          ? undefined
          : parseServerMetadata(parsed.serverMetadata),
      resources:
        parsed.resources === undefined
          ? undefined
          : parseListResourcesResult({ resources: parsed.resources }).resources,
      resourceTemplates:
        parsed.resourceTemplates === undefined
          ? undefined
          : parseListResourceTemplatesResult({ resourceTemplates: parsed.resourceTemplates })
              .resourceTemplates,
      prompts:
        parsed.prompts === undefined
          ? undefined
          : parseListPromptsResult({ prompts: parsed.prompts }).prompts,
    };
  } catch {
    return null;
  }
}

/** Persist a server's discovered tools. Best-effort — IO errors are swallowed. */
export async function writeManifest(
  cacheDir: string,
  name: string,
  configHash: string,
  tools: MCPTool[],
): Promise<void> {
  const previous = await readCapabilityManifest(cacheDir, name, configHash);
  await writeCapabilityManifest(cacheDir, name, configHash, {
    ...previous,
    tools,
  });
}

/** Persist a complete capability manifest using an atomic replace. */
export async function writeCapabilityManifest(
  cacheDir: string,
  name: string,
  configHash: string,
  manifest: MCPCapabilityManifest,
): Promise<void> {
  try {
    const file = manifestFile(cacheDir, name);
    await fs.mkdir(path.dirname(file), { recursive: true });
    const body: ManifestFile = { version: 3, savedAt: Date.now(), configHash, ...manifest };
    // Process-unique temp name so two WrongStack processes (e.g. CLI + TUI, or
    // parallel sessions) writing the same server's manifest can't share one
    // `${file}.tmp` and rename each other's half-written file into place.
    const tmp = `${file}.${process.pid}.${randomBytes(6).toString('hex')}.tmp`;
    try {
      await fs.writeFile(tmp, JSON.stringify(body, null, 2), 'utf8');
      await fs.rename(tmp, file);
    } catch (err) {
      // Clean up our own temp file on failure; a unique name is never reused.
      await fs.rm(tmp, { force: true });
      throw err;
    }
  } catch {
    // best-effort cache — a write failure just means a cold discovery next boot
  }
}
