import type { Mailbox } from './mailbox.js';
import type { Notifier } from './notification.js';

export type { Notifier };

import type { Container } from '../kernel/container.js';
import type { EventBus, EventName, Listener } from '../kernel/events.js';
import type { ReadonlyPipeline } from '../kernel/pipeline.js';
import type { TextBlock } from './blocks.js';
import type { Config } from './config.js';
import type { AgentContext } from './context.js';
import type { ExtensionRegistryPort } from './extension-points.js';
import type { HookEvent, HookMatcher, HookRegistrationOptions, InProcessHook } from './hooks.js';
import type { Logger } from './logger.js';
import type { ModelsRegistry, WireFamily } from './models-registry.js';
import type { ToolCallPipelinePayload } from './pipeline-payloads.js';
import type { Provider, Request, Response, Usage } from './provider.js';
import type { ProviderAuthStrategy, ProviderAuthStrategyMetadata } from './provider-auth.js';
import type { SlashCommand } from './slash-command.js';
import type { SystemPromptContributor } from './system-prompt-contributor.js';
import type { JSONSchema, Tool, ToolWrapper } from './tool.js';

export interface ToolRegistryView {
  register(t: Tool): void;
  unregister(name: string): void;
  /** Wrap (decorate) an existing tool. The wrapper gets the current tool and returns the decorated version. */
  wrap(name: string, wrapper: ToolWrapper): void;
  get(name: string): Tool | undefined;
  list(): Tool[];
}

export interface ProviderFactory {
  type: string;
  family: WireFamily;
  create(cfg: unknown): Provider;
}

export interface ProviderRegistryView {
  register(f: ProviderFactory): void;
  unregister(type: string): boolean;
  create(cfg: { type: string } & Record<string, unknown>): Provider;
  list(): string[];
}

export interface ProviderAuthRegistryView {
  register(strategy: ProviderAuthStrategy): void;
  unregister(id: string): boolean;
  list(): ProviderAuthStrategyMetadata[];
}

export interface MCPRegistryView {
  start(cfg: unknown): Promise<void>;
  stop(name: string): Promise<void>;
  restart(name: string): Promise<void>;
  list(): { name: string; state: string; toolCount: number }[];
}

export interface SlashCommandRegistryView {
  /**
   * Register a command. Official plugins may set `bare: false` when a
   * compatibility command should remain available only as `/owner:name`.
   * External plugins are always namespaced regardless of this option.
   */
  register(cmd: SlashCommand, opts?: { bare?: boolean | undefined }): void;
  /**
   * `callerOwner` is the tier making the removal. The host-supplied view fills
   * it in automatically; omit it only when the caller is the core itself. A
   * plugin that omits it keeps the historical behaviour, but it cannot delete
   * an entry owned by core either way (the registry refuses core-owned entries
   * for any non-core caller).
   */
  unregister(name: string, callerOwner?: string): boolean;
  get(name: string): SlashCommand | undefined;
  list(): SlashCommand[];
}

export type { ToolCallPipelinePayload, UserInputPayload } from './pipeline-payloads.js';

/**
 * Read-only view of the session writer. Plugins can append custom events
 * to the JSONL session log and read the transcript path.
 *
 * The `append` method accepts any JSON-serializable payload — custom
 * event types are persisted verbatim next to the built-in events.
 */
export interface SessionWriterView {
  readonly transcriptPath?: string | undefined;
  append(event: Record<string, unknown> & { type: string; ts: string }): Promise<void>;
}

/**
 * Metrics sink scoped to a plugin. The host auto-prefixes metric names
 * with `plugin.<pluginName>.` so plugins don't need to namespace
 * manually. Plugins call counter/histogram/gauge directly; the values
 * flow to the host's MetricsSink (Prometheus, OTLP, or noop).
 */
export interface MetricsSinkView {
  counter(name: string, value?: number | undefined, labels?: Record<string, string>): void;
  histogram(name: string, value: number, labels?: Record<string, string>): void;
  gauge(name: string, value: number, labels?: Record<string, string>): void;
}

/**
 * Options for a single `api.llm.complete()` call. Everything is
 * optional — omitted fields fall back first to the plugin's own
 * configured defaults (`config.extensions[<name>].llm`), then to the
 * host session's provider/model.
 */
