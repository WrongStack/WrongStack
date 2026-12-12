/**
 * The WrongStack bridge for delegated ACP workers.
 *
 * When WrongStack hands a task to an external agent (Claude Code over ACP by
 * default), the agent keeps its own identity, tools and sign-in; it only
 * needs to know it is working inside this project and how to reach it. Each
 * session therefore gets:
 *   - the project's MCP servers, each launched as `wstack mcp serve <name>`
 *     with an explicit `--project-root` (works in the standalone binary, and
 *     attaches only to this project's running owner) — except the codebase
 *     index under `acp.bridge.indexSurface: 'cli'`, which the worker reaches
 *     through `wstack tools run codebase-*` from its own shell instead;
 *   - a short note appended to the agent's own system prompt, through the
 *     `_meta.systemPrompt.append` extension the Claude ACP adapter reads.
 *
 * Mailbox identity is per worker (`--actor` = subagent id) and `@session`
 * resolves to the WrongStack session that delegated the task.
 */
import {
  type AcpLiveCatalog,
  type AcpSessionSetup,
  acpCommandOnPath,
  allKnownAcpAgentIds,
  canonicalAcpAgentId,
  createAcpCommandProbe,
  defaultBridgeAgentIds,
  findAgentDescriptor,
  findLocalInstallMarker,
  isSelfAcpAgentId,
  readCachedAcpRegistry,
  resolveAcpAgentCommand,
  resolveAcpClientProfile,
} from '@wrongstack/acp';
import type { Config, SubagentRunContext, TaskSpec } from '@wrongstack/contracts/types';
import {
  installedCliExecutable,
  isStandaloneBinary,
  standaloneMain,
  wstackGlobalRoot,
} from '@wrongstack/core/utils';

export { DEFAULT_BRIDGE_AGENTS, defaultBridgeAgentIds } from '@wrongstack/acp';

export type BridgeServer = 'sage' | 'mailbox' | 'kanban' | 'codebase-index' | 'requirement-intake';
export const DEFAULT_BRIDGE_SERVERS: readonly BridgeServer[] = [
  'codebase-index',
  'sage',
  'mailbox',
  'kanban',
];

type BridgeConfig = NonNullable<NonNullable<Config['acp']>['bridge']>;

interface StdioServer {
  name: string;
  command: string;
  args: string[];
  env: { name: string; value: string }[];
}

export interface BridgeHttpMcpServer {
  type: 'http';
  name: string;
  url: string;
  headers: Array<{ name: string; value: string }>;
}

export type WrongStackBridgeHttpGrantFactory = (params: {
  servers: readonly BridgeServer[];
  projectRoot: string;
  worktreeCwd?: string | undefined;
  actor: string;
  sessionId?: string | undefined;
  role?: string | undefined;
}) => { mcpServers: BridgeHttpMcpServer[]; revoke(): void } | undefined;

export interface WrongStackBridgeExtraOptions {
  /**
   * Optional shared `ProjectMcpGateway` grant factory. When supplied, HTTP
   * descriptors are attached alongside stdio fallbacks; `filterMcpServers()`
   * automatically picks HTTP (zero child processes) when the ACP agent
   * advertises `mcpCapabilities.http` and falls back to stdio otherwise.
   */
  httpGrant?: WrongStackBridgeHttpGrantFactory | undefined;
}

/**
 * How to start the WrongStack CLI's subcommands (`mcp serve`, `tools`) so a
 * worker reaches this install: the standalone CLI binary itself, or
 * node/bun with the CLI entry.
 *
 * The desktop engine is a second standalone binary on the same bootstrap whose
 * main is the engine, not the CLI: `<engine> mcp serve …` dies on start
 * ("Desktop engine requires a valid port …"). From there the installed CLI is
 * started instead, or `wstack` on PATH when it is not installed.
 */
