/**
 * WrongStack's slash commands for an editor connected over ACP: the portable
 * commands (`@wrongstack/runtime/commands`) and the builtin plugins' commands,
 * advertised with `available_commands_update` and run when a prompt names one.
 *
 * The command set is built per ACP session, bound to that session's agent:
 * several commands read their host's conversation, provider and model, and an
 * ACP server runs several sessions at once. The commands that start fleet
 * workers are left out, as this host runs no fleet. Every command that is not
 * known to only read is first put to the user through `session/request_permission`.
 */
import type { AvailableCommand, RunTurnApi } from '@wrongstack/acp/agent';
import { TOKENS } from '@wrongstack/contracts/kernel';
import type { SlashCommand } from '@wrongstack/contracts/types';
import type { Agent } from '@wrongstack/core/agent';
import { stripAnsi, toErrorMessage, type WstackPaths } from '@wrongstack/core/utils';
import { getActiveFleetSupervisor, wrongstackBridgeSetup } from '@wrongstack/fleet';
import {
  buildPluginCommands,
  buildPortableCommands,
  type PluginCommandHost,
  type PortableCommandHost,
} from '@wrongstack/runtime/commands';

/** Commands that start fleet workers; this host has no fleet to start them in. */
const NEEDS_FLEET = new Set(['spawn', 'delegate', 'director', 'supervisor', 'ensemble']);
const NEEDS_LOCAL_HOST = new Set(['tree', 'panel']);
/**
 * The commands that only read, which run without asking. An ACP prompt need not
 * come from a person — WrongStack's own ACP client sends a model-written task
 * as the prompt — so every other command is put to the user first. A command
 * listed with subcommands reads only for those (its first argument); the
 * prompt-preparing commands only hand a prompt to the next model turn, which
 * the permission policy governs as any other.
 */
const READ_ONLY: Readonly<Record<string, 'any' | readonly string[]>> = {
  git: 'any',
  gitcheck: 'any',
  'scout-stats': 'any',
  sandbox: 'any',
  'skill-search': 'any',
  skill: 'any',
  prompt: 'any',
  'prompt-gen': ['list', 'ls', 'edit', 'view'],
  bughunt: 'any',
  perf: 'any',
  sechunt: 'any',
  racehunt: 'any',
  debloat: 'any',
  uipolish: 'any',
  typehunt: 'any',
  testgap: 'any',
  prompts: ['', 'list', 'ls', 'view', 'show', 'help'],
  tuneup: ['', 'deep', 'help'],
  permissions: ['', 'rules', 'explain', 'help'],
  acp: ['', 'list', 'help'],
  gitid: ['', 'help'],
  plugin: ['', 'list', 'report', 'official', 'help'],
  tree: ['', 'list', 'ls', 'status', 'help'],
  panel: ['', 'list', 'ls', 'show', 'help'],
  image: 'any',
};

function readsOnly(name: string, args: string): boolean {
  const rule = READ_ONLY[name];
  if (rule === undefined) return false;
  if (rule === 'any') return true;
  return rule.includes((args.split(/\s+/)[0] ?? '').toLowerCase());
}

type CommandContext = Parameters<SlashCommand['run']>[1];

export interface AcpServerCommandsDeps {
  paths?: WstackPaths | undefined;
  vault?: PluginCommandHost['vault'];
  projectRoot: string;
  /** Shared services are ready before the lazy per-session agent is built. */
  commandContainer?: (() => Agent['container'] | undefined) | undefined;
}

export interface AcpServerCommands {
  /** What `available_commands_update` lists. */
  list(sessionId?: string): Promise<AvailableCommand[]>;
  /** `ACPServerAgentTurnOptions.runCommand`. */
  run(
    agent: Agent,
    sessionId: string,
    command: { name: string; args: string },
    turn: { signal: AbortSignal; api?: RunTurnApi | undefined; emit: (update: unknown) => void },
  ): Promise<{ message: string; runText?: string } | undefined>;
  /** Forget a closed session's command set. */
  dispose(sessionId: string): void;
}