export interface PluginLLMOptions {
  /** System prompt for this call. */
  system?: string | undefined;
  /** Model override (e.g. `claude-haiku-4-5`). */
  model?: string | undefined;
  /**
   * Provider override by configured provider name (a key of
   * `config.providers`, e.g. `anthropic`, `openai`, `omniroute`).
   * When omitted the host session's provider is used.
   */
  provider?: string | undefined;
  /** Output-token cap. Default 2048, hard-capped by the host. */
  maxTokens?: number | undefined;
  temperature?: number | undefined;
  /** `'json'` asks the provider for a JSON object response. */
  responseFormat?: 'text' | 'json' | undefined;
  /** Abort signal — plugins should pass one for cancellable work. */
  signal?: AbortSignal | undefined;
  /** Model-matrix role hint used by the host One Shot router. */
  role?: string | undefined;
  /** Explicit fallback model references for this call. */
  fallbackModels?: string[] | undefined;
  /** Hard timeout in milliseconds. Defaults to the host One Shot timeout. */
  timeoutMs?: number | undefined;
}

export interface PluginLLMResult {
  /** Concatenated text blocks of the response. */
  text: string;
  /** The model that actually served the call. */
  model: string;
  /** The provider name the call was routed through. */
  provider: string;
  usage: { input: number; output: number };
  stopReason: string;
  /** True when the host served the completion through a fallback target. */
  fromFallback?: boolean | undefined;
  /** Provider invocations made by the One Shot fallback ladder. */
  attempts?: number | undefined;
  /** End-to-end completion duration when reported by the host. */
  durationMs?: number | undefined;
}

/** Options for a bounded, read-only plugin Council request. */
export interface PluginCouncilOptions {
  /** Evidence and constraints supplied separately from the question. */
  context?: string | undefined;
  /** Registered Council profile or an ad-hoc profile. */
  profile?: string | import('./council.js').CouncilProfileConfig | undefined;
  /** Optional closed set of choices. Omit for an open synthesis. */
  options?: readonly import('./council.js').CouncilOption[] | undefined;
  /** Abort signal propagated to every Council seat and judge. */
  signal?: AbortSignal | undefined;
  /** Hard Council deadline in milliseconds. Defaults to 30000 and is capped by the host. */
  timeoutMs?: number | undefined;
}

/**
 * LLM access for plugins, routed through the host's provider layer —
 * plugins never handle API keys themselves. Resolution order for
 * provider/model on each call:
 *
 *   1. `PluginLLMOptions.provider` / `.model` (per call)
 *   2. `config.extensions[<plugin>].llm.provider` / `.model` (per plugin)
 *   3. the host session's active provider/model (default)
 *
 * Exposed as `api.llm` — `undefined` on minimal hosts (tests, the LSP
 * server) that have no provider wired. Always guard:
 * `if (!api.llm) return;`
 */
export interface PluginLLM {
  /** The effective defaults for this plugin (after config resolution). */
  defaults(): { provider: string; model: string };
  /** One-shot completion. Throws on provider errors. */
  complete(prompt: string, opts?: PluginLLMOptions): Promise<PluginLLMResult>;
  /**
   * Multi-model Council deliberation. Present only when the host wires the
   * Council runtime; plugins must retain a One Shot or deterministic fallback.
   */
  council?(
    question: string,
    opts?: PluginCouncilOptions,
  ): Promise<import('./council.js').CouncilResult>;
}

/** Structured, opt-in Jev judgments through the host's configured account. */
export interface PluginJev {
  judge(
    input: Pick<import('./typesafe.js').SystemOneRequest, 'state' | 'questions'>,
    opts?: { signal?: AbortSignal | undefined; timeoutMs?: number | undefined },
  ): Promise<import('./typesafe.js').SystemOneResult>;
}

/** Semantic tone palette shared by TUI and WebUI/Desktop declarative plugin slots. */
export type PluginUiTone = 'neutral' | 'info' | 'success' | 'warning' | 'danger' | 'accent';

export interface PluginStatusChipSpec {
  id: string;
  /** Sanitized short label (truncated by the host to <= 24 terminal columns). */
  text: string;
  icon?: string | undefined;
  tone?: PluginUiTone | undefined;
  tooltip?: string | undefined;
  /** Sort priority bounded to [-100, 100]; higher renders earlier. Default: 0. */
  priority?: number | undefined;
  /** Optional slash command or panel identifier triggered when activated. */
  command?: string | undefined;
}

