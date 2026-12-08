import { type EventBus, TOKENS } from '@wrongstack/contracts/kernel';
import type { Config, Logger, ModelsRegistry, Provider } from '@wrongstack/contracts/types';
import { resolveContextWindowPolicy } from '@wrongstack/contracts/types';
import {
  Agent,
  type AgentPipelines,
  type Context,
  createDefaultPipelines,
  createEventUserInputAwaiter,
  installPipelineErrorBoundaries,
} from '@wrongstack/core/agent';
import {
  AutoCompactionMiddleware,
  createModelRuntimeMiddleware,
  ToolExecutor,
} from '@wrongstack/core/execution';
import type { ProviderRegistry, ToolRegistry } from '@wrongstack/core/registry';
import type { SessionEventBridge } from '@wrongstack/core/storage';
import { createSessionEventBridge, resolveAuditLevel } from '@wrongstack/core/storage';
import { estimateRequestTokensCalibrated, priceCliffRouteForContext } from '@wrongstack/core/utils';
import { publishRuntimePriceCliff, resolveRuntimeMaxContext } from '@wrongstack/fleet';
import { bootstrapMailboxBridgeAtStartup } from './mailbox-bridge-bootstrap.js';

type CompactionDriver = ConstructorParameters<typeof AutoCompactionMiddleware>[0];

export function setupPipelines(params: {
  events: EventBus;
  logger: Logger;
  /**
   * Optional request overrides applied on every outgoing request. Used by the
   * model-runtime middleware to map shared reasoning/cache settings into the
   * provider `Request`, gated by the active model's capabilities.
   */
  modelRuntime?: Parameters<typeof createModelRuntimeMiddleware>[0] | undefined;
}): AgentPipelines {
  const { events, logger } = params;
  const pipelines = createDefaultPipelines();

  // Model-runtime middleware: overlay Config.modelRuntime onto every request.
  // Installed first so all hosts (REPL/TUI/WebUI) share one behavior — UIs only
  // need to mutate Config.modelRuntime for the change to take effect.
  if (params.modelRuntime) {
    const modelRuntimeOpts = params.modelRuntime;
    pipelines.request.use(createModelRuntimeMiddleware(modelRuntimeOpts));
    pipelines.request.use({
      name: 'ModelReasoningSummary',
      handler: async (req, next) => {
        const summary = modelRuntimeOpts.getSettings()?.reasoning?.summary;
        if (summary && req.reasoning?.summary === undefined) {
          return next({
            ...req,
            reasoning: { ...(req.reasoning ?? {}), summary },
          });
        }
        return next(req);
      },
    } satisfies ReturnType<typeof createModelRuntimeMiddleware>);
  }

  installPipelineErrorBoundaries(pipelines, { events, logger });
  return pipelines;
}

