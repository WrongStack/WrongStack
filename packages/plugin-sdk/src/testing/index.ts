import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import * as path from 'node:path';
import { Container, EventBus, TOKENS } from '@wrongstack/contracts/kernel';
import type {
  Config,
  Plugin,
  PluginPipelines,
  Request,
  SessionWriterView,
  SlashCommand,
  Tool,
} from '@wrongstack/contracts/types';
import { Agent, Context, createDefaultPipelines } from '@wrongstack/core/agent';
import { DefaultErrorHandler, DefaultRetryPolicy, ToolExecutor } from '@wrongstack/core/execution';
import { ExtensionRegistry } from '@wrongstack/core/extension';
import { DefaultLogger, DefaultTokenCounter } from '@wrongstack/core/infrastructure';
import {
  DefaultPluginAPI,
  loadPlugins,
  type PluginHostHandle,
  type PluginLoadFailure,
  type PluginReloadResult,
  PluginUiRegistry,
} from '@wrongstack/core/plugin';
import {
  ProviderAuthRegistry,
  ProviderRegistry,
  SlashCommandRegistry,
  ToolRegistry,
} from '@wrongstack/core/registry';
import { DefaultPermissionPolicy, DefaultSecretScrubber } from '@wrongstack/core/security';
import { DefaultSessionStore } from '@wrongstack/core/storage';
import { FauxProvider, type FauxTurn, type FauxTurnHandler } from './faux-provider.js';

export {
  FauxProvider,
  type FauxProviderOptions,
  type FauxTurn,
  type FauxTurnHandler,
  fauxText,
  fauxToolUse,
} from './faux-provider.js';

/**
 * Structural plugin input accepted by the test harness. Compatible with both
 * raw `Plugin` objects and `definePlugin(...)` return values under
 * `exactOptionalPropertyTypes: true`.
 */
export type TestHarnessPlugin = Omit<Plugin, 'defaultConfig'> & {
  defaultConfig?: Record<string, unknown> | undefined;
};

export interface PluginTestHarnessOptions {
  /** Plugins to load through the real `loadPlugins` lifecycle. */
  plugins: readonly TestHarnessPlugin[];
  /** Scripted faux model turns or a dynamic handler function. */
  turns?: readonly FauxTurn[] | FauxTurnHandler | undefined;
  /** Extra host tools registered before plugins load. */
  extraTools?: readonly Tool[] | undefined;
  /** Partial host config merged into the default test config (including `extensions`). */
  config?: Partial<Config> | undefined;
  /** Base system prompt text (default: `'You are a test agent.'`). */
  systemPrompt?: string | undefined;
  /** Maximum iterations per `ask()` call (default: `10`). */
  maxIterations?: number | undefined;
  /** Model identifier passed to the agent and faux provider (default: `'faux-model'`). */
  model?: string | undefined;
  /**
   * Optional workspace directory. When omitted, a fresh temp directory is
   * created and removed automatically on `close()` (or failed setup).
   */
  workspaceDir?: string | undefined;
  /** Optional AbortSignal for cancelling setup. */
  signal?: AbortSignal | undefined;
}

export interface RecordedToolCall {
  name: string;
  input: Record<string, unknown>;
  output?: string | undefined;
  isError?: boolean | undefined;
}

export interface AskResult {
  /** Concatenated assistant text produced during this `ask()` call. */
  text: string;
  /** Raw `Agent.run()` result. */
  result: Awaited<ReturnType<Agent['run']>>;
  /** Model requests sent during this `ask()` call. */
  requests: Request[];
  /** Tool calls executed during this `ask()` call. */
  toolCalls: RecordedToolCall[];
}

export interface PluginTestHarness {
  readonly workspaceDir: string;
  readonly provider: FauxProvider;
  readonly agent: Agent;
  readonly ctx: Context;
  readonly events: EventBus;
  readonly tools: ToolRegistry;
  readonly providers: ProviderRegistry;
  readonly slashCommands: SlashCommandRegistry;
  readonly extensions: ExtensionRegistry;
  readonly ui: PluginUiRegistry;
  readonly host: PluginHostHandle;
  /** Plugins that failed to load during setup (empty on normal setup). */
  readonly failedPlugins: readonly PluginLoadFailure[];
  /** Every model request received by the faux provider across the harness lifetime. */
  readonly requests: readonly Request[];
  /** Enqueue additional scripted turns on the faux model. */
  enqueue(...turns: FauxTurn[]): void;
  /** Run one user prompt through the real Agent loop, plugins, tools, and hooks. */
  ask(prompt: string, opts?: { signal?: AbortSignal | undefined }): Promise<AskResult>;
  /** Invoke a registered tool directly through the real ToolExecutor (with validation & coercion). */
  callTool(
    name: string,
    input?: Record<string, unknown>,
    opts?: { signal?: AbortSignal | undefined },
  ): Promise<{ content: string; isError: boolean }>;
  /** Invoke a registered slash command directly. */
  runCommand(name: string, args?: string): Promise<Awaited<ReturnType<SlashCommand['run']>>>;
  /** Hot-reload a plugin in place without restarting the harness. */
  reloadPlugin(
    plugin: TestHarnessPlugin,
    opts?: { force?: boolean | undefined },
  ): Promise<PluginReloadResult>;
  /** Unload a loaded plugin by name. */
  unloadPlugin(name: string): Promise<boolean>;
  /** Dispose plugins, close the session, and remove any temp workspace directory. */
  close(): Promise<void>;
  [Symbol.asyncDispose](): Promise<void>;
}