export interface PluginStatusChipHandle {
  update(patch: Partial<Omit<PluginStatusChipSpec, 'id'>>): void;
  dispose(): void;
}

export type PluginViewNode =
  | {
      kind: 'text';
      text: string;
      tone?: PluginUiTone | undefined;
      dim?: boolean | undefined;
      bold?: boolean | undefined;
    }
  | {
      kind: 'kv';
      items: Array<{ label: string; value: string; tone?: PluginUiTone | undefined }>;
    }
  | {
      kind: 'table';
      columns: string[];
      rows: string[][];
      maxRows?: number | undefined;
    }
  | {
      kind: 'badges';
      badges: Array<{ label: string; tone?: PluginUiTone | undefined }>;
    }
  | {
      kind: 'progress';
      label: string;
      current: number;
      total: number;
      tone?: PluginUiTone | undefined;
    }
  | {
      kind: 'code';
      language?: string | undefined;
      content: string;
      maxLines?: number | undefined;
    }
  | {
      kind: 'markdown';
      content: string;
    }
  | {
      kind: 'log';
      lines: Array<{
        ts?: string | undefined;
        level?: PluginUiTone | undefined;
        text: string;
      }>;
    }
  | {
      kind: 'stack';
      direction: 'vertical' | 'horizontal';
      gap?: number | undefined;
      children: PluginViewNode[];
    };

export interface PluginPanelAction {
  id: string;
  label: string;
  shortcut?: string | undefined;
  mutating?: boolean | undefined;
}

export interface PluginPanelSpec {
  id: string;
  title: string;
  render(): PluginViewNode | Promise<PluginViewNode>;
  actions?: PluginPanelAction[] | undefined;
  onAction?(actionId: string): void | Promise<void>;
}

export interface PluginPanelHandle {
  invalidate(): void;
  dispose(): void;
}

export interface PluginPromptOptions<T extends string = string> {
  title: string;
  message?: string | undefined;
  kind: 'select' | 'confirm' | 'input';
  /**
   * Optional OSC 7501 Program Status blocked kind reported to compatible
   * terminals while this prompt awaits user input. Defaults to `'permission'`
   * for `confirm` and `'question'` for `select`/`input`.
   */
  blockedKind?: 'permission' | 'question' | 'auth' | undefined;
  options?: Array<{ value: T; label: string; hint?: string | undefined }> | undefined;
  timeoutMs?: number | undefined;
}

/**
 * Out-of-band model token usage reported by a plugin (e.g. a subagent,
 * classifier, or external LLM call whose messages are not in the main
 * session transcript). Counted into the session's cumulative totals, cost
 * estimate, and `token.accounted` telemetry without clobbering the leader's
 * current context-window snapshot.
 */
export interface PluginUsageRecord {
  usage: Usage;
  /** Model identifier used for pricing lookup (e.g. `'claude-haiku-4-5'`). */
  model?: string | undefined;
  /** Provider identifier used for pricing lookup (e.g. `'anthropic'`). */
  provider?: string | undefined;
  /** Optional short source tag persisted to the session log (e.g. `'subagent'`). */
  source?: string | undefined;
}

/**
 * Host-neutral declarative UI extension surface (`api.ui`).
 * Renders safely in both Ink TUI and WebUI/Desktop without exposing raw React
 * instances across plugin boundaries. Gated by `capabilities.ui`.
 */
export interface PluginUiAPI {
  registerStatusChip(initial: PluginStatusChipSpec): PluginStatusChipHandle;
  registerPanel(spec: PluginPanelSpec): PluginPanelHandle;
  prompt<T extends string = string>(
    opts: PluginPromptOptions<T>,
  ): Promise<T | boolean | string | null>;
  notify(message: string, opts?: { tone?: PluginUiTone | undefined }): void;
}

export interface PluginPipelines {
  request: ReadonlyPipeline<Request>;
  response: ReadonlyPipeline<Response>;
  toolCall: ReadonlyPipeline<ToolCallPipelinePayload>;
  userInput: ReadonlyPipeline<{
    content: import('./blocks.js').ContentBlock[];
    text: string;
    ctx: AgentContext;
  }>;
  assistantOutput: ReadonlyPipeline<TextBlock>;
  contextWindow: ReadonlyPipeline<AgentContext>;
  // biome-ignore lint/suspicious/noExplicitAny: plugins may extend with custom pipelines
  [k: string]: ReadonlyPipeline<any>;
}