export async function setupCompaction(params: {
  compactor: CompactionDriver;
  events: EventBus;
  modelsRegistry: ModelsRegistry;
  context: Context;
  config: {
    provider?: string | undefined;
    model?: string | undefined;
    providers?: import('@wrongstack/contracts/types').Config['providers'] | undefined;
    context: {
      mode?: import('@wrongstack/contracts/types').ContextWindowModeSelectionId | undefined;
      autoCompact?: boolean | undefined;
      warnThreshold: number;
      softThreshold: number;
      hardThreshold: number;
      preserveK?: number | undefined;
      eliseThreshold?: number | undefined;
      targetLoad?: number | undefined;
      effectiveMaxContext?: number | undefined;
      /** Cap compaction at the model's long-context price cliff (default: on). */
      priceCliff?: boolean | undefined;
    };
    /** Slice that may contain session.auditLevel (for future richer logging). */
    session?: { auditLevel?: 'minimal' | 'standard' | 'full' | undefined } | undefined;
  };
  provider: Provider;
  pipelines: AgentPipelines;
  /** Full config object (preferred) so we can reliably read session.auditLevel. */
  fullConfig?:
    | { session?: { auditLevel?: 'minimal' | 'standard' | 'full' | undefined } | undefined }
    | undefined;
  /** Real SessionWriter (used if no pre-created bridge is passed). */
  sessionWriter?: import('@wrongstack/contracts/types').SessionWriter | undefined;
  /** Pre-created SessionEventBridge (preferred for sharing across error + compaction + future events). */
  sessionBridge?: SessionEventBridge | undefined;
}): Promise<{
  effectiveMaxContext: number;
  autoCompactor: AutoCompactionMiddleware | undefined;
  /** The bridge the auto-compactor writes through. Surfaced so the host can
   *  apply a live `auditLevel` change (TUI `/settings`) via setAuditLevel(). */
  sessionBridge: SessionEventBridge | undefined;
}> {
  const {
    compactor,
    events,
    modelsRegistry,
    context,
    config,
    provider,
    pipelines,
    fullConfig,
    sessionWriter,
    sessionBridge: providedBridge,
  } = params;
  const effectiveMaxContext = await resolveRuntimeMaxContext({
    modelsRegistry,
    config,
    provider,
    providerId: config.provider ?? provider.id,
    modelId: config.model ?? context.model,
  });
  const initialPolicy = resolveContextWindowPolicy(config.context, undefined, effectiveMaxContext);
  context.meta ??= {};
  context.meta['contextWindowMode'] = initialPolicy.id;
  context.meta['contextWindowPolicy'] = initialPolicy;
  // Publish the model's long-context price cliff so auto-compaction fires at
  // min(threshold x window, cliff) instead of filling a 1M window into the 2x
  // tier. Best-effort: no published cliff (or `context.priceCliff: false`)
  // clears the key, which leaves the ladder purely window-relative.
  //
  // The cliff is RESOLVED for the billed model but STAMPED with the live route
  // identity the compaction middleware reads back
  // (`priceCliffRouteForContext(ctx)` — `ctx.provider?.id` / `ctx.model`).
  // `readPriceCliffTokens` ignores a cliff whose `routeKey` names another
  // route, so publishing with catalog/config-level ids instead would silently
  // disable the cap exactly when the two disagree (provider alias, or a config
  // default model that is not the session's model).
  const liveModelId = context.model ?? config.model;
  await publishRuntimePriceCliff({
    modelsRegistry,
    providerId: config.provider ?? provider.id,
    modelId: liveModelId,
    providerConfig: config.providers?.[config.provider ?? provider.id],
    routeKey: priceCliffRouteForContext(context),
    maxContext: effectiveMaxContext,
    meta: context.meta,
    enabled: config.context.priceCliff !== false,
  });
  let autoCompactor: AutoCompactionMiddleware | undefined;
  let resolvedBridge: SessionEventBridge | undefined;
  // Skip auto-compaction when the context window is unknown (0).
  // Guessing would trigger premature compaction and degrade the session.
  //
  // The middleware is installed whenever the window is known, REGARDLESS of the
  // autoCompact flag — the flag only sets the initial enabled state. This lets
  // the TUI `/settings` picker flip auto-compaction on/off live (the handler is
  // a pass-through while disabled) without re-registering middleware.
  if (effectiveMaxContext > 0) {
    // Resolve audit level from fullConfig (preferred) or the config slice.
    const auditLevel = resolveAuditLevel(fullConfig ?? config);

    // Use pre-provided bridge if available (recommended, so errors + compaction share the same bridge).
    // Otherwise fall back to creating one from the writer.
    const sessionBridge = providedBridge ?? createSessionEventBridge(sessionWriter, auditLevel);
    resolvedBridge = sessionBridge;

    autoCompactor = new AutoCompactionMiddleware(
      compactor,
      effectiveMaxContext,
      // Calibrated estimator: recordActualUsage() is called after each API
      // response so this converges on real token counts for compaction decisions.
      (ctx) =>
        estimateRequestTokensCalibrated(
          ctx.messages,
          ctx.systemPrompt,
          ctx.tools ?? [],
          `${ctx.provider?.id ?? 'unknown'}/${ctx.model}`,
        ).total,
      initialPolicy.thresholds,
      {
        aggressiveOn: initialPolicy.aggressiveOn,
        failureMode: 'throw_on_hard',
        events,
        policyProvider: (ctx) => {
          const policy = ctx.meta?.['contextWindowPolicy'];
          return policy && typeof policy === 'object'
            ? (policy as {
                thresholds: { warn: number; soft: number; hard: number };
                aggressiveOn: 'hard' | 'soft' | 'warn';
                targetLoad: number;
              })
            : null;
        },
        sessionBridge,
      },
    );
    // The autoCompact flag becomes the initial on/off state; the middleware
    // is always wired so /settings can toggle it live.
    autoCompactor.setEnabled(config.context.autoCompact !== false);
    pipelines.contextWindow.use({ name: 'AutoCompaction', handler: autoCompactor.handler() });
  }
  return { effectiveMaxContext, autoCompactor, sessionBridge: resolvedBridge };
}

