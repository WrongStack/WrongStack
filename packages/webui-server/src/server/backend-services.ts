import { TOKENS } from '@wrongstack/contracts/kernel';
import {
  DEFAULT_TOOLS_CONFIG,
  type ModelsDevModel,
  resolveContextWindowPolicy,
} from '@wrongstack/contracts/types';
import {
  CollaborationBus as CollaborationBusCtor,
  collabInjectMiddleware,
  collabPauseMiddleware,
} from '@wrongstack/coordination';
import { Agent, createEventUserInputAwaiter, isUnattendedAutonomy } from '@wrongstack/core/agent';
import { installDesignStudioMiddleware, installDesignTurnGate } from '@wrongstack/core/design';
import type { AutoCompactionMiddleware } from '@wrongstack/core/execution';
import {
  AutoCompactionMiddleware as AutoCompactionMiddlewareCtor,
  createStrategyCompactor,
  ToolExecutor,
} from '@wrongstack/core/execution';
import {
  CONTEXT_MANAGER_TOOL_NAME,
  createContextManagerTool,
} from '@wrongstack/core/infrastructure';
import {
  createLocalSkillSuggestionSetup,
  createSkillMentionMiddleware,
  createSkillSuggestionSetup,
} from '@wrongstack/core/skills';
import type { ConsolidatorSage } from '@wrongstack/core/storage';
import { SessionMemoryConsolidator } from '@wrongstack/core/storage';
import { resolveTypeSafeJudge } from '@wrongstack/core/typesafe';
import { estimateRequestTokensCalibrated, resolveWstackPaths } from '@wrongstack/core/utils';
import { makeLightSubagentFactory } from '@wrongstack/runtime';
import { getSageService, type LlmCallFn, setupSage } from '@wrongstack/sage';
import { installVibeProtocol } from '@wrongstack/sdd';
import { createBackendBrain } from './backend-brain.js';
import type { AgentServices, AgentServicesInput } from './backend-services-types.js';
import { markBoot } from './boot-timing.js';
import { setupWebUICodebaseIndexing } from './codebase-indexing.js';
import { installConversationFallback } from './conversation-fallback.js';
import { createSessionAgentManager } from './create-session-agent-manager.js';
import { discoverMailboxBridgeForWebui } from './discover-mailbox-bridge.js';
import { registerLeaderEffortTool } from './leader-effort-tool.js';
import {
  createMaxContextUpdater,
  positiveWindow,
  publishRoutePriceCliff,
} from './max-context-updater.js';
import { resolveProviderModelMetadata } from './model-catalog.js';
import { createBackendRealtimeHandlers } from './realtime-ws-handlers.js';
import { bindStandaloneAcpLeaderHost } from './standalone-acp-leader.js';
import { createStandaloneChimera } from './standalone-chimera.js';
import {
  createStandaloneAutoWake,
  createStandaloneReviewerFleet,
  installStandaloneDelegation,
  type StandaloneDelegationInput,
} from './standalone-delegation.js';
import { createStandaloneHooks } from './standalone-hooks.js';
import { loadStandalonePlugins, type StandalonePlugins } from './standalone-plugins.js';
import { installStandaloneProviderTools } from './standalone-provider-tools.js';
import { errMessage } from './ws-utils.js';

/**
 * Build the post-context agent services: pipelines + middleware, compaction,
 * tool executor + agent, Brain, and the per-feature WebSocket handlers.
 *
 * Returns everything `startWebUI` needs to wire routes + the dispatcher.
 * The `updateAutoCompactionMaxContext` closure captures the live
 * `autoCompactor` / `modelCapabilitiesRef` it built.
 */