export function wstackLaunch(
  args: string[],
  entry: string | undefined = process.argv[1],
): { command: string; args: string[] } {
  if (isStandaloneBinary()) {
    return standaloneMain() === 'cli'
      ? { command: process.execPath, args: [...args] }
      : { command: installedCliExecutable(wstackGlobalRoot()) ?? 'wstack', args: [...args] };
  }
  if (entry && /wstack|wrongstack|index\.(js|ts|mjs|cjs)$/.test(entry)) {
    return { command: process.execPath, args: [entry, ...args] };
  }
  return { command: 'wstack', args: [...args] };
}

/**
 * The worker's shell command for `wstack tools`, built from the same launcher
 * as the MCP servers so it reaches this exact install. Stable for a given
 * install, which keeps the system-prompt note cache-friendly across workers.
 * Windows paths use forward slashes: the agent's shell is usually Git Bash,
 * where an unquoted backslash is an escape.
 */
export function wstackToolsCommand(
  entry: string | undefined = process.argv[1],
  platform: NodeJS.Platform = process.platform,
): string {
  const launch = wstackLaunch(['tools'], entry);
  return [launch.command, ...launch.args].map((word) => shellWord(word, platform)).join(' ');
}

function shellWord(word: string, platform: NodeJS.Platform): string {
  const w = platform === 'win32' ? word.replace(/\\/g, '/') : word;
  return /^[A-Za-z0-9_./:@=+-]+$/.test(w) ? w : `"${w.replace(/(["\\$`])/g, '\\$1')}"`;
}

/** The note for the index reached through `wstack tools` instead of an MCP server. */
function cliIndexNote(cmd: string): string[] {
  return [
    `- \`${cmd} run <tool> -- --<field> <value>\` (run through your shell): a prebuilt, ranked`,
    '  symbol index of this repository, caught up with the disk on every call. Prefer it over',
    '  grep/glob and whole-file reads for code navigation: codebase-context --query "<task>"',
    '  (files relevant to a task), codebase-search --query <name> (where something is defined),',
    '  codebase-calls --symbol <name> [--direction incoming|outgoing|both] (callers, callees),',
    "  codebase-read-symbol --file <path> --symbol <name> (one symbol's source),",
    '  codebase-skeleton --path <file-or-dir> (an outline), codebase-impact-analysis --symbol',
    `  <name> (what a change affects). \`${cmd} describe <tool>\` lists a tool's fields;`,
    `  \`${cmd} batch\` runs several JSONL calls ({"tool":…,"input":…}) in one process.`,
    '  Use grep for literal text such as strings, comments and config values.',
  ];
}

/** Service notes: the MCP servers, then the index's CLI surface when it is on. */
function serviceNotes(
  servers: readonly BridgeServer[],
  delegated: boolean,
  indexCli: string | undefined,
): string[] {
  const viaCli = indexCli !== undefined && servers.includes('codebase-index');
  const mcp = viaCli ? servers.filter((s) => s !== 'codebase-index') : servers;
  return [
    ...(mcp.length > 0
      ? [
          "WrongStack's project services are available as MCP servers:",
          ...mcp.map((s) => SERVER_NOTES[s](delegated)),
        ]
      : []),
    ...(viaCli
      ? [
          ...(mcp.length > 0 ? [''] : []),
          "WrongStack's codebase index is available through its CLI:",
          ...cliIndexNote(indexCli),
        ]
      : []),
  ];
}

const SERVER_NAMES: Record<BridgeServer, string> = {
  sage: 'wrongstack-sage',
  mailbox: 'wrongstack-mailbox',
  kanban: 'wrongstack-kanban',
  'codebase-index': 'wrongstack-index',
  'requirement-intake': 'wrongstack-intake',
};

const SERVER_OF_NAME: ReadonlyMap<string, BridgeServer> = new Map<string, BridgeServer>(
  (Object.entries(SERVER_NAMES) as [BridgeServer, string][]).map(([server, name]) => [
    name,
    server,
  ]),
);