export function createAcpServerCommands(deps: AcpServerCommandsDeps): AcpServerCommands {
  const sessions = new Map<string, { agent: Agent; commands?: Promise<SlashCommand[]> }>();
  const watchedAgents = new WeakSet<Agent>();
  let listed: Promise<AvailableCommand[]> | undefined;

  const ensureAgentReloadHook = (agent: Agent): void => {
    if (watchedAgents.has(agent) || typeof agent.events?.on !== 'function') return;
    watchedAgents.add(agent);
    agent.events.on('plugin.reloaded', () => {
      listed = undefined;
      for (const entry of sessions.values()) {
        if (entry.agent === agent) delete entry.commands;
      }
    });
  };

  const commandsFor = (sessionId: string, agent: Agent): Promise<SlashCommand[]> => {
    ensureAgentReloadHook(agent);
    const known = sessions.get(sessionId);
    if (known?.agent === agent && known.commands) return known.commands;
    const commands = buildCommands(hostFor(agent, deps), agent, deps);
    sessions.set(sessionId, { agent, commands });
    return commands;
  };

  return {
    list: async (sessionId) => {
      const live = sessionId ? sessions.get(sessionId) : undefined;
      if (live && sessionId) return advertisedCommands(await commandsFor(sessionId, live.agent));
      listed ??= buildCommands(hostFor(undefined, deps), undefined, deps)
        .then(advertisedCommands)
        .catch(() => {
          listed = undefined;
          return [];
        });
      return listed;
    },
    async run(agent, sessionId, { name, args }, turn) {
      const command = find(await commandsFor(sessionId, agent), name);
      if (!command) return undefined;
      if (command.name === 'tree' && !agent.ctx.session?.transcriptPath) {
        return {
          message:
            '/tree requires a local WrongStack session journal. Use the editor’s session controls for ACP conversations.',
        };
      }
      if (command.name === 'panel') {
        return { message: '/panel requires the WrongStack plugin UI host.' };
      }
      if (!readsOnly(command.name, args)) {
        const planMode = () => turn.api?.currentModeId?.() === 'plan';
        const refused = { message: `/${command.name} was not run: Plan mode is read-only.` };
        if (planMode()) return refused;
        const allowed = await approved(command, args, turn);
        // The editor can change modes while the permission card is open.
        if (planMode()) return refused;
        if (!allowed) return { message: `/${command.name} was not run: the request was rejected.` };
      }
      try {
        const result = await command.run(args, agent.ctx as CommandContext);
        return {
          message: stripAnsi(result?.message ?? ''),
          ...(result?.runText ? { runText: result.runText } : {}),
        };
      } catch (err) {
        return { message: `/${command.name} failed: ${toErrorMessage(err)}` };
      }
    },
    dispose(sessionId) {
      sessions.delete(sessionId);
    },
  };
}

function find(commands: readonly SlashCommand[], name: string): SlashCommand | undefined {
  return (
    commands.find((command) => command.name === name) ??
    commands.find((command) => command.aliases?.includes(name))
  );
}

function advertisedCommands(commands: readonly SlashCommand[]): AvailableCommand[] {
  return commands.filter((command) => !NEEDS_LOCAL_HOST.has(command.name)).map(availableCommand);
}

function availableCommand(command: SlashCommand): AvailableCommand {
  return {
    name: command.name,
    description: command.description,
    ...(command.argsHint ? { input: { hint: command.argsHint } } : {}),
  };
}

/**
 * Ask before a command that changes or deletes something. The request names a
 * tool call the client has just been told about, which is how editors render
 * a permission question; it is closed with the user's answer either way.
 */