export interface PluginAPI {
  container: Container;
  pipelines: PluginPipelines;
  events: EventBus;
  tools: ToolRegistryView;
  providers: ProviderRegistryView;
  /** Register interactive login strategies independently from runtime transports. */
  providerAuth: ProviderAuthRegistryView;
  mcp: MCPRegistryView;
  slashCommands: SlashCommandRegistryView;
  /** Live session writer — plugins can append custom events here. */
  session: SessionWriterView;
  /** Scoped metrics sink — counters/histograms/gauges auto-namespaced under `plugin.<name>.` */
  metrics: MetricsSinkView;
  /** Registry for agent lifecycle extensions — hooks like beforeRun, beforeIteration, onError, etc. */
  extensions: ExtensionRegistryPort;
  /**
   * Register a system prompt contributor. Plugins call this to inject
   * ephemeral TextBlocks into the system prompt on every build.
   * Returns an unregister function.
   */
  registerSystemPromptContributor(c: SystemPromptContributor): () => void;
  /**
   * Register an in-process lifecycle hook. `matcher` is a tool-name filter for
   * `PreToolUse`/`PostToolUse` (`"Bash"`, `"edit|write"`, `"*"`) and ignored
   * for other events. The hook can block, rewrite tool input, or inject extra
   * context — see `HookOutcome`. Automatically removed when the plugin is
   * uninstalled. Returns an unregister function.
   */
  registerHook(
    event: HookEvent,
    matcher: HookMatcher | undefined,
    hook: InProcessHook,
    options?: HookRegistrationOptions | undefined,
  ): () => void;
  config: Config;
  log: Logger;
  /**
   * Register a one-time event listener. The handler is automatically removed
   * after the first emission, or when the plugin is uninstalled — whichever
   * comes first.
   */
  onEvent<K extends EventName>(event: K, handler: Listener<K>): () => void;
  /**
   * Subscribe to all events matching a glob-style pattern.
   * `'tool.*'` matches all tool events. `'*'` matches everything.
   * Returns an unsubscribe function.
   */
  onPattern(pattern: string, handler: (event: string, payload: unknown) => void): () => void;
  /**
   * Emit a custom event on the agent's EventBus. Use for inter-plugin
   * communication or to surface plugin-specific state to the host.
   *
   * Custom events use a `pluginName:eventName` convention to avoid
   * collisions with built-in events (e.g. `my-plugin:cache_hit`).
   * The payload is passed through to all subscribers.
   */
  emitCustom(event: string, payload: unknown): void;
  /**
   * Register a callback that fires when the configuration changes at
   * runtime (e.g. via `/config` slash command or programmatic update).
   * The handler receives the new and previous config snapshots.
   * Returns an unsubscribe function.
   */
  onConfigChange(handler: (next: Readonly<Config>, prev: Readonly<Config>) => void): () => void;
  /**
   * The models registry (models.dev-backed catalog of providers, models,
   * and per-token pricing). Optional — some hosts may not construct one
   * (e.g. minimal CLI invocations, tests). Plugins that need pricing
   * data (cost-tracker, billing reports) should treat this as the
   * preferred source when present and fall back to a bundled table
   * otherwise.
   */
  modelsRegistry?: ModelsRegistry | undefined;
  /**
   * The host's project-level mailbox. Optional — minimal hosts (tests,
   * standalone CLI invocations, the LSP server) may not construct one.
   * Plugins that publish status to other agents (todo-listener,
   * session-recap) should treat this as the preferred source when present
   * and gracefully no-op otherwise.
   */
  mailbox?: Mailbox | undefined;
  /**
   * The host's notification router — instantiated by the CLI/TUI/WebUI
   * host as a `NotifierImpl`. Plugins that deliver one-way notifications
   * (Telegram, Slack, webhook) register their `NotificationChannel` with
   * this notifier during `setup()`. Optional — minimal hosts (tests, the
   * LSP server) may omit it, and plugins must guard
   * (`if (!api.notifier) …`).
   */
  notifier?: Notifier | undefined;
  /**
   * LLM access routed through the host's provider layer. Optional —
   * minimal hosts without a wired provider omit it; plugins must guard
   * (`if (!api.llm) …`). Per-plugin provider/model defaults come from
   * `config.extensions[<name>].llm = { provider, model }`.
   */
  llm?: PluginLLM | undefined;
  /** Available to first-party plugins; a call still requires a ready Jev account. */
  jev?: PluginJev | undefined;
  /**
   * Host-neutral declarative UI slot surface (status chips, panels, prompts,
   * notices). Optional on headless/minimal hosts; always guard `if (!api.ui)`.
   */
  ui?: PluginUiAPI | undefined;
  /**
   * Scoped lifetime signal that aborts automatically when this plugin unloads
   * or hot-reloads via `/plugin reload`. Pass to timers, `fetch`, or child
   * processes for zero-boilerplate teardown.
   */
  signal?: AbortSignal | undefined;
  /**
   * Record out-of-band model usage (e.g. from a subagent or external LLM call)
   * into the session's cumulative token/cost totals and `token.accounted`
   * telemetry without overwriting the leader's context-window snapshot.
   */
  appendUsage?(record: PluginUsageRecord): void;
}