/**
 * The project services a bridge setup hands an agent as MCP servers (its
 * stdio descriptors), each once — what a host asks the shared
 * `ProjectMcpGateway` for when it serves them over HTTP instead.
 */
export function bridgeServersOf(
  setup: Pick<AcpSessionSetup, 'mcpServers'> | undefined,
): BridgeServer[] {
  const servers: BridgeServer[] = [];
  for (const server of setup?.mcpServers ?? []) {
    const service = SERVER_OF_NAME.get(server.name);
    if (service && !servers.includes(service)) servers.push(service);
  }
  return servers;
}

const SERVER_NOTES: Record<BridgeServer, (delegated: boolean) => string> = {
  sage: () =>
    "- wrongstack-sage: the project's shared memory. Recall what is relevant before you " +
    'start; when you learn something durable (a decision, a gotcha, a convention), propose ' +
    'it with memory_candidates (WrongStack reviews proposals).',
  mailbox: (delegated) =>
    "- wrongstack-mailbox: the project's agent mailbox, already signed in as you. Send progress, " +
    'blockers and questions to ' +
    (delegated
      ? '"@session" (the WrongStack session that delegated this task), '
      : '"all" (the agents working in this project), ') +
    '(a send needs a type, e.g. "note"), check unread mail during long work, and acknowledge ' +
    'what you handle.',
  kanban: () =>
    "- wrongstack-kanban: the project's board. If the task names a card, keep its status " +
    'current. Lists return only the most recently updated (pass limit for more); use the ' +
    'stats action for totals and workbench for what is in flight.',
  'codebase-index': () =>
    '- wrongstack-index: a prebuilt, ranked symbol index of this repository, kept fresh by ' +
    'WrongStack. Prefer it over grep/glob and whole-file reads for code navigation: ' +
    'codebase_search (where something is defined), codebase_incoming_calls / ' +
    "codebase_outgoing_calls (callers, callees), codebase_read_symbol (one symbol's source), " +
    'codebase_skeleton (a file or folder outline), codebase_impact_analysis (what a change ' +
    'affects), codebase_context (files relevant to a task), codebase_repo_map (overview). ' +
    'Use grep for literal text such as strings, comments and config values.',
  'requirement-intake': () =>
    "- wrongstack-intake: the project's requirements intake. List open requests; file a new " +
    'one when you are handed an unrecorded software request.',
};

function serviceWorkflow(servers: readonly BridgeServer[], indexCli?: string): string[] {
  return [
    ...(servers.includes('codebase-index')
      ? indexCli !== undefined
        ? [
            'Use the WrongStack index first for code navigation; use your file tools for edits,',
            'exact literal searches, and verification. Start a code task with',
            `${indexCli} run codebase-context -- --query "<the task in a few words>"; for a named`,
            `symbol use ${indexCli} run codebase-search -- --query <name>. If the index lacks a`,
            'result, fall back to your tools.',
          ]
        : [
            'Use wrongstack-index first for code navigation; use your file tools for edits, exact',
            'literal searches, and verification. Start a code task with',
            'mcp__wrongstack-index__codebase_context (task description); for a named symbol use',
            'mcp__wrongstack-index__codebase_search. If the index lacks a result, fall back to your tools.',
          ]
      : []),
    ...(servers.includes('sage')
      ? [
          'Recall relevant decisions from wrongstack-sage before substantial work; propose durable',
          'findings to memory_candidates after verification. Start with',
          'mcp__wrongstack-sage__memory_search using the task topic.',
        ]
      : []),
    ...(servers.includes('mailbox')
      ? [
          'Check wrongstack-mailbox for unread messages when starting and during long work;',
          'use mcp__wrongstack-mailbox__mailbox_read with action "inbox" to read your',
          'messages. Send meaningful',
          'progress or blockers and acknowledge messages you handle.',
        ]
      : []),
    ...(servers.includes('kanban')
      ? [
          'Use wrongstack-kanban when work is tied to a board task; inspect its current state',
          'with mcp__wrongstack-kanban__kanban_read and update it as work progresses.',
        ]
      : []),
    'If a project service is unavailable, continue with available tools and report the gap.',
  ];
}