async function approved(
  command: SlashCommand,
  args: string,
  turn: {
    signal: AbortSignal;
    api?: RunTurnApi | undefined;
    emit: (update: unknown) => void;
  },
): Promise<boolean> {
  if (!turn.api) return false;
  const toolCallId = `cmd_${command.name}_${Date.now()}`;
  const title = `/${command.name}${args ? ` ${args}` : ''}`;
  turn.emit({ sessionUpdate: 'tool_call', toolCallId, title, kind: 'execute', status: 'pending' });
  let allowed = false;
  // A cancelled turn must settle this gate now, not when the transport times
  // out `session/request_permission` 60s later: until it settles, the prompt
  // response is stuck behind it, `session.prompting` stays true (every later
  // prompt answers SESSION_BUSY), and the editor keeps a live permission
  // dialog for a turn that is already over. An unanswered request is refused
  // exactly like the rejection paths above — close the card, never run.
  let onAbort: (() => void) | undefined;
  try {
    const outcome = await Promise.race([
      turn.api.requestPermission({
        toolCall: { toolCallId, title, kind: 'execute' },
        options: [
          { optionId: 'allow_once', name: 'Run', kind: 'allow_once' },
          { optionId: 'reject_once', name: 'Cancel', kind: 'reject_once' },
        ],
      }),
      new Promise<never>((_, reject) => {
        onAbort = () => reject(new Error('turn cancelled'));
        if (turn.signal.aborted) onAbort();
        else turn.signal.addEventListener('abort', onAbort, { once: true });
      }),
    ]);
    allowed =
      !turn.signal.aborted &&
      turn.api.currentModeId?.() !== 'plan' &&
      outcome.outcome === 'selected' &&
      outcome.optionId === 'allow_once';
  } catch {
    allowed = false;
  } finally {
    if (onAbort) turn.signal.removeEventListener('abort', onAbort);
  }
  turn.emit({
    sessionUpdate: 'tool_call_update',
    toolCallId,
    status: allowed ? 'completed' : 'failed',
  });
  return allowed;
}

/** A portable-command host bound to one session's agent, or to none for the listing. */
function hostFor(agent: Agent | undefined, deps: AcpServerCommandsDeps): PortableCommandHost {
  const container = agent?.container ?? deps.commandContainer?.();
  const ctx = agent?.ctx;
  const projectRoot = () => (ctx?.projectRoot as string | undefined) ?? deps.projectRoot;
  return {
    get sessionStore() {
      return container?.safeResolve(TOKENS.SessionStore);
    },
    get projectRoot() {
      return projectRoot();
    },
    get cwd() {
      return projectRoot();
    },
    get context() {
      return ctx;
    },
    get sessionRef() {
      return ctx?.session ? { current: ctx.session } : undefined;
    },
    get events() {
      return agent?.events;
    },
    get extensionRegistry() {
      return agent?.extensions;
    },
    get llmProvider() {
      return ctx?.provider;
    },
    get llmModel() {
      return ctx?.model;
    },
    get configStore() {
      return container?.safeResolve(TOKENS.ConfigStore);
    },
    getProfileConfigPath: () => deps.paths?.profileConfig?.(deps.paths.profileName),
    get memoryStore() {
      return container?.safeResolve(TOKENS.MemoryStore);
    },
    getFleetSupervisor: getActiveFleetSupervisor,
    get permissionPolicy() {
      return agent?.permission;
    },
    get toolRegistry() {
      return agent?.tools;
    },
    get paths() {
      return deps.paths;
    },
    get skillLoader() {
      return container?.safeResolve(TOKENS.SkillLoader);
    },
    acpSessionSetup: wrongstackBridgeSetup,
    persistCompanionLinks: false,
    onAcpWorkerUpdate: (event) => agent?.events.emit('acp.worker_update', event),
    inlineAcpRuns: false,
    renderer: { write() {}, writeInfo() {}, writeWarning() {} },
  } as PortableCommandHost;
}

/** The portable commands this host can run, then the plugins' commands under still-free names. */
async function buildCommands(
  host: PortableCommandHost,
  agent: Agent | undefined,
  deps: AcpServerCommandsDeps,
): Promise<SlashCommand[]> {
  const own = buildPortableCommands(host).filter((command) => !NEEDS_FLEET.has(command.name));
  const taken = new Set(own.flatMap((command) => [command.name, ...(command.aliases ?? [])]));
  const container = agent?.container ?? deps.commandContainer?.();
  const plugins = await buildPluginCommands({
    skillLoader: container?.safeResolve(TOKENS.SkillLoader),
    promptLoader: container?.safeResolve(TOKENS.PromptLoader),
    paths: deps.paths,
    configStore: container?.safeResolve(TOKENS.ConfigStore),
    vault: deps.vault,
  } as PluginCommandHost).catch(() => []);
  return [...own, ...plugins.filter((command) => !taken.has(command.name))];
}