/**
 * Capability declaration — informs the host which subsystems a plugin
 * intends to touch. An omitted field is unspecified, `true` declares use,
 * and `false` explicitly denies use. Hosts may warn on a contradiction or
 * reject it when strict capability enforcement is enabled.
 */
export interface PluginCapabilities {
  /** Will register tools via `api.tools.register()`. */
  tools?: boolean | undefined;
  /** Will register provider factories via `api.providers.register()`. */
  providers?: boolean | undefined;
  /** Will register interactive provider authentication strategies. */
  providerAuth?: boolean | undefined;
  /**
   * Pipelines the plugin hooks into. Use the standard names
   * (`request | response | toolCall | userInput | assistantOutput | contextWindow`)
   * or custom pipeline names exposed by other plugins.
   */
  pipelines?: string[] | undefined;
  /** Will register slash commands via `api.slashCommands.register()`. */
  slashCommands?: boolean | undefined;
  /** Will start MCP servers via `api.mcp.start()`. */
  mcp?: boolean | undefined;
  /**
   * May call the host-scoped `api.llm` facade. This is an audit/UX hint,
   * not a declaration that the plugin requires a provider: first-party
   * plugins must still guard `api.llm` and retain a deterministic fallback.
   */
  llm?: boolean | undefined;
  /**
   * Capabilities required to mutate (wrap, unregister, override) tools
   * the plugin does not own. If empty or omitted, the plugin may only
   * mutate its own tools. Official plugins bypass this check.
   *
   * Example: `['fs.read', 'net.outbound']` allows the plugin to wrap
   * read-only tools, but not `fs.write` or `shell.arbitrary` tools.
   */
  toolMutateCapabilities?: string[] | undefined;
  /**
   * Will register in-process lifecycle hooks via `api.registerHook()`. When
   * explicitly false, the loader either logs a warning or throws — see
   * `LoadPluginsOptions.enforceCapabilities`.
   */
  hooks?: boolean | undefined;
  /**
   * Will register declarative UI status chips, panels, prompts, or notices
   * via `api.ui`. When explicitly `false` (or omitted under strict capability
   * enforcement for external plugins when `ui` is gated), `api.ui` calls
   * warn or throw `PluginError`.
   */
  ui?: boolean | undefined;
}

/**
 * Structured dependency declaration. The string form (`dependsOn: ['foo']`)
 * is shorthand for `[{ name: 'foo' }]` — both work. Use the structured form
 * when you need a version constraint:
 *
 *   dependsOn: [{ name: 'wstack-auth', version: '^1.2.0' }]
 */
export interface PluginDependency {
  name: string;
  /** npm-style semver range. Supports `^`, `~`, exact, and unprefixed. */
  version?: string | undefined;
}

export type PluginConfigFieldLifecycle = 'hot' | 'restart' | 'immutable';

export interface PluginConfigFieldMetadata {
  /** How a running host may apply a changed value. */
  lifecycle: PluginConfigFieldLifecycle;
  /** Redact this field in diagnostics, audit output, and operator-facing diffs. */
  secret?: boolean | undefined;
  description?: string | undefined;
}

export type PluginConfigFields<T extends object = Record<string, unknown>> = {
  [K in keyof T]-?: PluginConfigFieldMetadata;
};