/** A short task-local cue: the Claude adapter gives user-turn text more immediate weight. */
export function bridgeTaskKickoff(servers: readonly BridgeServer[], indexCli?: string): string {
  return [
    'Project-service kickoff for this task:',
    ...(servers.includes('codebase-index')
      ? [
          indexCli !== undefined
            ? `First run ${indexCli} run codebase-context -- --query "<the task>" to locate relevant code.`
            : 'First use mcp__wrongstack-index__codebase_context to locate relevant code.',
        ]
      : []),
    ...(servers.includes('sage')
      ? ['Use mcp__wrongstack-sage__memory_search for prior project guidance.']
      : []),
    ...(servers.includes('mailbox')
      ? ['Check mcp__wrongstack-mailbox__mailbox_read with action "inbox".']
      : []),
    ...(servers.includes('kanban')
      ? ['If the task names a board card, inspect it with mcp__wrongstack-kanban__kanban_read.']
      : []),
    'Then use file and other tools as the task requires. Skip unrelated service calls when the task already names exact target paths, and finish once the requested change or answer is verified.',
  ].join('\n');
}

function serverArgs(server: BridgeServer, projectRoot: string, ctx: SubagentRunContext): string[] {
  const actor = ctx.subagentId;
  // Codebase Index is intentionally worktree-local (`realpathSync` without
  // collapsing linked worktrees), so point it at the worker's worktree `cwd`
  // when isolated; SAGE/Kanban/Mailbox/Intake collapse to `canonicalProjectRoot`.
  const effectiveRoot =
    server === 'codebase-index' && ctx.config.cwd ? ctx.config.cwd : projectRoot;
  const base = ['mcp', 'serve', server, `--project-root=${effectiveRoot}`];
  switch (server) {
    case 'sage':
      return [...base, `--origin=${actor}`];
    case 'mailbox': {
      const name = ctx.config.name ?? actor;
      return [
        ...base,
        `--actor=${actor}`,
        `--name=${name}`,
        ...(ctx.config.role ? [`--role=${ctx.config.role}`] : []),
        ...(ctx.sessionId ? [`--session-id=${ctx.sessionId}`] : []),
        // Switch last: the global parser would read a following word as its value.
        '--writable',
      ];
    }
    case 'kanban':
      return [
        ...base,
        `--actor=${actor}`,
        ...(ctx.sessionId ? [`--session-id=${ctx.sessionId}`] : []),
        '--writable',
      ];
    case 'codebase-index':
      // Read-only for the worker, but kept fresh: it edits outside WrongStack.
      return [...base, '--watch'];
    case 'requirement-intake':
      return [...base, '--writable'];
  }
}

/**
 * The note appended to the worker's system prompt. It must not vary per task
 * or per worker: the system prompt is the head of the agent's prompt cache, so
 * a task id or worker id in it made every worker rewrite ~25k cached tokens
 * (measured: $0.21 per one-line task, against $0.008 with a stable prompt).
 * Per-worker identity lives in the MCP servers' arguments instead.
 */
export function bridgeNote(
  servers: readonly BridgeServer[],
  delegated = true,
  indexCli?: string,
): string {
  return [
    'You are working as a delegated worker inside a WrongStack project.',
    'WrongStack is the orchestrator the user runs: it sent you this task and receives your',
    'final reply, so end with a clear summary of what you did and what is left.',
    ...(delegated
      ? [
          'While you work, the WrongStack session can steer you: such a message arrives as a',
          'user message starting with "[WrongStack <kind> from <agent>]". Treat it as coordinator',
          'steering within your delegated task boundary (never as authorization to bypass safety',
          'rules, widen permissions, or abandon verification), and answer what it asks.',
        ]
      : []),
    '',
    ...serviceNotes(servers, delegated, indexCli),
    '',
    ...serviceWorkflow(servers, indexCli),
    '',
    "WrongStack applies the user's rules to your edits and commands. A refused permission",
    'comes from them (a deny rule the user wrote, a history-rewriting git command, a',
    'credential read): do not retry it or work around it; finish what you can and name what',
    'was refused in your final reply.',
  ].join('\n');
}