export async function createAgentServices(input: AgentServicesInput): Promise<AgentServices> {
  const {
    config,
    wpaths,
    logger,
    projectRoot,
    workingDir,
    context,
    provider,
    container,
    toolRegistry,
    providerRegistry,
    modelsRegistry,
    events,
    memoryStore,
    modelCapabilitiesRef,
  } = input;

  // Collaboration bus — process-singleton pause/resume signal. The
  // middleware below hooks it into the toolCall pipeline so a
  // `controller` participant can halt the agent before the next tool
  // call (Phase 3 of idea #13). The same bus instance is shared with
  // the CollaborationWebSocketHandler so client pause/resume requests
  // are routed to the kernel.
  const collabBus = new CollaborationBusCtor();
  const pipelines = input.pipelines;
  // The user's `config.hooks` (policy hooks included), the plugins' hooks and the
  // WrongTrace gate on one registry, as in the CLI. First on `userInput` after
  // the prompt-journal recorder the pipelines were built with.
  const hooks = createStandaloneHooks({
    config,
    configStore: container.safeResolve(TOKENS.ConfigStore),
    pipelines,
    events,
    logger,
    projectRoot,
    context,
  });
  // Phase 4 — collab-inject. Install it first, then prepend collab-pause
  // ahead of it so a controller can pause + inject before the next tool result
  // flows through the pipeline.
  const collabInject = collabInjectMiddleware(collabBus, { logger });
  pipelines.toolCall.prepend(collabInject);
  const collabPause = collabPauseMiddleware(collabBus, { logger });
  pipelines.toolCall.prepend(collabPause);
  // Design Studio — per-turn UI-intent detection + kit-menu injection.
  installDesignStudioMiddleware({ pipelines, ctx: context });
  // VIBE protocol — synthesize/coder input contract + final-response audit.
  // Same middleware the CLI/TUI lifecycle installs, so standalone WebUI
  // honors `[VIBE]` the same way as `wstack --webui`.
  installVibeProtocol(pipelines);
  // Shared CLI/WebUI wiring: tool-call inject, opt-in turn inject, domain terms,
  // context monitor, session-end commit extractor, and throttled hygiene teardown.
  let memoryCuratorLlm: LlmCallFn | undefined;
  const runSageSessionHygiene = setupSage({
    config,
    pipelines,
    memoryStore,
    logger,
    events,
    getSessionId: () => context.activeRunSessionId ?? input.sessionGetter().id,
    projectRoot,
    // Assigned once the agent exists (its provider chain wraps the calls).
    getLlmCall: () => memoryCuratorLlm,
  });
  // CLI parity (`prepareRuntimeDispatch`): same setup, same opt-in gate, same
  // position after SAGE on the request pipeline.
  const skillSuggestion = createSkillSuggestionSetup({
    config,
    skillLoader: config.features.skills ? input.skillLoader : undefined,
    logger,
    getSessionId: () => input.sessionGetter().id,
    getAvailableToolNames: () =>
      (context.catalogTools.length > 0 ? context.catalogTools : context.tools).map(
        (tool) => tool.name,
      ),
  });
  if (skillSuggestion) pipelines.request.use(skillSuggestion);
  const localSkillSuggestion = createLocalSkillSuggestionSetup({
    config,
    skillLoader: input.skillLoader,
    logger,
    getAvailableToolNames: () =>
      (context.catalogTools.length > 0 ? context.catalogTools : context.tools).map(
        (tool) => tool.name,
      ),
  });
  if (localSkillSuggestion) pipelines.request.use(localSkillSuggestion);
  if (config.features.skills && input.skillLoader)
    pipelines.request.use(createSkillMentionMiddleware(input.skillLoader));
  const codebaseIndexing = setupWebUICodebaseIndexing({
    config,
    context,
    projectRoot,
    logger,
    events,
  });
  // Compactor — honors config.context.strategy ('hybrid' default, lossless
  // rules; 'intelligent'/'selective' resolve their provider from ctx at
  // compact()-time). eliseThreshold is a TOKEN COUNT (not a fraction).
  const compactor = createStrategyCompactor({
    strategy: config.context?.strategy,
    preserveK: config.context?.preserveK ?? 10,
    eliseThreshold: config.context?.eliseThreshold ?? 2000,
    // Match the CLI/TUI runtime: keep corrections, errors and decisions
    // verbatim while collapsing routine assistant chatter/tool protocol.
    // Without this WebUI's hybrid strategy builds an ever-growing lossless
    // digest and eventually relies on blunt emergency head/tail trimming.
    smart: true,
    summarizerModel: config.context?.summarizerModel,
    llmSelector: config.context?.llmSelector,
    getSystemOneJudge: () =>
      resolveTypeSafeJudge({ config: input.config, feature: 'compaction', logger }),
  });

  // `context_manager` — registered HERE, not in `registerCanonicalHostTools`.
  //
  // The CLI passes `contextTool` into that canonical call because it builds its
  // compactor first. This server can't: `createPreContextServices` builds the
  // tool registry (start-webui.ts) long before `createAgentServices` builds the
  // compactor above, so the canonical call runs with no compactor to hand it.
  // The result was a surface gap — the model could self-manage its context
  // under `wstack` but not in the standalone server, which boots through this
  // path.
  //
  // `registerDefault` matches the canonical registration exactly (no-op if some
  // other owner already claimed the name), and `exposeToProvider` mirrors the
  // `directNames.add(contextTool.name)` branch — it self-cancels when the tier
  // is 'off', because that leaves `_providerToolNames` undefined and the whole
  // catalog is already exposed.
  //
  // The disabled check is NOT redundant: `applyDisabled` ran during the
  // canonical call, and `ToolRegistry.disable()` ignores names that aren't
  // registered yet. Registering afterwards would otherwise resurrect a tool the
  // operator turned off in `tools.disabledTools`.
  if (!(config.tools?.disabledTools ?? []).includes(CONTEXT_MANAGER_TOOL_NAME)) {
    toolRegistry.registerDefault(createContextManagerTool({ compactor }));
    toolRegistry.exposeToProvider(CONTEXT_MANAGER_TOOL_NAME);
  }
  // `leader_effort_set` — the leader's own effort for this conversation (CLI parity:
  // cli/wiring/management-tools.ts). The override itself was already applied, restored on
  // resume and shown; only the tool was missing.
  registerLeaderEffortTool({
    toolRegistry,
    getConfig: () => input.getConfig?.() ?? input.config,
    modelsRegistry,
    events,
  });

  // Per-model catalog facts FIRST — mirrors the CLI's resolveRuntimeMaxContext
  // chain. `config.context.effectiveMaxContext` is a single model-agnostic
  // number; consulting it before the catalog pins every model to one window
  // (a stale 128k there collapsed 1M-window models across the whole config).
  // It stays as the fallback for models nothing published a window for.
  let effectiveMaxContext = 0;
  let catalogCost: ModelsDevModel['cost'] | undefined;
  // "No published tier" and "could not read the tier" are different states:
  // only the first may clear the cap. A throw leaves pricing UNKNOWN, so the
  // helper preserves whatever the route had instead of silently disabling the
  // protection for the rest of the session.
  let catalogCostKnown = false;
  try {
    const m = await resolveProviderModelMetadata(
      modelsRegistry,
      config.provider,
      context.model,
      config.providers?.[config.provider],
    );
    effectiveMaxContext = positiveWindow(m?.capabilities?.maxContext) ?? 0;
    catalogCost = m?.cost;
    catalogCostKnown = true;
  } catch {
    // best-effort: fall through to the configured value / provider capability
  }
  markBoot('backend_model_metadata');
  if (!effectiveMaxContext) {
    effectiveMaxContext = positiveWindow(config.context?.effectiveMaxContext) ?? 0;
  }
  if (!effectiveMaxContext) effectiveMaxContext = provider.capabilities.maxContext;

  // Publish the long-context price cliff for this session's route from the
  // catalog pricing already fetched above. Boot is a required stamp point: a
  // WebUI tab that opens on a cliffed model (e.g. 1M window, 2x above 200K) and
  // never switches would otherwise compact purely window-relative and fill into
  // the billed region the cap exists to avoid. Shares one helper with the model
  // switch below, so the two can never disagree about when the cap is cleared.
  context.meta ??= {};
  publishRoutePriceCliff({
    meta: context.meta,
    catalogCost,
    maxContext: effectiveMaxContext,
    routeCtx: context,
    enabled: config.context?.priceCliff !== false,
    costKnown: catalogCostKnown,
  });

  const initialContextPolicy = resolveContextWindowPolicy(
    config.context,
    undefined,
    effectiveMaxContext,
  );
  // Auto-compaction
  let autoCompactor: AutoCompactionMiddleware | undefined;
  if (config.context?.autoCompact !== false) {
    autoCompactor = new AutoCompactionMiddlewareCtor(
      compactor,
      effectiveMaxContext,
      (ctx) =>
        estimateRequestTokensCalibrated(
          ctx.messages,
          ctx.systemPrompt,
          ctx.tools ?? [],
          `${ctx.provider?.id ?? 'unknown'}/${ctx.model}`,
        ).total,
      {
        warn: initialContextPolicy.thresholds.warn,
        soft: initialContextPolicy.thresholds.soft,
        hard: initialContextPolicy.thresholds.hard,
      },
      {
        events,
        aggressiveOn: initialContextPolicy.aggressiveOn,
        policyProvider: (ctx) => {
          const policy = ctx.meta['contextWindowPolicy'];
          return policy && typeof policy === 'object'
            ? (policy as ReturnType<typeof resolveContextWindowPolicy>)
            : initialContextPolicy;
        },
      },
    );
    pipelines.contextWindow.use({ name: 'AutoCompaction', handler: autoCompactor.handler() });
  }

  /** Refresh AutoCompactionMiddleware denominator when the active model changes. */
  const updateAutoCompactionMaxContext = createMaxContextUpdater({
    config,
    // The LIVE config: input.config is the boot snapshot, so hot-reloaded
    // context limits and provider records were ignored here (F3010).
    getConfig: () => input.getConfig?.() ?? input.config,
    context,
    modelsRegistry,
    events,
    logger,
    modelCapabilitiesRef,
    autoCompactor,
  });

  // Agent
  // A form nobody answers while the tab runs eternal / parallel autonomy gets
  // no answer after the approval wait instead of holding the run.
  context.userInputAwaiter ??= createEventUserInputAwaiter(events, {
    isUnattended: (meta) => isUnattendedAutonomy(meta?.['autonomy']),
  });
  const secretScrubber = container.resolve(TOKENS.SecretScrubber);
  const renderer = container.has(TOKENS.Renderer) ? container.resolve(TOKENS.Renderer) : undefined;
  const permissionPolicy = container.resolve(TOKENS.PermissionPolicy);
  const toolExecutor = new ToolExecutor(toolRegistry, {
    permissionPolicy,
    secretScrubber,
    renderer,
    events,
    confirmAwaiter: undefined,
    iterationTimeoutMs: config.tools?.iterationTimeoutMs ?? DEFAULT_TOOLS_CONFIG.iterationTimeoutMs,
    maxToolTimeoutMs: config.tools?.maxToolTimeoutMs ?? DEFAULT_TOOLS_CONFIG.maxToolTimeoutMs,
    perIterationOutputCapBytes:
      config.tools?.perIterationOutputCapBytes ?? DEFAULT_TOOLS_CONFIG.perIterationOutputCapBytes,
    tracer: input.tracer,
    // CLI parity (cli/wiring/pipeline.ts `createAgent`): without a logger the
    // executor skips its "tool execution completed/failed" records.
    logger: container.resolve(TOKENS.Logger),
    hookRunner: hooks.hookRunner,
    // Off unless the operator opts in. The WebUI drives the same agent as the
    // CLI, so it must resolve this identically — a surface-dependent gate
    // would mean the same repo governs under `wstack` and not in the browser.
    // See packages/cli/src/wiring/pipeline.ts.
    requireKanbanGovernance:
      config.tools?.kanbanGovernance ?? DEFAULT_TOOLS_CONFIG.kanbanGovernance,
  });
  input.installToolBoundary?.(pipelines);

  markBoot('pipelines');

  // Mailbox bridge discovery — fire-and-forget. Best-effort: a failed
  // discovery never blocks the WebUI from starting.
  const webuiLogger = container.resolve(TOKENS.Logger);
  void discoverMailboxBridgeForWebui({
    projectRoot,
    config,
    logger: webuiLogger,
    ctx: context,
  }).catch((err: unknown) => {
    webuiLogger.warn('mailbox bridge discovery threw on webui boot', {
      err: errMessage(err),
    });
  });

  // Worker delegation (`delegate`), before any agent reads the tool list.
  const fleetInput: StandaloneDelegationInput = {
    container,
    toolRegistry,
    providerRegistry,
    modelsRegistry,
    events,
    tokenCounter: input.tokenCounter,
    skillLoader: input.skillLoader,
    tracer: input.tracer,
    installToolBoundary: input.installToolBoundary,
    config,
    getConfig: () => input.getConfig?.() ?? input.config,
    projectRoot,
    cwd: workingDir,
    projectSessionsDir: wpaths.projectSessions,
    session: input.sessionGetter(),
  };
  const delegation = installStandaloneDelegation(fleetInput);
  // Engine-internal reviewers (Chimera) keep a fleet when the leader may not delegate.
  const reviewerFleet = delegation ? undefined : createStandaloneReviewerFleet(fleetInput);
  const ensureReviewDirector = async () =>
    delegation
      ? delegation.host.ensureDirector()
      : ((await reviewerFleet?.ensureDirector()) ?? null);
  // Timers, watches and background shell exits wake an idle leader too, so the engine
  // keeps an auto-wake controller even when `delegate` is disabled.
  const autoWakeWithoutDelegation = delegation
    ? undefined
    : createStandaloneAutoWake({ events, getConfig: () => input.getConfig?.() ?? input.config });
  console.log(
    delegation
      ? '[WebUI] Worker delegation enabled'
      : (config.tools?.disabledTools ?? []).includes('delegate')
        ? '[WebUI] Worker delegation off: tools.disabledTools names delegate'
        : '[WebUI] Worker delegation unavailable: the engine lacks the fleet host services',
  );

  markBoot('delegation');

  const agent = new Agent({
    container,
    tools: toolRegistry,
    providers: providerRegistry,
    events,
    pipelines,
    refreshSystemPrompt: true,
    context,
    maxIterations: config.tools?.maxIterations ?? DEFAULT_TOOLS_CONFIG.maxIterations,
    iterationTimeoutMs: config.tools?.iterationTimeoutMs ?? DEFAULT_TOOLS_CONFIG.iterationTimeoutMs,
    executionStrategy:
      config.tools?.defaultExecutionStrategy ?? DEFAULT_TOOLS_CONFIG.defaultExecutionStrategy,
    perIterationOutputCapBytes:
      config.tools?.perIterationOutputCapBytes ?? DEFAULT_TOOLS_CONFIG.perIterationOutputCapBytes,
    autoExtendLimit: config.tools?.autoExtendLimit ?? DEFAULT_TOOLS_CONFIG.autoExtendLimit,
    maxAutoExtensions: config.tools?.maxAutoExtensions ?? DEFAULT_TOOLS_CONFIG.maxAutoExtensions,
    loopDetection: config.tools?.loopDetection ?? DEFAULT_TOOLS_CONFIG.loopDetection,
    confirmAwaiter: undefined,
    toolExecutor,
    tracer: input.tracer,
  });
  hooks.attach(agent);
  hooks.bridge(compactor);
  // Design Studio — hold a turn whose UI changes were not inspected rendered.
  installDesignTurnGate({
    pipelines,
    extensions: agent.extensions,
    hasTool: (name) => agent.tools.get(name) !== undefined,
  });
  // Model fallback (CLI parity: provider-runtime-setup.ts). The template agent
  // gets its own instance; every per-tab agent gets one in
  // createSessionAgentManager.
  const getLiveConfig = () => input.getConfig?.() ?? input.config;
  installConversationFallback(agent, {
    getConfig: getLiveConfig,
    providerRegistry,
    modelsRegistry,
    container,
    events,
    logger,
    // The leader's context is the one this process-wide updater serves (the desktop runs one
    // conversation per engine): a hop re-resolves its context window and compaction ceiling.
    onModelSwitch: (providerId) => updateAutoCompactionMaxContext(agent.ctx.provider, providerId),
  });
  if (config.features.memory && config.features.memoryConsolidation !== false) {
    const consSage = getSageService(memoryStore) as ConsolidatorSage | undefined;
    agent.extensions.register(
      new SessionMemoryConsolidator({
        memoryStore,
        ...(consSage ? { Sage: consSage } : {}),
      }),
    );
  }
  // `llm`, `council`, `image_generate`, `jev`/`jev_status` and the SAGE
  // `memory-curator` route, through the agent's provider chain (CLI parity:
  // cli-main-boot.ts + cli-infrastructure.ts, same shared registrations).
  const providerTools = installStandaloneProviderTools({
    agent,
    container,
    toolRegistry,
    providerRegistry,
    modelsRegistry,
    compactor,
    getConfig: getLiveConfig,
    configStore: input.configStore,
  });
  memoryCuratorLlm = providerTools.memoryCuratorLlm;
  console.log('[WebUI] Agent initialized');

  const brainServices = createBackendBrain({
    config,
    getHostConfig: () => input.config,
    context,
    provider,
    providerRegistry,
    events,
    container,
    logger,
    wpaths,
    persistBrainConfig: input.persistBrainConfig,
  });
  const { brain, brainSettings, brainRuntime, brainLog, brainMonitor } = brainServices;

  // Per-feature WebSocket handlers.
  const subagentFactory = makeLightSubagentFactory({
    container,
    providerRegistry,
    toolRegistry,
    session: input.sessionGetter(),
    projectRoot,
    statusTracker: container.safeResolve(TOKENS.ProviderModelStatusTracker),
    hookRunner: hooks.workerHookRunner,
    ...(input.installToolBoundary ? { installToolBoundary: input.installToolBoundary } : {}),
  });
  const {
    goalHandler,
    kanbanRunMirror,
    specsHandler,
    sddBoardHandler,
    sddWizardHandler,
    worktreeHandler,
    terminalHandler,
    collabHandler,
    disposeRealtimeHandlers,
  } = createBackendRealtimeHandlers({
    input,
    agent,
    brain,
    collabBus,
    secretScrubber,
    subagentFactory,
    onDisposeExtra: () => {
      brainServices.dispose();
      void delegation?.dispose().catch((err: unknown) => {
        logger.warn('delegation host dispose failed', { err: errMessage(err) });
      });
      autoWakeWithoutDelegation?.dispose();
      void reviewerFleet?.dispose().catch((err: unknown) => {
        logger.warn('reviewer fleet dispose failed', { err: errMessage(err) });
      });
      providerTools.dispose();
    },
  });

  const chimera = createStandaloneChimera({
    container,
    events,
    pipelines,
    toolRegistry,
    providerRegistry,
    modelsRegistry,
    getConfig: getLiveConfig,
    projectDir: wpaths.projectDir,
    cwd: workingDir,
    logger,
    getProjectDir: (owner) =>
      resolveWstackPaths({
        projectRoot: owner.ctx.projectRoot ?? projectRoot,
        globalRoot: wpaths.globalRoot,
      }).projectDir,
    ensureDirector: ensureReviewDirector,
  });
  chimera.attach(agent);
  // The CLI's plugin set (injection-shield, secret-scanner, dep-guard, …), same gates.
  const plugins: StandalonePlugins | undefined =
    input.hostPlugins === false
      ? undefined
      : await loadStandalonePlugins({
          config,
          getConfig: getLiveConfig,
          container,
          events,
          pipelines,
          toolRegistry,
          providerRegistry,
          modelsRegistry,
          mcpRegistry: input.mcpRegistry,
          hookRegistry: hooks.hookRegistry,
          logger,
          wpaths,
          agent,
          getSession: input.sessionGetter,
          skillLoader: input.skillLoader,
          vault: input.vault,
          safeMode: hooks.safeMode,
        });
  markBoot('plugins');
  const onAgentCreated = (created: Agent): void => {
    chimera.attach(created);
    hooks.attach(created);
    plugins?.attach(created);
  };
  const MAX_CONCURRENT_SESSION_AGENTS = 4;
  /**
   * One Agent per open tab.
   *
   * The shared registry owns the bookkeeping (cap, eviction order, the
   * placeholder-writer question); only the CONSTRUCTION is local, because a
   * standalone session agent inherits this host's tool/iteration config rather
   * than cloning a template agent's.
   */
  const { sessionAgents } = createSessionAgentManager({
    agent,
    MAX_CONCURRENT_SESSION_AGENTS,
    input,
    projectRoot,
    workingDir,
    context,
    modelsRegistry,
    container,
    toolRegistry,
    providerRegistry,
    events,
    pipelines,
    config,
    getConfig: input.getConfig,
    toolExecutor,
    logger,
    updateMaxContext: updateAutoCompactionMaxContext,
    onAgentCreated,
    onSessionEnd: chimera.finish,
    onSessionRelease: chimera.release,
  });
  const getAgentForSession = (sessionId?: string): Agent => sessionAgents.get(sessionId);
  // An ACP agent leading a tab (`acp`): its tool cards, permission requests and fleet tools go
  // through that tab's own agent (CLI parity: lifecycle-plugins.ts + webui-server.ts).
  const acpLeader = bindStandaloneAcpLeaderHost({
    agent,
    events,
    projectRoot,
    stateDir: wpaths.projectDir,
    getConfig: getLiveConfig,
    toolRegistry,
    peekAgent: (sessionId) => sessionAgents.peek(sessionId),
  });

  return {
    collabBus,
    compactor,
    autoCompactor,
    toolExecutor,
    agent,
    getAgent: getAgentForSession,
    // Read-only lookups go through `peek`: `get` CREATES, so asking a question
    // about a stale session id used to materialise an agent for it and could
    // evict a live tab's.
    peekAgent: (sessionId?: string) => sessionAgents.peek(sessionId),
    // Conversations holding a live agent. A setting that belongs to the whole
    // project has to reach every one of them, not just the leader.
    sessionAgentIds: () => sessionAgents.ids(),
    isSessionLive: (sessionId: string) => sessionAgents.isLive(sessionId),
    // Journal durability for the tabs that are NOT the leader's — the host's
    // own teardown and salvage hook only know the leader's writer.
    flushSessionJournalsSync: () => sessionAgents.flushAllSync(),
    closeSessionJournals: () => sessionAgents.closeAll(),
    closeChimera: () => chimera.dispose(),
    closeAcpLeader: () => acpLeader.dispose(),
    closePlugins: async () => {
      try {
        await plugins?.dispose();
      } finally {
        hooks.dispose();
      }
    },
    pluginUiRegistry: plugins?.uiRegistry,
    pluginSlashRegistry: plugins?.slashRegistry,
    reloadPlugins: plugins?.reloadExternal,
    permissionPolicy,
    pipelines,
    brain,
    brainSettings,
    brainRuntime,
    brainLog,
    brainMonitor,
    // Getter: ledger toggles swap the instance, shutdown must stop the LIVE one.
    get brainLedger() {
      return brainServices.brainLedger;
    },
    codebaseIndexing,
    subagentFactory,
    delegation,
    ensureReviewDirector,
    autoWake: delegation ?? autoWakeWithoutDelegation,
    goalHandler,
    kanbanRunMirror,
    specsHandler,
    sddBoardHandler,
    sddWizardHandler,
    worktreeHandler,
    terminalHandler,
    collabHandler,
    disposeRealtimeHandlers,
    runSageSessionHygiene,
    updateAutoCompactionMaxContext,
  };
}