/**
 * Boot an isolated, deterministic WrongStack host with a {@link FauxProvider},
 * load the given plugins through the real `loadPlugins` pipeline, and return an
 * ergonomic test harness for end-to-end plugin testing.
 *
 * Always tears down and deletes its temp directory if setup fails or is
 * cancelled, and supports `await using harness = await createPluginTestHarness(...)`.
 */
export async function createPluginTestHarness(
  opts: PluginTestHarnessOptions,
): Promise<PluginTestHarness> {
  const ownsWorkspace = !opts.workspaceDir;
  const workspaceDir =
    opts.workspaceDir ?? (await mkdtemp(path.join(tmpdir(), 'wstack-plugin-harness-')));

  let sessionClose: (() => Promise<void>) | undefined;
  let hostHandle: PluginHostHandle | undefined;
  let closed = false;

  const cleanupWorkspace = async (): Promise<void> => {
    if (ownsWorkspace) {
      await rm(workspaceDir, { recursive: true, force: true }).catch(() => undefined);
    }
  };

  try {
    if (opts.signal?.aborted) {
      throw new Error('Plugin test harness setup was aborted.');
    }

    const model = opts.model ?? 'faux-model';
    const provider = new FauxProvider({ model, turns: opts.turns });
    const sessionDir = path.join(workspaceDir, '.wstack-test-sessions');
    const trustFile = path.join(workspaceDir, '.wstack-test-trust.json');

    const events = new EventBus();
    const logger = new DefaultLogger({ level: 'error', stderr: false });
    const container = new Container();
    container.bind(TOKENS.Logger, () => logger);
    container.bind(TOKENS.RetryPolicy, () => new DefaultRetryPolicy());
    container.bind(TOKENS.ErrorHandler, () => new DefaultErrorHandler());
    container.bind(TOKENS.SecretScrubber, () => new DefaultSecretScrubber());
    container.bind(TOKENS.TokenCounter, () => new DefaultTokenCounter({ events }));
    container.bind(
      TOKENS.PermissionPolicy,
      () => new DefaultPermissionPolicy({ trustFile, yolo: true }),
    );

    const tools = new ToolRegistry();
    for (const tool of opts.extraTools ?? []) {
      tools.register(tool);
    }
    const providers = new ProviderRegistry();
    const providerAuth = new ProviderAuthRegistry();
    const slashCommands = new SlashCommandRegistry();
    const pipelines = createDefaultPipelines();
    const extensions = new ExtensionRegistry();
    const ui = new PluginUiRegistry();

    const sessionStore = new DefaultSessionStore({ dir: sessionDir });
    const session = await sessionStore.create({ id: '', model, provider: provider.id });
    sessionClose = () => session.close();

    const ctx = new Context({
      systemPrompt: [{ type: 'text', text: opts.systemPrompt ?? 'You are a test agent.' }],
      provider,
      session,
      signal: new AbortController().signal,
      tokenCounter: container.resolve(TOKENS.TokenCounter),
      cwd: workspaceDir,
      projectRoot: workspaceDir,
      model,
    });

    const config: Config = {
      defaultProvider: provider.id,
      defaultModel: model,
      providers: {},
      extensions: {},
      ...(opts.config ?? {}),
    } as Config;

    const sessionWriterView: SessionWriterView = {
      transcriptPath: session.transcriptPath,
      append: (event) => session.append(event as never),
    };

    hostHandle = await loadPlugins([...opts.plugins] as Plugin[], {
      events,
      log: logger,
      apiFactory: (plugin: Plugin) =>
        new DefaultPluginAPI({
          ownerName: plugin.name,
          container,
          events,
          pipelines: pipelines as unknown as PluginPipelines,
          toolRegistry: tools,
          providerRegistry: providers,
          providerAuthRegistry: providerAuth,
          slashCommandRegistry: slashCommands,
          extensions,
          sessionWriter: sessionWriterView,
          uiRegistry: ui,
          config,
          log: logger,
          llm: {
            provider,
            model,
          },
        }),
    });

    const secretScrubber = container.resolve(TOKENS.SecretScrubber);
    const toolExecutor = new ToolExecutor(tools, {
      permissionPolicy: container.resolve(TOKENS.PermissionPolicy),
      secretScrubber,
      events,
      confirmAwaiter: undefined,
      iterationTimeoutMs: 60_000,
      perIterationOutputCapBytes: 100_000,
      tracer: undefined,
    });

    const agent = new Agent({
      container,
      tools,
      providers,
      events,
      pipelines,
      context: ctx,
      maxIterations: opts.maxIterations ?? 10,
      toolExecutor,
      extensions,
    });

    const close = async (): Promise<void> => {
      if (closed) return;
      closed = true;
      try {
        await hostHandle?.dispose();
      } finally {
        await sessionClose?.().catch(() => undefined);
        await cleanupWorkspace();
      }
    };

    const assertOpen = (): void => {
      if (closed) {
        throw new Error('PluginTestHarness is closed.');
      }
    };

    let directToolCallSeq = 0;

    return {
      workspaceDir,
      provider,
      agent,
      ctx,
      events,
      tools,
      providers,
      slashCommands,
      extensions,
      ui,
      host: hostHandle,
      get failedPlugins() {
        return hostHandle?.failed ?? [];
      },
      get requests() {
        return provider.requests;
      },
      enqueue(...turns: FauxTurn[]) {
        assertOpen();
        provider.enqueue(...turns);
      },
      async ask(
        prompt: string,
        askOpts?: { signal?: AbortSignal | undefined },
      ): Promise<AskResult> {
        assertOpen();
        const reqStart = provider.requests.length;
        const msgStart = ctx.messages.length;
        const toolCalls: RecordedToolCall[] = [];
        const offExecuted = events.on('tool.executed', (ev) => {
          const rec = ev as {
            name?: string | undefined;
            input?: Record<string, unknown> | undefined;
            output?: string | undefined;
            isError?: boolean | undefined;
          };
          if (rec.name) {
            toolCalls.push({
              name: rec.name,
              input: rec.input ?? {},
              output: rec.output,
              isError: rec.isError,
            });
          }
        });
        try {
          const result = await agent.run(prompt, { signal: askOpts?.signal });
          const newMessages = ctx.messages.slice(msgStart);
          const textParts: string[] = [];
          for (const msg of newMessages) {
            if (msg.role !== 'assistant' || !Array.isArray(msg.content)) continue;
            for (const block of msg.content) {
              if (block.type === 'text') textParts.push(block.text);
            }
          }
          return {
            text: textParts.join(''),
            result,
            requests: provider.requests.slice(reqStart),
            toolCalls,
          };
        } finally {
          offExecuted();
        }
      },
      async callTool(
        name: string,
        input: Record<string, unknown> = {},
        opts?: { signal?: AbortSignal | undefined },
      ): Promise<{ content: string; isError: boolean }> {
        assertOpen();
        opts?.signal?.throwIfAborted();
        directToolCallSeq += 1;
        if (!ctx.nestedToolCall) {
          throw new Error('Agent tool gate (ctx.nestedToolCall) is not attached.');
        }
        const result = await ctx.nestedToolCall({
          name,
          input,
          parentToolUseId: 'harness_direct',
          index: directToolCallSeq,
          ...(opts?.signal ? { signal: opts.signal } : {}),
        });
        return {
          content: result.content,
          isError: result.isError,
        };
      },
      async runCommand(name: string, args = ''): Promise<Awaited<ReturnType<SlashCommand['run']>>> {
        assertOpen();
        const normalized = name.startsWith('/') ? name.slice(1) : name;
        const cmd = slashCommands.get(normalized);
        if (!cmd) {
          throw new Error(`Slash command "/${normalized}" is not registered.`);
        }
        return await cmd.run(args, ctx);
      },
      async reloadPlugin(
        plugin: TestHarnessPlugin,
        reloadOpts?: { force?: boolean | undefined },
      ): Promise<PluginReloadResult> {
        assertOpen();
        return hostHandle!.reloadPlugin(plugin as Plugin, reloadOpts);
      },
      async unloadPlugin(name: string): Promise<boolean> {
        assertOpen();
        return hostHandle!.unloadPlugin(name);
      },
      close,
      async [Symbol.asyncDispose]() {
        await close();
      },
    };
  } catch (err) {
    await hostHandle?.dispose().catch(() => undefined);
    await sessionClose?.().catch(() => undefined);
    await cleanupWorkspace();
    throw err;
  }
}