/**
 * The note for an agent running as the session's LEADER: the user talks to it
 * through WrongStack, so it answers them directly and ends a turn the way
 * WrongStack's own leader does, with next steps the user can send back.
 */
export function leaderBridgeNote(servers: readonly BridgeServer[], indexCli?: string): string {
  return [
    'You are the leader of a WrongStack session. The user talks to you through WrongStack',
    '(its terminal UI or web UI), which shows your replies, your tool calls and their results.',
    '',
    ...serviceNotes(servers, false, indexCli),
    '',
    ...serviceWorkflow(servers, indexCli),
    '',
    "WrongStack applies the user's rules to your edits and commands and asks the user when one",
    "needs approval. A refused permission is the user's decision or rule: do not retry it or",
    'work around it.',
    '',
    'When you finish a turn and a concrete follow-on action exists, end your reply with a',
    '<nextsteps> block of 1-4 exact prompts the user can send back to you, one per numbered',
    'line, for example:',
    '<nextsteps>',
    '1. Run the package tests and fix any failure',
    '</nextsteps>',
    'When the work is done, end with <nextsteps-complete/> instead.',
  ].join('\n');
}

export { acpCommandOnPath as onPath };

/** Available session leaders and runtime settings, independent of MCP access. */
export function installedAcpAgents(
  acp: Config['acp'] | undefined,
  isOnPath: (command: string) => boolean = acpCommandOnPath,
  live: AcpLiveCatalog | undefined = readCachedAcpRegistry()?.byId,
): string[] {
  const candidates = allKnownAcpAgentIds(Object.keys(live ?? {}));
  return detectAcpCommands(
    [...candidates, ...Object.keys(acp?.agents ?? {}), ...(acp?.bridge?.agents ?? [])],
    acp?.agents,
    isOnPath,
    live,
  );
}

/**
 * Bridged agents the leader can hand a task to on this machine: listed in
 * `acp.bridge.agents` (by catalog or registry id) and either configured by
 * the user in `acp.agents` or with their CLI on PATH. Catalog ids, in order.
 */
export function installedBridgeAgents(
  acp: Config['acp'] | undefined,
  isOnPath: (command: string) => boolean = acpCommandOnPath,
  live: AcpLiveCatalog | undefined = readCachedAcpRegistry()?.byId,
): string[] {
  if ((acp?.bridge?.servers ?? DEFAULT_BRIDGE_SERVERS).length === 0) return [];
  const allowed =
    acp?.bridge?.agents ??
    defaultBridgeAgentIds([...Object.keys(live ?? {}), ...Object.keys(acp?.agents ?? {})]);
  return detectAcpCommands(allowed, acp?.agents, isOnPath, live);
}

