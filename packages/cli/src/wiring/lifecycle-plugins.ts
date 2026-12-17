import * as path from 'node:path';
import { TOKENS } from '@wrongstack/contracts/kernel';
import type {
  Config,
  HealthRegistry,
  Logger,
  MetricsRuntimeStatus,
  ModelsRegistry,
  PromptLoader,
  Provider,
  ProviderConfig,
  SecretVault,
  SessionWriter,
  SkillLoader,
  Tracer,
} from '@wrongstack/contracts/types';
import {
  CONTEXT_WINDOW_MODE_PINNED_META_KEY,
  normalizeTokenSavingTier,
  resolveContextWindowPolicy,
} from '@wrongstack/contracts/types';
import { getSharedProjectMailbox, type RemoteMailbox } from '@wrongstack/coordination';
import { canConfigureSessionToolGroup, setSessionToolGroup } from '@wrongstack/core/agent';
import { installDesignTurnGate } from '@wrongstack/core/design';
import { bridgeLifecycleHooks, type HookRegistry, type HookRunner } from '@wrongstack/core/hooks';
import { resolveMcpServerConfig } from '@wrongstack/core/infrastructure';
import { NotifierImpl } from '@wrongstack/core/notifications';
import type { PluginHostHandle } from '@wrongstack/core/plugin';
import {
  type ProviderAuthRegistry,
  type ProviderRegistry,
  type SlashCommandNotice,
  SlashCommandRegistry,
  type ToolRegistry,
} from '@wrongstack/core/registry';
import {
  priceCliffRouteForContext,
  toErrorMessage,
  type WstackPaths,
} from '@wrongstack/core/utils';
import type { MaxContextBranch } from '@wrongstack/fleet';
import {
  describeMaxContextChange,
  publishRuntimePriceCliff,
  refreshRuntimeModelCatalog,
  resolveRuntimeMaxContextDetailed,
} from '@wrongstack/fleet';
import {
  createVaultBackedMcpAuthorizationProviderFactory,
  elicitViaUserInput,
  MCPAuthorizationManager,
  type MCPAuthorizationStateEvent,
  MCPRegistry,
  MCPVaultTokenStore,
} from '@wrongstack/mcp';
import {
  createLifecycleHooksExtension,
  createPluginLlm,
  installHostHooks,
  pluginHostPaths,
} from '@wrongstack/runtime/plugin-host';
import { bindAcpLeaderHost } from '../acp-leader/acp-leader-host.js';
import { createAcpLeaderHost } from '../acp-leader/acp-leader-host-binding.js';
import { isLaunchedByAgora } from '../agora/host-protocol.js';
import { openBrowser } from '../auth-menu/loopback-server.js';
import type { EventWiring } from '../boot/event-wiring.js';
import { effectiveMcpServers, parseLaunchMcpServers } from '../boot/mcp-config-flag.js';
import { isRestrictedMode } from '../boot/restricted-mode.js';
import { isSafeMode } from '../boot/safe-mode.js';
import { makeConfirmAwaiter } from '../permission-prompt.js';
import { installVibeProtocol } from '../vibe-protocol-wiring.js';
import { installDesignStudio } from './design-studio.js';
import type { HqPublisherRef } from './hq-telemetry.js';
import { setPromptMcpRegistry } from './mcp-instructions-contributor.js';
import { registerMcpObservability } from './metrics.js';
import { createAgent, setupCompaction } from './pipeline.js';
import { setupPlugins } from './plugins.js';
import {
  createPromptJournalRecorder,
  createPromptJournalToolCallRecorder,
} from './prompt-journal-recorder.js';
import { recordGateDecision } from './wrongtrace-gate-counters.js';
import { createWrongTraceHookPair } from './wrongtrace-hooks.js';

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

// biome-ignore lint/suspicious/noExplicitAny: large dependency bag — exact types add no safety here
type AnyRecord = Record<string, any>;