export function createAgent(params: {
  container: import('@wrongstack/contracts/kernel').Container;
  tools: ToolRegistry;
  providers: ProviderRegistry;
  events: EventBus;
  pipelines: AgentPipelines;
  context: Context;
  config: {
    tools: {
      maxIterations: number;
      iterationTimeoutMs: number;
      /** Hard upper bound for a single tool call timeout. Defaults to 5 minutes. */
      maxToolTimeoutMs?: number | undefined;
      defaultExecutionStrategy: 'parallel' | 'sequential' | 'smart';
      perIterationOutputCapBytes: number;
      /** Opt-in Kanban governance gate; see ToolsConfig.kanbanGovernance. */
      kanbanGovernance?: boolean | undefined;
      loopDetection?: import('@wrongstack/contracts/types').LoopDetectionConfig | undefined;
      autoExtendLimit?: boolean | undefined;
      maxAutoExtensions?: number | undefined;
    };
  };
  confirmAwaiter: import('@wrongstack/core/agent').AgentInit['confirmAwaiter'];
  permissionPolicy?: import('@wrongstack/contracts/types').PermissionPolicy | undefined;
  tracer?: import('@wrongstack/contracts/types').Tracer | undefined;
  /** Optional lifecycle hook runner — wired into the tool executor (PreToolUse/PostToolUse). */
  hookRunner?: import('@wrongstack/core/hooks').HookRunner | undefined;
  /**
   * Full Config object, used for `features.mailboxBridge` gating and
   * forwarded to `bootstrapMailboxBridgeAtStartup`. Optional — when
   * omitted, the bootstrap defaults to 'off' (i.e. never run), so tests
   * and embedders get no detached bridge process unless they ask for one
   * with `{ features: { mailboxBridge: 'auto' } }`.
   */
  fullConfig?: Pick<Config, 'features'> | undefined;
  /** Surface label for the bootstrap log breadcrumb. */
  source?: 'cli' | 'webui' | 'eternal' | undefined;
}): Agent {
  if (!params.context.userInputAwaiter) {
    params.context.userInputAwaiter = createEventUserInputAwaiter(params.events);
  }
  const secretScrubber = params.container.resolve(TOKENS.SecretScrubber);
  const renderer = params.container.has(TOKENS.Renderer)
    ? params.container.resolve(TOKENS.Renderer)
    : undefined;
  const logger = params.container.resolve(TOKENS.Logger);
  const toolExecutorOptions = {
    permissionPolicy: params.permissionPolicy ?? params.container.resolve(TOKENS.PermissionPolicy),
    secretScrubber,
    renderer,
    events: params.events,
    confirmAwaiter: params.confirmAwaiter,
    iterationTimeoutMs: params.config.tools.iterationTimeoutMs,
    maxToolTimeoutMs: params.config.tools.maxToolTimeoutMs ?? 300_000,
    perIterationOutputCapBytes: params.config.tools.perIterationOutputCapBytes,
    tracer: params.tracer,
    logger,
    hookRunner: params.hookRunner,
    // Kanban tracks work; it does not gate it. When this was hard-wired `true`
    // a mutating tool was refused until a managed card existed, carried a
    // description and acceptance criteria, and had been started — so the
    // session spent its effort on card ceremony instead of the work the card
    // describes. Cards still advance and boards still mirror; path-scoped
    // `boundary` policies (the actual access control) are unaffected and still
    // enforced.
    //
    // It stays OFF by default, but is now an operator switch rather than a
    // literal: `tools.kanbanGovernance: true` opts an installation in. The
    // four hosts (this pipeline, mcp-serve, acp-server-agent, and the fleet
    // subagent factory) must resolve it identically, or a subagent would run
    // under a different contract than the leader that dispatched it.
    requireKanbanGovernance: params.config.tools.kanbanGovernance ?? false,
  };
  const toolExecutor = new ToolExecutor(params.tools, toolExecutorOptions);

  // Mailbox bridge bootstrap — opt-in, best-effort, fire-and-forget.
  // No-ops unless `features.mailboxBridge` is 'auto'; see the default-off
  // rationale on that field. Runs after the tool executor is built (so
  // tool construction errors surface first, before we attempt
  // cross-process IPC) and before the Agent is constructed.
  //
  // We don't await: createAgent is sync, and waiting up to 5s for the
  // bridge during boot would visibly delay startup for the users who did
  // opt in. The handle lands on ctx.meta asynchronously; the agent's own
  // mailbox access never depends on it — that path is RemoteMailbox over
  // IPC, which is unaffected by whether the HTTP bridge is up.
  void bootstrapMailboxBridgeAtStartup({
    projectRoot: params.context.projectRoot,
    config: params.fullConfig,
    logger,
    source: params.source ?? 'cli',
    ctx: params.context,
  }).catch((err: unknown) => {
    logger.warn('mailbox bridge bootstrap threw', {
      err: err instanceof Error ? err.message : String(err),
    });
  });

  return new Agent({
    container: params.container,
    tools: params.tools,
    providers: params.providers,
    events: params.events,
    pipelines: params.pipelines,
    context: params.context,
    refreshSystemPrompt: true,
    maxIterations: params.config.tools.maxIterations,
    iterationTimeoutMs: params.config.tools.iterationTimeoutMs,
    executionStrategy: params.config.tools.defaultExecutionStrategy,
    perIterationOutputCapBytes: params.config.tools.perIterationOutputCapBytes,
    loopDetection: params.config.tools.loopDetection,
    // Previously unwired: the Agent fell back to `autoExtendLimit: false`, so
    // `tools.autoExtendLimit` did nothing on the CLI/TUI host while the WebUI
    // host honoured it — the same config produced two different budget
    // behaviours depending on the surface.
    ...(params.config.tools.autoExtendLimit !== undefined
      ? { autoExtendLimit: params.config.tools.autoExtendLimit }
      : {}),
    ...(params.config.tools.maxAutoExtensions !== undefined
      ? { maxAutoExtensions: params.config.tools.maxAutoExtensions }
      : {}),
    confirmAwaiter: params.confirmAwaiter,
    toolExecutor,
    tracer: params.tracer,
  });
}
