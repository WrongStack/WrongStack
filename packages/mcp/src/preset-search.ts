/**
 * preset-search — read-only search over MCP server presets.
 *
 * Pure: it takes a name → config record and returns plain hits. It never
 * writes configuration, never spawns a process and never touches the network,
 * so it is safe to run on any catalog, including one supplied by the user.
 * Catalog text (names, descriptions) is data for display only.
 *
 * Besides matching, every hit reports how the server's executable is pinned:
 * a preset that runs `npx -y <package>` with no exact version re-resolves
 * the package on every start, so the code that runs can change without any
 * change to the preset. That is the supply-chain property a registry
 * installer must fix, and `wstack mcp search` makes it visible today.
 */
import type { MCPServerConfig } from '@wrongstack/contracts/types/config';

/**
 * - `pinned`   — a package runner with an exact `name@x.y.z` version
 * - `unpinned` — a package runner with no version, a tag or a range
 * - `remote`   — an HTTP/SSE endpoint; the server operator controls the code
 * - `local`    — a command that is not a package runner (a local binary)
 */
export type McpPinState = 'pinned' | 'unpinned' | 'remote' | 'local';

export interface McpPresetHit {
  name: string;
  description: string;
  transport: string;
  pin: McpPinState;
  /** The package spec a runner would fetch, when there is one. */
  packageSpec?: string;
}

const NODE_RUNNERS = new Set(['npx', 'bunx', 'pnpx']);
const PYTHON_RUNNERS = new Set(['uvx']);
const EXACT_NODE_VERSION = /^(?:@[^/\s]+\/)?[^@/\s]+@\d+\.\d+\.\d+(?:[-+][0-9A-Za-z.-]+)?$/;
// `name==1.2.3` (PEP 440 exact pin) or `name@1.2.3`, with optional extras.
const EXACT_PYTHON_VERSION =
  /^[A-Za-z0-9][A-Za-z0-9._-]*(?:\[[^\]]+\])?(?:==|@)\d+(?:\.\d+)*[0-9A-Za-z.+-]*$/;

function commandName(command: string): string {
  const base = command.split(/[\\/]/).pop() ?? command;
  return base.replace(/\.(cmd|exe|bat)$/i, '').toLowerCase();
}

function packageSpecOf(args: readonly string[], command: string): string | undefined {
  // `uvx --from <spec> <command>` names the package in the `--from` value.
  if (PYTHON_RUNNERS.has(command)) {
    const from = args.indexOf('--from');
    if (from >= 0 && args[from + 1] !== undefined) return args[from + 1];
  }
  return args.find((arg) => !arg.startsWith('-'));
}

/** Classify how a server's executable is pinned. Never throws. */
export function mcpPinState(config: MCPServerConfig): {
  pin: McpPinState;
  packageSpec?: string;
} {
  if (config.transport !== 'stdio') return { pin: 'remote' };
  const command = typeof config.command === 'string' ? commandName(config.command) : '';
  const node = NODE_RUNNERS.has(command);
  if (!node && !PYTHON_RUNNERS.has(command)) return { pin: 'local' };
  const spec = packageSpecOf(Array.isArray(config.args) ? config.args : [], command);
  if (spec === undefined) return { pin: 'unpinned' };
  const exact = (node ? EXACT_NODE_VERSION : EXACT_PYTHON_VERSION).test(spec);
  return { pin: exact ? 'pinned' : 'unpinned', packageSpec: spec };
}

/**
 * Case-insensitive search over preset names and descriptions. Every
 * whitespace-separated term must match. A name match ranks before a
 * description-only match; ties sort by name. An empty query lists everything.
 */
export function searchMcpPresets(
  servers: Readonly<Record<string, MCPServerConfig>>,
  query: string,
): McpPresetHit[] {
  const terms = query.toLowerCase().split(/\s+/).filter(Boolean);
  const hits: Array<{ rank: number; hit: McpPresetHit }> = [];
  for (const [name, config] of Object.entries(servers)) {
    const description = typeof config.description === 'string' ? config.description : '';
    const haystackName = name.toLowerCase();
    const haystack = `${haystackName} ${description.toLowerCase()}`;
    if (!terms.every((term) => haystack.includes(term))) continue;
    const rank = terms.length === 0 ? 1 : terms.every((t) => haystackName.includes(t)) ? 0 : 1;
    const { pin, packageSpec } = mcpPinState(config);
    hits.push({
      rank,
      hit: {
        name,
        description,
        transport: String(config.transport),
        pin,
        ...(packageSpec !== undefined ? { packageSpec } : {}),
      },
    });
  }
  hits.sort((a, b) => a.rank - b.rank || a.hit.name.localeCompare(b.hit.name));
  return hits.map((entry) => entry.hit);
}