interface LifecyclePluginsDeps {
  flags: Record<string, string | boolean>;
  config: Config;
  // biome-ignore lint/suspicious/noExplicitAny: DI container shape
  container: any;
  // biome-ignore lint/suspicious/noExplicitAny: pipeline shape
  pipelines: any;
  logger: Logger;
  session: SessionWriter;
  sessionBridge: Parameters<typeof setupCompaction>[0]['sessionBridge'];
  // biome-ignore lint/suspicious/noExplicitAny: event bus
  events: any;
  modelsRegistry: ModelsRegistry;
  // biome-ignore lint/suspicious/noExplicitAny: context shape
  context: any;
  provider: Provider;
  modelCapabilitiesRef: AnyRecord;
  // biome-ignore lint/suspicious/noExplicitAny: reader
  reader: any;
  wpaths: WstackPaths;
  toolRegistry: ToolRegistry;
  providerRegistry: ProviderRegistry;
  providerAuthRegistry: ProviderAuthRegistry;
  // biome-ignore lint/suspicious/noExplicitAny: config store
  configStore: any;
  eventWiring: EventWiring;
  healthRegistry: HealthRegistry | undefined;
  skillLoader: SkillLoader;
  promptLoader: PromptLoader;
  vault: SecretVault;
  // biome-ignore lint/suspicious/noExplicitAny: metrics sink
  metricsSink: any;
  metricsStatus?: MetricsRuntimeStatus | undefined;
  /** OTLP tracer for the leader's turns, provider and tool calls. */
  tracer?: Tracer | undefined;
  // biome-ignore lint/suspicious/noExplicitAny: renderer
  renderer: any;
  // biome-ignore lint/suspicious/noExplicitAny: import
  buildProviderForIdRuntime: any;
}

interface LifecyclePluginsResult {
  hookRegistry: HookRegistry;
  hookRunner: HookRunner;
  // biome-ignore lint/suspicious/noExplicitAny: auto-compactor
  autoCompactor: any;
  effectiveMaxContextRef: { current: number };
  applyMaxContext: (
    providerId: string,
    modelId: string,
    mc: number,
    seq?: number,
    branch?: MaxContextBranch,
  ) => void;
  refreshMaxContext: (
    providerId: string,
    modelId: string,
    runtimeProviderConfig?: ProviderConfig,
  ) => Promise<void>;
  // biome-ignore lint/suspicious/noExplicitAny: agent
  agent: any;
  mcpRegistry: MCPRegistry;
  slashRegistry: SlashCommandRegistry;
  hqPublisherRef: HqPublisherRef;
  brainMailbox: RemoteMailbox;
  pluginHost: PluginHostHandle | undefined;
}

/**
 * Wire lifecycle hooks, compaction + max-context management, agent creation,
 * MCP servers, slash-registry, project mailbox, and plugins setup.
 *
 * Returns a result bag; the returned closures capture `effectiveMaxContext`
 * and `autoCompactor` internally so the caller can invoke `applyMaxContext`
 * / `refreshMaxContext` without needing those internals.
 */
