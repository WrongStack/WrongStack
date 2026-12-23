import type { Container } from '@wrongstack/contracts/kernel';
import { TOKENS } from '@wrongstack/contracts/kernel';
import type { Logger } from '@wrongstack/contracts/types';
import { FLEET_ROSTER } from '@wrongstack/coordination';
import { gatedEnhancerReasoning } from '@wrongstack/core/execution';
import type { MultiAgentHost } from '@wrongstack/fleet';
import { createAuthPanelHost } from '../auth-menu/panel-service.js';
import { isSafeMode } from '../boot/safe-mode.js';
import type { CliGovernanceRuntimeHandle } from '../cli-main-helpers.js';
import { createPickableProvidersLoader } from '../cli-main-helpers.js';
import type { CliRunState } from '../cli-main-state.js';
import { reasoningEffortVocabulary } from '../picker-effort.js';
import { createRuntimeControllerDeps } from './runtime-controller-deps.js';
import { createRuntimeLifecycleDeps } from './runtime-lifecycle-deps.js';
import { createRuntimePickerDeps } from './runtime-picker-deps.js';
import { toExecuteDeps } from './to-execute-deps.js';

// Bag params are typed by their CONSUMER: every field flows into toExecuteDeps
// — directly or via one of the runtime deps factories — so each type is an
// indexed access of that destination. The aliases track the factories
// automatically when their params change.
type X = Parameters<typeof toExecuteDeps>[0];
type RC = Parameters<typeof createRuntimeControllerDeps>[0];
type RP = Parameters<typeof createRuntimePickerDeps>[0];
type RL = Parameters<typeof createRuntimeLifecycleDeps>[0];
type AUP = Parameters<typeof createAuthPanelHost>[0];