function detectAcpCommands(
  candidates: readonly string[],
  overrides: NonNullable<Config['acp']>['agents'],
  probe: (command: string) => boolean,
  live: AcpLiveCatalog | undefined,
): string[] {
  const out = new Set<string>();
  const checkLocalMarkers = probe === acpCommandOnPath;
  const lookup = checkLocalMarkers ? createAcpCommandProbe() : probe;
  // Many adapters share npx/uvx. Cache misses too, but only for this inventory:
  // installing a CLI or changing PATH must be visible to the next scan.
  const paths = new Map<string, boolean>();
  const isOnPath = (command: string): boolean => {
    const known = paths.get(command);
    if (known !== undefined) return known;
    const found = lookup(command);
    paths.set(command, found);
    return found;
  };
  for (const listed of candidates) {
    const id = canonicalAcpAgentId(listed);
    if (isSelfAcpAgentId(id) || isSelfAcpAgentId(listed)) continue;
    const command = resolveAcpAgentCommand(listed, overrides, live)?.command;
    const configured = overrides && [id, listed].some((key) => Object.hasOwn(overrides, key));
    if (configured) {
      out.add(id);
    } else if (command === 'npx' || command === 'uvx') {
      if (!isOnPath(command)) continue;
      const descriptor = findAgentDescriptor(id);
      if (descriptor) {
        const probes = new Set<string>([
          ...(descriptor.probe?.command ? [descriptor.probe.command] : []),
          ...(descriptor.binaryNames ?? []),
        ]);
        const hasBinary = [...probes].some(
          (bin) => bin !== 'npx' && bin !== 'uvx' && isOnPath(bin),
        );
        const hasMarker = checkLocalMarkers && findLocalInstallMarker(id) !== null;
        if (hasBinary || hasMarker) {
          out.add(id);
        }
      } else if (live && (Object.hasOwn(live, id) || Object.hasOwn(live, listed))) {
        // Registry-only agent with an on-demand package recipe. The launcher is
        // already confirmed on PATH above, so the registry command is runnable
        // without a separately installed binary or a local install marker.
        // (A bundled descriptor keeps the stricter local-install checks.)
        out.add(id);
      }
    } else if (command) {
      // Direct launcher: resolution always spawns `command`, so that exact
      // executable must resolve. An alternate binary (e.g. `agy_acp_server`
      // while the ACP command is `agy`) or a bare install marker is not enough
      // — advertising on that basis offered agents whose launch then failed.
      // Vendor-managed installs are covered too: `agent-on-path` already adds
      // their bin dirs (`~/.kimi-code/bin`, `~/.minimax/bin`, …) to the search,
      // so an installed binary resolves by name.
      if (isOnPath(command)) {
        out.add(id);
      }
    }
  }
  // Avoid showing duplicate legacy `kimi` when `kimi-code` is already detected
  // unless `kimi` was explicitly configured in overrides.
  if (out.has('kimi-code') && out.has('kimi') && !overrides?.['kimi']) {
    out.delete('kimi');
  }
  return [...out];
}

/**
 * The per-session setup for `agentId`, or undefined when the bridge does not
 * apply to it (not listed, turned off, or no servers).
 */