export async function setupLifecycleAndPlugins(
  deps: LifecyclePluginsDeps,
): Promise<LifecyclePluginsResult> {
  const {
    flags,
    config,
    container,
    pipelines,
    logger,
    session,
    events,
    modelsRegistry,
    context,
    provider,
    modelCapabilitiesRef,
    reader,
    wpaths,
    toolRegistry,
    providerRegistry,
    providerAuthRegistry,
    configStore,
    sessionBridge,
    eventWiring,
    healthRegistry,
    skillLoader,
    promptLoader,
    vault,
    metricsSink,
    metricsStatus,
    buildProviderForIdRuntime: buildProviderForIdRuntimeFn,
  } = deps;

  // ── Lifecycle hooks ──────────────────────────────────────────────────────
  const safeMode = isSafeMode(flags);
  const hooksEnabled = flags['no-hooks'] !== true && !safeMode;
  // The prompt-journal recorder must run BEFORE the hook middleware: a
  // blocking hook short-circuits the chain, so a recorder registered after it
  // would never consume the raw marker (stale misclassification on the next
  // turn) and an allowed hook's additionalContext would leak into the journal
  // as submitted user input. Recording first journals exactly what the user
  // submitted, and always consumes the marker.
  pipelines.userInput.use(createPromptJournalRecorder());
  // `config.hooks` the way every host loads them (shared with the standalone
  // WebUI host): `--no-hooks` keeps only `policy: true` enforcement hooks, the
  // UserPromptSubmit dispatch point is installed either way, and edits to the
  // hooks block hot-reload under the same policy filter.
  const { hookRegistry, hookRunner } = installHostHooks({
    config,
    hooksEnabled,
    pipelines,
    logger,
    sessionId: () => session.id,
    configStore,
  });
  container.bind(TOKENS.HookRegistry, () => hookRegistry);

  // WrongTrace guardrail: in-process hooks on the shared executor path.
  // preToolUse denies edits to files locked by another owner (peer agent)
  // and claims the lock for this session; postToolUse releases it. Daemon
  // offline → every call allows; TTL reaps locks if a process dies
  // mid-edit. Registered AFTER the journal recorder so hook context never
  // leaks into the journal (same ordering rationale as above). Per-runner
  // hook pair: pre/post share one lock set, so this runner's release can
  // never free a fleet worker's active claim (see hooks.ts concurrency note).
  const wrongTraceHooks = createWrongTraceHookPair(
    () => session.id,
    (() => {
      const emit = (event: import('@wrongstack/wrongtrace').WrongTraceGateDecisionEvent) => {
        // Tally into the process-shared gate-decision counter (firing-rate
        // measurability) then fan out on the bus for real-time subscribers.
        recordGateDecision(event);
        events.emit('wrongtrace.gate.decision', event);
      };
      // Relative tool paths resolve against the session's cwd, not a
      // machine-wide string every project shares.
      return { emit, baseDir: () => context.cwd };
    })(),
  );
  hookRegistry.registerInProcess(
    'PreToolUse',
    'edit|write|replace|patch|codebase-ast-replace',
    wrongTraceHooks.preToolUse,
    'wrongtrace-gate',
  );
  hookRegistry.registerInProcess(
    'PostToolUse',
    'edit|write|replace|patch|codebase-ast-replace',
    wrongTraceHooks.postToolUse,
    'wrongtrace-gate',
    // Also on a denied / rejected / failed call: release the lock PreToolUse took.
    { runWhenToolSkipped: true },
  );

  // The toolCall recorder captures the agent-driven journal categories
  // (clarify_interaction, subagent_delegation, autonomous_next_step) from the
  // tools that produce them. Every executed tool call flows through this
  // pipeline, so a single middleware covers all three emission points.
  pipelines.toolCall?.use(createPromptJournalToolCallRecorder());

  // VIBE protocol — synthesize/coder input contract + final-response audit.
  installVibeProtocol(pipelines);

  // Design Studio — per-turn UI-intent detection + kit-menu injection.
  installDesignStudio({ pipelines, context });

  // ── Compaction + max context ─────────────────────────────────────────────
  const compactor = container.resolve(TOKENS.Compactor);
  // Observational hook events (PreCompact/PostCompact, SubagentStart/Stop,
  // Notification, SessionEnd) fire from the compactor seam and the bus. Lives
  // as long as the process, like the runner itself.
  bridgeLifecycleHooks({ hookRunner, events, cwd: context.cwd, compactor, logger });
  const compactionSetup = await setupCompaction({
    compactor,
    events,
    modelsRegistry,
    context,
    config,
    provider,
    pipelines,
    fullConfig: config as never,
    sessionBridge,
  });
  const effectiveMaxContextRef = { current: compactionSetup.effectiveMaxContext };
  context.provider.capabilities.maxContext = effectiveMaxContextRef.current;
  modelCapabilitiesRef.current =
    effectiveMaxContextRef.current > 0
      ? {
          maxContextTokens: effectiveMaxContextRef.current,
          supportsTools: !!context.provider.capabilities.tools,
          supportsVision: !!context.provider.capabilities.vision,
          supportsReasoning: !!context.provider.capabilities.reasoning,
        }
      : undefined;
  const { autoCompactor } = compactionSetup;

  let maxContextRefreshSeq = 0;
  const applyMaxContext = (
    providerId: string,
    modelId: string,
    mc: number,
    seq?: number | undefined,
    branch?: MaxContextBranch | undefined,
  ): void => {
    if (seq !== undefined && seq !== maxContextRefreshSeq) return;
    const previous = effectiveMaxContextRef.current;
    effectiveMaxContextRef.current = mc;
    context.provider.capabilities.maxContext = effectiveMaxContextRef.current;
    modelCapabilitiesRef.current =
      effectiveMaxContextRef.current > 0
        ? {
            maxContextTokens: effectiveMaxContextRef.current,
            supportsTools: !!context.provider.capabilities.tools,
            supportsVision: !!context.provider.capabilities.vision,
            supportsReasoning: !!context.provider.capabilities.reasoning,
          }
        : undefined;
    if (effectiveMaxContextRef.current > 0) {
      context.meta['effectiveMaxContext'] = effectiveMaxContextRef.current;
      autoCompactor?.setMaxContext(effectiveMaxContextRef.current);
      autoCompactor?.setEnabled(config.context.autoCompact !== false);
      // Window changed (model switch): re-resolve the default policy so it
      // stays scaled to the window (≥1M defaults to Deep, smaller back to
      // Balanced). A policy the user pinned for this session is left alone.
      if (context.meta[CONTEXT_WINDOW_MODE_PINNED_META_KEY] !== true) {
        const policy = resolveContextWindowPolicy(
          config.context,
          undefined,
          effectiveMaxContextRef.current,
        );
        context.meta['contextWindowMode'] = policy.id;
        context.meta['contextWindowPolicy'] = policy;
      }
    } else {
      delete context.meta['effectiveMaxContext'];
      autoCompactor?.setEnabled(false);
    }
    events.emit('ctx.max_context', {
      sessionId: context.session.id,
      providerId,
      modelId,
      maxContext: effectiveMaxContextRef.current,
    });
    eventWiring.setEffectiveMaxContext(effectiveMaxContextRef.current);

    // Debug telemetry: trace every mid-session max-context change to the
    // resolution branch that produced it. A *decrease* via a non-catalog branch
    // is the fingerprint of the "context window shrinks mid-session" bug class,
    // so it is escalated to warn; benign/increasing changes stay at debug. The
    // decision lives in the shared, unit-tested describeMaxContextChange helper.
    const telemetry = describeMaxContextChange({
      previous,
      current: effectiveMaxContextRef.current,
      providerId,
      modelId,
      branch,
    });
    if (telemetry) {
      logger[telemetry.level](telemetry.message);
    }
  };

  // The (provider, model, runtime config) the window was last resolved for, so
  // a catalog change can re-resolve the SAME target without a network trip.
  let lastMaxContextTarget:
    | { providerId: string; modelId: string; cfg: ProviderConfig | undefined }
    | undefined;

  /**
   * Re-publish the route's long-context price cliff. Every path that resolves
   * the window must call this: tier reachability depends on the window
   * (`size < maxContext`), so a switch to a model without a published step-up
   * has to CLEAR the old cap, and a catalog refresh can introduce or move a
   * tier under the model that is already active.
   *
   * The cliff is stamped with the LIVE context route (`priceCliffRouteForContext`),
   * not the lookup pair — `providerId` may name an alias whose catalog `type`
   * differs — because `readPriceCliffTokens` discards a cliff keyed to another
   * route, which would silently disable the cap.
   */
  const publishCliff = async (
    providerId: string,
    modelId: string,
    maxContext: number,
    runtimeProviderConfig: ProviderConfig | undefined,
    seq: number,
  ): Promise<void> => {
    await publishRuntimePriceCliff({
      modelsRegistry,
      providerId,
      modelId,
      providerConfig: runtimeProviderConfig ?? config.providers?.[providerId],
      maxContext,
      meta: context.meta,
      enabled: config.context.priceCliff !== false,
      routeKey: priceCliffRouteForContext(context),
      isCurrent: () => seq === maxContextRefreshSeq,
    });
  };

  const refreshMaxContext = async (
    providerId: string,
    modelId: string,
    runtimeProviderConfig?: ProviderConfig | undefined,
  ): Promise<void> => {
    lastMaxContextTarget = { providerId, modelId, cfg: runtimeProviderConfig };
    const seq = ++maxContextRefreshSeq;
    const resolveAndApply = async (): Promise<void> => {
      const { maxContext, branch } = await resolveRuntimeMaxContextDetailed({
        modelsRegistry,
        config,
        provider: context.provider,
        runtimeProviderConfig,
        providerId,
        modelId,
      });
      applyMaxContext(providerId, modelId, maxContext, seq, branch);
      await publishCliff(providerId, modelId, maxContext, runtimeProviderConfig, seq);
    };
    await resolveAndApply();
    const refreshed = await refreshRuntimeModelCatalog({
      modelsRegistry,
      logger,
      reason: `${providerId}/${modelId}`,
    });
    if (refreshed) await resolveAndApply();
  };

  // Boot now serves the cached catalog and refreshes it in the background (and
  // periodically). When a new catalog lands, re-resolve the active window from
  // it — otherwise the context bar and auto-compaction keep the cached number
  // until the next model switch. Local only: the refresh already happened.
  modelsRegistry.onCatalogChanged?.(() => {
    const providerId = lastMaxContextTarget?.providerId ?? context.provider?.id;
    const modelId = lastMaxContextTarget?.modelId ?? context.model;
    if (!providerId || !modelId) return;
    const seq = ++maxContextRefreshSeq;
    void resolveRuntimeMaxContextDetailed({
      modelsRegistry,
      config,
      provider: context.provider,
      runtimeProviderConfig: lastMaxContextTarget?.cfg,
      providerId,
      modelId,
    })
      .then(async ({ maxContext, branch }) => {
        applyMaxContext(providerId, modelId, maxContext, seq, branch);
        // A refreshed catalog can introduce, move, or drop a price tier under
        // the model that is already active — re-stamp the cliff so the ladder
        // neither keeps a boundary the catalog no longer publishes nor misses a
        // newly published one.
        await publishCliff(providerId, modelId, maxContext, lastMaxContextTarget?.cfg, seq);
      })
      .catch((err: unknown) => {
        logger.debug(`max-context re-resolve after catalog change failed: ${toErrorMessage(err)}`);
      });
  });

  // ── Agent ────────────────────────────────────────────────────────────────
  const confirmAwaiter = makeConfirmAwaiter(reader);
  const agent = createAgent({
    container,
    tools: toolRegistry,
    providers: providerRegistry,
    events,
    pipelines,
    context,
    config,
    confirmAwaiter,
    hookRunner,
    tracer: deps.tracer,
    fullConfig: config,
    source: 'cli',
  });

  // Same late-registration rule for plugin SessionStart/Stop policy hooks.
  agent.extensions.register(createLifecycleHooksExtension(hookRunner));

  // Design Studio — hold a turn whose UI changes were not inspected rendered.
  installDesignTurnGate({
    pipelines,
    extensions: agent.extensions,
    hasTool: (name) => agent.tools.get(name) !== undefined,
  });

  // An ACP agent as the leader (`--provider acp`) puts its tool calls on this
  // agent's event bus and asks through this agent's policy and prompt.
  bindAcpLeaderHost(
    createAcpLeaderHost({
      agent,
      events,
      projectRoot: wpaths.projectRoot,
      stateDir: wpaths.projectDir,
      getConfig: () => configStore.get(),
      getTool: (name) => toolRegistry.get(name),
      listTools: () => toolRegistry.list(),
      confirmAwaiter,
    }),
  );

  // ── MCP servers ──────────────────────────────────────────────────────────
  const mcpTokenStore = new MCPVaultTokenStore(
    path.join(wpaths.projectDir, 'mcp-auth.json'),
    vault,
  );
  // Without a listener the refresh provider's `reauth_required` went nowhere
  // and an expired server just failed every call with an opaque 401.
  const onMcpAuthorizationState = (event: MCPAuthorizationStateEvent): void => {
    events.emit('mcp.server.auth_state', event);
    if (event.state === 'reauth_required') {
      logger.warn(
        `MCP server "${event.serverName}" needs reauthorization — run: /mcp auth login ${event.serverName}`,
      );
    }
  };
  const mcpAuthorizationManager = new MCPAuthorizationManager({
    store: mcpTokenStore,
    onStateChange: onMcpAuthorizationState,
  });
  const mcpRegistry = new MCPRegistry({
    toolRegistry,
    events,
    log: logger,
    lazyMode: normalizeTokenSavingTier(config.features.tokenSavingMode) === 'aggressive',
    cacheDir: wpaths.cacheDir,
    taskJournalDir: path.join(wpaths.projectDir, 'mcp-tasks'),
    taskRecoveryContext: () => context,
    // Presets say `--project-root .`; resolve it against the project, not
    // wherever this process happens to be running.
    cwd: wpaths.projectRoot,
    authorizationProviderFactory: createVaultBackedMcpAuthorizationProviderFactory({
      store: mcpTokenStore,
      onStateChange: onMcpAuthorizationState,
    }),
    authorizationManager: mcpAuthorizationManager,
    // A server's mid-call form goes to the run that made the call; one asked
    // outside any call lands on the root session.
    elicitationHandler: (request) => elicitViaUserInput(request, context, { openUrl: openBrowser }),
  });
  setPromptMcpRegistry(mcpRegistry);
  // `--mcp-config` servers (normalized at boot) always start — naming them on
  // the command line is the opt-in. `features.mcp` and `--strict-mcp-config`
  // only decide whether the configured servers join them.
  const launchMcpServers =
    typeof flags['mcp-config'] === 'string'
      ? parseLaunchMcpServers(flags['mcp-config'], '--mcp-config')
      : undefined;
  const mcpServersToStart = effectiveMcpServers(
    // `--restricted` hides every MCP tool, so starting servers would only run
    // their processes for nothing.
    config.features.mcp && !safeMode && !isRestrictedMode(flags) ? config.mcpServers : undefined,
    launchMcpServers,
    flags['strict-mcp-config'] === true,
  );
  // The record key is the name: the documented `{ github: { enabled: true } }`
  // has no `name` field, so reading `cfg.name` started an unnamed server.
  for (const [name, entry] of Object.entries(mcpServersToStart)) {
    const resolved = resolveMcpServerConfig(name, entry);
    if (!resolved) {
      logger.warn(`MCP server "${name}" has no transport and matches no preset — skipped`);
      continue;
    }
    const agoraServer =
      name === 'agora-mesh' ||
      name === process.env.AGORA_MESH_SERVER ||
      (name === 'agora' && isLaunchedByAgora());
    if (agoraServer && resolved.requestTimeoutMs === undefined) {
      // Leave headroom for the mesh server to answer an empty 30-minute wait.
      resolved.requestTimeoutMs = 30 * 60 * 1000 + 5_000;
    }
    const isLaunchMcp = launchMcpServers !== undefined && Object.hasOwn(launchMcpServers, name);
    if (isLaunchMcp && canConfigureSessionToolGroup(context, `mcp:${name}`)) {
      setSessionToolGroup(context, `mcp:${name}`, 'on');
    }
    const startPromise = isLaunchMcp
      ? mcpRegistry.start(resolved, { activate: true, exposeToProvider: true })
      : mcpRegistry.start(resolved);
    void startPromise.catch((err) => {
      logger.warn(`MCP server "${name}" failed to start`, err);
    });
  }
  registerMcpObservability(healthRegistry, metricsSink, mcpRegistry);

  // ── Slash registry + mailbox + plugins ───────────────────────────────────
  // Route slash-command refusal notices into the logger so they land in the app
  // log instead of only on stderr, which a hosted surface may not show. The
  // registry keeps `process.emitWarning` as the fallback for hosts that pass no
  // sink (tests, minimal embedders).
  const onSlashNotice: SlashCommandNotice = (message) => logger.warn(message);
  const slashRegistry = new SlashCommandRegistry({ onNotice: onSlashNotice });
  const hqPublisherRef: HqPublisherRef = { current: undefined };
  const brainMailbox = getSharedProjectMailbox(
    wpaths.projectDir,
    events,
    () => hqPublisherRef.current,
  );
  const notifier = new NotifierImpl();
  const getLiveConfig = (): Config => configStore.get();
  const pluginLlm = createPluginLlm({
    provider,
    model: config.model,
    getProvider: () => context.provider,
    getModel: () => context.model,
    createProvider: (name: string) =>
      buildProviderForIdRuntimeFn({ config: configStore.get(), providerRegistry }, name),
    getConfig: getLiveConfig,
    buildProvider: (providerId: string): Provider =>
      buildProviderForIdRuntimeFn(
        { config: getLiveConfig(), providerRegistry, logger },
        providerId,
      ),
    fallbackProfileManager: container.resolve(TOKENS.FallbackProfileManager),
    statusTracker: container.resolve(TOKENS.ProviderModelStatusTracker),
    logger,
    // Route plugin completions through the same extension chain the agent loop
    // uses. Resolved per call so a plugin enabled mid-session joins the chain.
    wrapProviderCall: (request, inner) =>
      agent.extensions.wrapProviderRunner((_ctx, req) => inner(req), {
        exclude: ['fallback-model'],
      })(agent.ctx, request),
  });

  const pluginHost = await setupPlugins({
    config,
    container,
    events,
    pipelines,
    toolRegistry,
    providerRegistry,
    providerAuthRegistry,
    slashCommandRegistry: slashRegistry,
    mcpRegistry,
    log: logger,
    agent,
    sessionWriter: context.session,
    metricsSink,
    metricsStatus,
    modelsRegistry,
    healthRegistry,
    skillLoader: config.features.skills && !safeMode ? skillLoader : undefined,
    promptLoader: config.features.prompts === false ? undefined : promptLoader,
    safeMode,
    configStore,
    vault,
    paths: pluginHostPaths(wpaths, config.activeProfile),
    hookRegistry,
    mailbox: brainMailbox,
    notifier,
    llm: pluginLlm,
  });

  return {
    hookRegistry,
    hookRunner,
    autoCompactor,
    effectiveMaxContextRef,
    applyMaxContext,
    refreshMaxContext,
    agent,
    mcpRegistry,
    slashRegistry,
    hqPublisherRef,
    brainMailbox,
    pluginHost,
  };
}