export async function runCliExecution(params: {
  core: {
    agent: X['core']['agent'];
    events: X['core']['events'];
    slashRegistry: X['core']['slashRegistry'];
    tokenCounter: X['core']['tokenCounter'];
    sessionRef: NonNullable<X['core']['sessionRef']>;
    activateSession: X['core']['activateSessionIdentity'];
    config: X['core']['config'];
    configStore: X['core']['configStore'];
    wpaths: X['core']['wpaths'];
    projectRoot: string;
    flags: X['core']['flags'];
    positional: X['core']['positional'];
    updateInfo: X['core']['updateInfo'];
  };
  session: {
    attachments: X['session']['attachments'];
    brainMailbox: X['session']['mailbox'];
    session: X['session']['session'];
    mcpRegistry: X['session']['mcpRegistry'];
    queueStore: X['session']['queueStore'];
    context: X['session']['context'];
    detachTodosCheckpoint: X['session']['detachTodosCheckpoint'];
    sessResult: {
      rebindTodosCheckpoint: X['session']['rebindTodosCheckpoint'];
      restoredMessages: X['session']['restoredMessages'];
      restoredToolCalls: X['session']['restoredToolCalls'];
      restoredEvents: X['session']['restoredEvents'];
    };
    sessionStore: X['session']['sessionStore'];
    memoryStore: NonNullable<X['session']['memoryStore']>;
    vectorMemoryStore: X['session']['vectorMemoryStore'];
    vectorMemoryModelCacheDir: X['session']['vectorMemoryModelCacheDir'];
    modeStore: X['session']['modeStore'];
    needsSetup: X['session']['needsSetup'];
  };
  providers: {
    statusTracker: X['provider']['statusTracker'];
    multiAgentHost: MultiAgentHost;
    modelsRegistry: X['provider']['modelsRegistry'];
    savedProviderCfg: X['provider']['savedProviderCfg'];
    resolvedProvider: X['provider']['resolvedProvider'];
    logger: Logger;
    switchProviderAndModel: X['provider']['switchProviderAndModel'];
    reloadProviderConfig: () => Promise<void>;
    applyMaxContext: NonNullable<X['provider']['onModelContextResolved']>;
  };
  ui: {
    renderer: X['ui']['renderer'];
    reader: X['ui']['reader'];
    secretInputController: X['ui']['secretInputController'];
    effectiveMaxContextRef: { readonly current: X['ui']['effectiveMaxContext'] };
    stats: X['ui']['stats'];
    skillLoader: X['ui']['skillLoader'];
    promptLoader: X['ui']['promptLoader'];
    modeId: X['ui']['modeId'];
  };
  fleet: {
    coordinatorController: X['fleet']['coordinatorController'];
    fleetStreamController: X['fleet']['fleetStreamController'];
    agentTranscripts?: X['fleet']['agentTranscripts'];
    agentMonitor?: X['fleet']['agentTranscripts'];
    vault: AUP['vault'];
    profileConfigPath: string;
    providerAuthRegistry: NonNullable<AUP['providerAuthRegistry']>;
    onPanelOpen: X['fleet']['onPanelOpen'];
  };
  controls: {
    interruptController: RC['interruptController'];
    enhanceController: RC['enhanceController'];
    getActiveReasoningConfig: () => Parameters<typeof gatedEnhancerReasoning>[0];
    configRef: { current: X['core']['config'] };
    buildProviderForModel: RC['buildProviderForModel'];
    statuslineHiddenItems: RC['statuslineHiddenItems'];
    setStatuslineHiddenItems: NonNullable<RC['setStatuslineHiddenItems']>;
    saveStatuslineHiddenItems: NonNullable<RC['saveStatuslineHiddenItems']>;
    statuslineLines?: RC['statuslineLines'];
    setStatuslineLines?: NonNullable<RC['setStatuslineLines']>;
    saveStatuslineLines?: NonNullable<RC['saveStatuslineLines']>;
    statuslineDensities?: RC['statuslineDensities'];
    setStatuslineDensities?: NonNullable<RC['setStatuslineDensities']>;
    saveStatuslineDensities?: NonNullable<RC['saveStatuslineDensities']>;
    statuslineOrder?: RC['statuslineOrder'];
    setStatuslineOrder?: NonNullable<RC['setStatuslineOrder']>;
    saveStatuslineOrder?: NonNullable<RC['saveStatuslineOrder']>;
    setYoloMode: NonNullable<RC['getYolo']>;
    /** Retain the owner, not a copy of values that slash commands can change. */
    run: CliRunState;
    container: Container;
    sessionBridge: RC['sessionBridge'];
    autoCompactor: RC['autoCompactor'];
  };
  picker: {
    getPluginPickerItems: RP['getPluginItems'];
    togglePluginFromPicker: RP['togglePlugin'];
    getToolPickerItems: RP['getToolItems'];
    brain: RP['brain'];
    brainSettings: RP['brainSettings'];
    brainRuntime: RP['brainRuntime'];
    brainLog: ReturnType<NonNullable<RP['getBrainLog']>>;
  };
  lifecycle: {
    sddRunRegistry: RL['sddRunRegistry'];
    eternalListeners: RL['eternalListeners'];
    stageListeners: RL['stageListeners'];
    runSageSessionHygiene: RL['runSageSessionHygiene'];
    pluginHost: RL['pluginHost'];
    teardownHandlers: RL['teardownHandlers'];
    governanceHandle: CliGovernanceRuntimeHandle | undefined;
    setConfig: RC['setConfig'];
  };
}): Promise<number> {
  const {
    core: {
      agent,
      events,
      slashRegistry,
      tokenCounter,
      sessionRef,
      activateSession,
      config,
      configStore,
      wpaths,
      projectRoot,
      flags,
      positional,
      updateInfo,
    },
    session: {
      attachments,
      brainMailbox,
      session,
      mcpRegistry,
      queueStore,
      context,
      detachTodosCheckpoint,
      sessResult,
      sessionStore,
      memoryStore,
      vectorMemoryStore,
      vectorMemoryModelCacheDir,
      modeStore,
      needsSetup,
    },
    providers: {
      statusTracker,
      multiAgentHost,
      modelsRegistry,
      savedProviderCfg,
      resolvedProvider,
      logger,
      switchProviderAndModel,
      reloadProviderConfig,
      applyMaxContext,
    },
    ui: {
      renderer,
      reader,
      secretInputController,
      effectiveMaxContextRef,
      stats,
      skillLoader,
      promptLoader,
      modeId,
    },
    fleet: {
      coordinatorController,
      fleetStreamController,
      agentTranscripts,
      agentMonitor,
      vault,
      profileConfigPath,
      providerAuthRegistry,
      onPanelOpen,
    },
    controls: {
      interruptController,
      enhanceController,
      getActiveReasoningConfig,
      configRef,
      buildProviderForModel,
      statuslineHiddenItems,
      setStatuslineHiddenItems,
      saveStatuslineHiddenItems,
      statuslineLines,
      setStatuslineLines,
      saveStatuslineLines,
      statuslineDensities,
      setStatuslineDensities,
      saveStatuslineDensities,
      statuslineOrder,
      setStatuslineOrder,
      saveStatuslineOrder,
      setYoloMode,
      run,
      container,
      sessionBridge,
      autoCompactor,
    },
    picker: {
      getPluginPickerItems,
      togglePluginFromPicker,
      getToolPickerItems,
      brain,
      brainSettings,
      brainRuntime,
      brainLog,
    },
    lifecycle: {
      sddRunRegistry,
      eternalListeners,
      stageListeners,
      runSageSessionHygiene,
      pluginHost,
      teardownHandlers,
      governanceHandle,
      setConfig,
    },
  } = params;

  const { execute } = await import('../execution.js');

  return execute(
    toExecuteDeps({
      core: {
        agent,
        events,
        slashRegistry,
        tokenCounter,
        logger,
        sessionRef,
        activateSessionIdentity: activateSession,
        config,
        configStore,
        vault,
        wpaths,
        projectRoot,
        flags,
        positional,
        updateInfo,
        pluginUiRegistry: pluginHost?.uiRegistry,
      },
      session: {
        attachments,
        mailbox: brainMailbox,
        session,
        mcpRegistry,
        queueStore,
        context,
        detachTodosCheckpoint,
        rebindTodosCheckpoint: sessResult.rebindTodosCheckpoint,
        sessionStore,
        memoryStore,
        vectorMemoryStore,
        vectorMemoryModelCacheDir,
        modeStore,
        restoredMessages: sessResult.restoredMessages,
        restoredToolCalls: sessResult.restoredToolCalls,
        restoredEvents: sessResult.restoredEvents,
        needsSetup,
      },
      provider: {
        statusTracker,
        providerAuthRegistry,
        sddSubagentFactory: multiAgentHost.makeSubagentFactory(config),
        modelsRegistry,
        savedProviderCfg: savedProviderCfg as
          | import('@wrongstack/contracts/types').ProviderConfig
          | undefined,
        resolvedProvider: resolvedProvider ?? undefined,
        getPickableProviders: createPickableProvidersLoader({
          modelsRegistry,
          logger,
          // Auth can mutate providers in-process or through another surface.
          // Read the live store after the credential watcher has merged the
          // change; the `config` parameter is only the boot-time snapshot.
          getConfig: () => configStore.get(),
        }),
        switchProviderAndModel,
        onModelContextResolved: (providerId, modelId, maxContext) => {
          applyMaxContext(providerId, modelId, maxContext);
        },
      },
      ui: {
        renderer,
        reader,
        secretInputController,
        effectiveMaxContext: effectiveMaxContextRef.current,
        getEffectiveMaxContext: () => effectiveMaxContextRef.current,
        stats,
        skillLoader: config.features.skills && !isSafeMode(flags) ? skillLoader : undefined,
        promptLoader: config.features.prompts === false ? undefined : promptLoader,
        modeId,
      },
      fleet: {
        director: run.director ?? null,
        getDirector: () => run.director,
        releaseSessionHelpers: (sessionId: string) => multiAgentHost.releaseSession(sessionId),
        coordinatorController,
        fleetRoster: FLEET_ROSTER as Record<string, { name: string }>,
        fleetStreamController,
        agentTranscripts: agentTranscripts ?? agentMonitor,
        authHost: createAuthPanelHost({
          vault,
          modelsRegistry,
          profileConfigPath,
          providerAuthRegistry,
          onProvidersChanged: reloadProviderConfig,
        }),
        onPanelOpen,
      },
      controllers: createRuntimeControllerDeps({
        interruptController,
        enhanceController,
        getEnhancerReasoning: async (providerId = context.provider.id, modelId = context.model) => {
          if (providerId === context.provider.id && modelId === context.model) {
            return gatedEnhancerReasoning(getActiveReasoningConfig());
          }
          try {
            const direct = await modelsRegistry.getModel(providerId, modelId);
            if (direct) return gatedEnhancerReasoning(direct.capabilities.reasoningConfig);
            const providerType = configRef.current.providers?.[providerId]?.type;
            if (providerType && providerType !== providerId) {
              const typed = await modelsRegistry.getModel(providerType, modelId);
              return gatedEnhancerReasoning(typed?.capabilities.reasoningConfig);
            }
          } catch {
            // Unknown/custom model: omit the optional reasoning field.
          }
          return undefined;
        },
        getActiveModelReasoningEffortLevels: () =>
          reasoningEffortVocabulary(getActiveReasoningConfig()),
        buildProviderForModel,
        context,
        getConfig: () => configRef.current,
        setConfig: (nextConfig) => {
          setConfig(nextConfig);
          configRef.current = nextConfig;
        },
        statuslineHiddenItems,
        setStatuslineHiddenItems,
        saveStatuslineHiddenItems,
        statuslineLines,
        setStatuslineLines,
        saveStatuslineLines,
        statuslineDensities,
        setStatuslineDensities,
        saveStatuslineDensities,
        statuslineOrder,
        setStatuslineOrder,
        saveStatuslineOrder,
        getYolo: setYoloMode,
        onYolo: setYoloMode,
        getAutonomy: () => run.autonomyMode,
        setAutonomy: (mode) => {
          run.autonomyMode = mode;
        },
        getNextPredict: () => run.nextPredictEnabled,
        setNextPredict: (enabled) => {
          run.nextPredictEnabled = enabled;
        },
        agent,
        setPermissionYolo: (enabled) => {
          container.resolve(TOKENS.PermissionPolicy).setYolo?.(enabled);
          // The policy decides YOLO per conversation and only falls back to
          // its process flag, so the live context has to move with it.
          agent.ctx.meta['yolo'] = enabled;
        },
        setLogLevel: (level) => {
          container.resolve(TOKENS.Logger).level = level;
        },
        sessionBridge,
        autoCompactor,
        multiAgentHost,
        events,
        getSessionId: () => sessionRef.current?.id ?? session.id,
      }),
      picker: createRuntimePickerDeps({
        getConfig: () => configRef.current,
        setConfig: (nextConfig) => {
          setConfig(nextConfig);
          configRef.current = nextConfig;
        },
        profileConfigPath,
        mcpRegistry,
        // cli-main attaches toolRegistry onto the Context object dynamically
        // (core Context does not declare it). The previous `?? agent.ctx.tools`
        // fallback was a latent crash: ctx.tools is a Tool[], which cannot
        // satisfy the ToolRegistry the picker calls into.
        toolRegistry: (context as unknown as { toolRegistry: RP['toolRegistry'] }).toolRegistry,
        configStore,
        getPluginItems: getPluginPickerItems,
        togglePlugin: togglePluginFromPicker,
        getToolItems: getToolPickerItems,
        brain,
        brainSettings,
        brainRuntime,
        getBrainLog: () => brainLog,
      }),
      lifecycles: createRuntimeLifecycleDeps({
        getConfig: () => configRef.current,
        context,
        getCurrentSuggestions: () => run.currentSuggestions,
        setCurrentSuggestions: (suggestions) => {
          run.currentSuggestions = suggestions;
        },
        getEternalEngine: () => run.eternalEngine,
        getParallelEngine: () => run.parallelEngine,
        sddRunRegistry,
        projectRoot,
        paths: {
          projectSpecs: wpaths.projectSpecs,
          projectTaskGraphs: wpaths.projectTaskGraphs,
          projectSddSession: wpaths.projectSddSession,
          projectSddBoards: wpaths.projectSddBoards,
        },
        eternalListeners,
        stageListeners,
        runSageSessionHygiene,
        pluginHost,
        teardownHandlers,
        stats,
        events,
        logger,
      }),
    }),
  ).finally(async () => {
    const governanceCleanup = await governanceHandle?.close();
    if (governanceCleanup && !governanceCleanup.ok) {
      logger.warn(`governance: ${governanceCleanup.action} cleanup failed`, {
        message: governanceCleanup.message,
      });
    }
    memoryStore.dispose();
  });
}