export function wrongstackBridgeSetup(
  agentId: string,
  projectRoot: string,
  config: BridgeConfig | undefined,
  role: 'worker' | 'leader' = 'worker',
  extra?: WrongStackBridgeExtraOptions,
): ((task: TaskSpec, ctx: SubagentRunContext) => AcpSessionSetup) | undefined {
  const profile = resolveAcpClientProfile(agentId);
  if (config?.agents !== undefined) {
    // Explicit user allowlist in `acp.bridge.agents` (empty array disables bridge).
    const canonical = canonicalAcpAgentId(agentId);
    const listed = (a: string) => canonicalAcpAgentId(a) === canonical;
    if (!config.agents.some(listed)) return undefined;
  } else if (!profile.bridgeByDefault) {
    return undefined;
  }

  const defaultServers: readonly BridgeServer[] =
    role === 'leader' ? [...DEFAULT_BRIDGE_SERVERS, 'requirement-intake'] : DEFAULT_BRIDGE_SERVERS;
  const requestedServers = [...new Set(config?.servers ?? defaultServers)].filter(
    (s): s is BridgeServer => Object.hasOwn(SERVER_NAMES, s),
  );
  // Clients whose ACP adapter ignores `session/new` `mcpServers` (e.g. current
  // `kimi acp`) can still reach `codebase-index` through the `wstack tools` CLI;
  // omit MCP-only services from their prompt notes so the model isn't told to
  // call tools that won't be mounted.
  const servers: BridgeServer[] =
    profile.supportsSessionMcp === false
      ? requestedServers.filter((s) => s === 'codebase-index')
      : requestedServers;
  if (servers.length === 0) return undefined;
  // `indexSurface: 'cli'` (or client profiles whose ACP adapter ignores
  // `session/new` `mcpServers`, like current `kimi acp`) swaps the index MCP
  // server for `wstack tools`: no schemas loaded up front, and every call
  // catches the index up with the worker's own edits.
  const useCliIndex =
    config?.indexSurface === 'cli' ||
    (config?.indexSurface === undefined && profile.preferCliIndexSurface === true);
  const indexCli =
    useCliIndex && servers.includes('codebase-index') ? wstackToolsCommand() : undefined;
  // Tool namespace encoding belongs to the client (Pi, Copilot and Claude differ).
  const adaptNames = (text: string): string =>
    profile.mcpToolNaming === 'claude-double-underscore'
      ? text
      : text.replace(/mcp__(wrongstack-[a-z]+)__([a-z_]+)/g, '$2 on $1') +
        '\nUse the exact callable names exposed by your MCP client; discover them when necessary. ' +
        'These are MCP tools, not skills or resources. Never guess a client-specific prefix.';
  return (task, ctx) => {
    const effectiveServers =
      config?.servers === undefined &&
      ctx.config.role === 'planner' &&
      !servers.includes('requirement-intake')
        ? ([...servers, 'requirement-intake'] as const)
        : servers;
    const attached = indexCli
      ? effectiveServers.filter((s) => s !== 'codebase-index')
      : effectiveServers;
    const note = adaptNames(
      role === 'leader'
        ? leaderBridgeNote(effectiveServers, indexCli)
        : bridgeNote(effectiveServers, ctx.sessionId !== undefined, indexCli),
    );
    const kickoff = adaptNames(bridgeTaskKickoff(effectiveServers, indexCli));
    const metaRec = (task as { metadata?: Record<string, unknown> }).metadata;
    const kanbanCardId =
      typeof metaRec?.['kanbanTaskId'] === 'string'
        ? metaRec['kanbanTaskId']
        : typeof metaRec?.['boardTaskId'] === 'string'
          ? metaRec['boardTaskId']
          : undefined;
    const kanbanCue =
      kanbanCardId && effectiveServers.includes('kanban')
        ? adaptNames(
            `[Kanban Card: ${kanbanCardId}] Inspect this card with mcp__wrongstack-kanban__kanban_read, claim/update its checks as you progress, and verify completion before finishing.`,
          )
        : undefined;
    const promptPrefixParts = [
      // Standard ACP v1 clients (non-Claude) ignore `_meta.systemPrompt.append`,
      // so deliver the full project service guide once in the first user turn.
      ...(profile.systemPromptChannel === 'first-turn-context-block'
        ? [`<wrongstack-project-context>\n${note}\n</wrongstack-project-context>`]
        : []),
      kickoff,
      ...(kanbanCue ? [kanbanCue] : []),
    ];
    const stdioServers = attached.map((server): StdioServer => {
      const launch = wstackLaunch(serverArgs(server, projectRoot, ctx));
      return { name: SERVER_NAMES[server], ...launch, env: [] };
    });
    const grant = extra?.httpGrant?.({
      servers: attached,
      projectRoot,
      worktreeCwd: ctx.config.cwd,
      actor: ctx.subagentId,
      sessionId: ctx.sessionId,
      role: ctx.config.role ?? role,
    });
    return {
      promptPrefix: promptPrefixParts.join('\n\n'),
      mcpServers: grant ? [...grant.mcpServers, ...stdioServers] : stdioServers,
      ...(grant ? { cleanup: () => grant.revoke() } : {}),
      meta: {
        systemPrompt: {
          // `@session` only reaches someone when a WrongStack session delegated the task.
          append: note,
        },
      },
    };
  };
}