export interface Plugin {
  name: string;
  version?: string | undefined;
  /** One-line summary for `wstack plugins list` and error messages. */
  description?: string | undefined;
  /** Semver range against the kernel API version (KERNEL_API_VERSION). */
  apiVersion: string;
  /**
   * Capability hints — what subsystems the plugin will register against.
   * Explicit `false` values are warned by default and rejected when the host
   * enables strict enforcement; omitted fields remain unspecified.
   */
  capabilities?: PluginCapabilities | undefined;
  /**
   * JSON Schema for the options under `Config.plugins[<name>].options`.
   * When present, the loader validates that section before calling `setup`
   * and rejects the plugin with a clear error path on failure.
   */
  configSchema?: JSONSchema | undefined;
  /** Alternate configuration names accepted during migration to `name`. */
  configAliases?: string[] | undefined;
  /** Field-level reload and redaction semantics for plugin configuration. */
  configFields?: Record<string, PluginConfigFieldMetadata> | undefined;
  /**
   * Mandatory plugin dependencies — loading fails if any are absent or
   * version-incompatible. Accepts both the legacy string-array form and
   * the structured form with version constraints.
   */
  dependsOn?: (string | PluginDependency)[] | undefined;
  /** Optional plugin dependencies — silently skipped if absent. */
  optionalDeps?: (string | PluginDependency)[] | undefined;
  conflictsWith?: string[] | undefined;
  /**
   * Default configuration values, shallow-merged under the plugin's options
   * key before `configSchema` validation. User-provided values take
   * precedence over defaults — this is a fallback, not an override.
   *
   * @example
   * defaultConfig: { ttl: 3600, maxSize: 100 }
   */
  defaultConfig?: Record<string, unknown>;
  /**
   * Called by the host to activate the plugin. Receives the `PluginAPI`
   * and an optional `AbortSignal` the plugin should respect for
   * cancellation and timeout. `setup` must complete before the plugin is
   * considered loaded; if it times out the plugin is rejected.
   */
  setup(api: PluginAPI, opts?: { signal?: AbortSignal | undefined }): void | Promise<void>;
  /**
   * Called by the host during unload. Receives the same `PluginAPI` instance
   * the plugin saw during `setup` and an optional `AbortSignal`. Teardown
   * is best-effort — a timeout does not prevent other plugins from unloading.
   */
  teardown?(api: PluginAPI, opts?: { signal?: AbortSignal | undefined }): void | Promise<void>;
  /**
   * Optional health check. Called by the host (e.g. `/diag plugins` slash
   * command or health endpoint) to surface plugin status. Return
   * `{ ok: false, message: '...' }` when the plugin is degraded.
   */
  health?(): Promise<{ ok: boolean; message?: string | undefined }>;
  /**
   * Optional runtime descriptor. Plugins that spawn a language tool
   * (`tsc`, `vitest`, `pytest`, `cargo test`, `go test`, …) should
   * declare the target language, package manager, runner executable,
   * and default command. The shared runtime helper
   * (`@wrongstack/plugins/runtime`) consumes this declaration so the
   * argv-sandboxing and flag-allowlist logic live in one place.
   *
   * Declaring a runtime is a UX hint today — the loader surfaces it in
   * `/diag plugins` and the audit report. It will become a requirement
   * for plugins that spawn language tools in a future release.
   */
  runtime?: PluginRuntime | undefined;
}

/**
 * Plugin runtime declaration. The shared runtime helper
 * (`@wrongstack/plugins/runtime`) is the source of truth for the
 * shape and validation; this type lives in core so plugin manifests
 * can depend on it without crossing the plugin boundary.
 */
export interface PluginRuntime {
  /** Stable identifier for diagnostics and listing (e.g. "typescript"). */
  language: string;
  /** Default package manager launcher (e.g. "pnpm"). "none" for bare-binary use. */
  packageManager:
    | 'none'
    | 'npm'
    | 'pnpm'
    | 'yarn'
    | 'bun'
    | 'pip'
    | 'poetry'
    | 'go'
    | 'cargo'
    | 'gem'
    | 'maven'
    | 'gradle'
    | 'dotnet';
  /** Runner executable token, e.g. "tsc", "vitest", "pytest", "test" (cargo), "test" (go). */
  executable: string;
  /**
   * Default command spelling used when the plugin has no user-supplied
   * command. Must be parseable by the shared runtime helper — typically
   * the launcher followed by `subcommand executable …flags`, or the
   * bare executable.
   */
  defaultCommand: string;
}
