import { createChimeraReportSessionResolver } from '@wrongstack/builtin-plugins';
import { readChronicleFileLineage } from '@wrongstack/chronicle';
import { Container, type EventBus, TOKENS } from '@wrongstack/contracts/kernel';
import {
  type Config,
  installLimitsSource,
  type Logger,
  type ModelsRegistry,
} from '@wrongstack/contracts/types';
import { defaultAgentCoordination, ProviderModelStatusTracker } from '@wrongstack/coordination';
import {
  AGENT_COORDINATION,
  ARCHITECTURE_DECISION_CONTEXT,
  CHIMERA_REPORT_SESSION_RESOLVER,
  CHRONICLE_FILE_LINEAGE,
  DefaultSystemPromptBuilder,
  type DefaultSystemPromptBuilderOptions,
  FallbackProfileManager,
  HQ_MAILBOX_PUBLISHER_FACTORY,
} from '@wrongstack/core/agent';
// PR-C1 (66c4eb68): execution/ and infrastructure/ symbols come from the
// published subpaths now that types/index.ts no longer re-exports them.
import {
  buildRecoveryStrategies,
  createStrategyCompactor,
  DefaultErrorHandler,
  DefaultPromptLoader,
  DefaultRetryPolicy,
  DefaultSkillLoader,
} from '@wrongstack/core/execution';
import { DefaultTokenCounter } from '@wrongstack/core/infrastructure';
import { DefaultModeStore } from '@wrongstack/core/models';
import { DefaultSecretScrubber } from '@wrongstack/core/security';
import { withLaunchSkillDirs } from '@wrongstack/core/skills';
import {
  DefaultConfigStore,
  DefaultSessionStore,
  getSessionRegistry,
  resolveSessionLoggingConfig,
  storageArchitectureDecisionContext,
} from '@wrongstack/core/storage';
import { createTypeSafeCriterionJudge, resolveTypeSafeJudge } from '@wrongstack/core/typesafe';
import { toErrorMessage, type WstackPaths } from '@wrongstack/core/utils';
import { createHqPublisherFromEnv } from '@wrongstack/hq';
import { setKanbanCriterionJudge } from '@wrongstack/kanban';
import {
  createProjectSageMemoryPort,
  createSageMemoryPortForService,
  isSqliteAvailable,
  resolveSageServiceMode,
} from '@wrongstack/sage';
import {
  createProjectPermissionPolicy,
  type ProjectPermissionOptions,
} from './project-permission-policy.js';

export interface CreateContainerOptions {
  config: Config;
  wpaths: WstackPaths;
  logger: Logger;
  modelsRegistry: ModelsRegistry;
  /**
   * Optional event bus — passed to SageStore so plugins and
   * subsystems can react to memory mutations in real time.
   */
  events?: EventBus | undefined;
  permission?: ProjectPermissionOptions;
  compactor?: { preserveK?: number | undefined; eliseThreshold?: number | undefined };
  systemPrompt?: Partial<DefaultSystemPromptBuilderOptions> | undefined;
  /** Bundled skills directory path (resolved at boot time). */
  bundledSkillsDir?: string | undefined;
  /** Bundled prompt dataset directory path (`<core>/data/prompts`, resolved at boot). */
  bundledPromptsDir?: string | undefined;
}

/**
 * Create a Container pre-bound with all default service implementations.
 * Both CLI and WebUI use this factory so container wiring stays in one place.
 */
export function createDefaultContainer(opts: CreateContainerOptions): Container {
  const { config, wpaths, logger, modelsRegistry } = opts;
  const container = new Container();

  const configStore = new DefaultConfigStore(config);
  const fallbackProfileManager = new FallbackProfileManager(config);
  configStore.watch((next) => fallbackProfileManager.reload(next as Config));
  container.bind(TOKENS.ConfigStore, () => configStore);
  // `limits` is read live from the store: a /settings or WebUI change applies
  // on the next use, with no restart. `limits` is user-scoped (denied to
  // in-project config), so every container in the process reads the same one.
  installLimitsSource(() => configStore.get().limits);
  container.bind(TOKENS.FallbackProfileManager, () => fallbackProfileManager);
  // Shared (provider, model) health tracker. The leader's runtime wiring
  // (brain-and-orchestration.ts) constructs its own tracker and threads it
  // into MultiAgentHostOptions; the runtime container ships a default so
  // makeLightSubagentFactory's fallback extension has something to write
  // into when webui-server boots standalone. The CLI factory passes a
  // separate leader-owned instance; the tracker singleton pattern is
  // contractually the same. Without this binding, light-factory subagents
  // (e.g. SDD parallel runs) silently no-op the 429 → waiting-room trigger
  // on the first rate-limit burst — see SAGE memory
  // 01KYSCC8A49TS9ENCVCS2J3WJ8 for the parallel gap to the CLI factory.
  container.bind(TOKENS.ProviderModelStatusTracker, () => new ProviderModelStatusTracker());
  container.bind(TOKENS.Logger, () => logger);
  // Mailbox inbox, session notes, fleet pulse and leader deliveries for every
  // Agent built on this container. The agent loop only resolves the port.
  container.bind(AGENT_COORDINATION, () => defaultAgentCoordination);
  // HQ mirror of the project mailbox; returns undefined while HQ is off.
  container.bind(HQ_MAILBOX_PUBLISHER_FACTORY, () => createHqPublisherFromEnv);
  // Review provenance reads the Chronicle file-lineage projection.
  container.bind(CHRONICLE_FILE_LINEAGE, () => readChronicleFileLineage);
  // Mailbox session affinity resolves report-scoped chimera mail to a session.
  container.bind(CHIMERA_REPORT_SESSION_RESOLVER, () => createChimeraReportSessionResolver);
  // Accepted architecture decisions and their check results for each request.
  container.bind(ARCHITECTURE_DECISION_CONTEXT, () => storageArchitectureDecisionContext);
  container.bind(TOKENS.SecretScrubber, () => new DefaultSecretScrubber());
  container.bind(TOKENS.RetryPolicy, () => new DefaultRetryPolicy());
  // Wire the compactor into the recovery chain so a 413 / context-overflow
  // response can shed tokens and retry. Without an explicit compactor the
  // default `context_overflow_reduce` strategy is a no-op. The Compactor
  // binding is resolved lazily (it is registered further below).
  container.bind(
    TOKENS.ErrorHandler,
    () =>
      new DefaultErrorHandler(
        buildRecoveryStrategies({
          compactor: container.resolve(TOKENS.Compactor),
          modelsRegistry,
          getConfig: () => configStore.get(),
        }),
      ),
  );
  container.bind(TOKENS.ModelsRegistry, () => modelsRegistry);
  container.bind(
    TOKENS.TokenCounter,
    () =>
      new DefaultTokenCounter({
        registry: modelsRegistry,
        providerId: config.provider,
        events: opts.events,
      }),
  );

  const modeStore = new DefaultModeStore({ directory: wpaths.configDir });
  container.bind(TOKENS.ModeStore, () => modeStore);
  container.bind(TOKENS.SessionStore, () => {
    const sessionLogging = resolveSessionLoggingConfig(config);
    const store = new DefaultSessionStore({
      dir: wpaths.projectSessions,
      projectRoot: wpaths.projectRoot,
      logger,
      // The writers it creates publish `checkpoint.written` and
      // `session.rewound` here. Without it no surface ever heard of a
      // checkpoint: the TUI's /rewind timeline stayed empty all session.
      events: opts.events,
      // Scrub secrets out of persisted user/model turns (F-06). Tool output
      // is already scrubbed by the executor.
      secretScrubber: container.resolve(TOKENS.SecretScrubber),
      storage: sessionLogging.storage,
      // Cross-process guard consulted by delete(): refuses to remove a
      // session that a LIVE terminal/TUI/WebUI in this project is using.
      isSessionInUse: async (sessionId) => {
        try {
          const registry = getSessionRegistry(wpaths.globalRoot);
          const live = await registry.listByProject(wpaths.projectSlug);
          const hit = live.find((e) => e.sessionId === sessionId);
          if (hit) {
            return `active in ${hit.projectName} (PID ${hit.pid})`;
          }
        } catch {
          // Registry failures must not make the session store unavailable.
        }
        return null;
      },
    });
    if (sessionLogging.storage.autoArchive) {
      void store
        .archiveIdle({
          hotKeepSessions: sessionLogging.storage.hotKeepSessions,
          includeSubagents: sessionLogging.storage.includeSubagents,
          backfill: true,
        })
        ?.catch((error: unknown) => {
          logger.warn('Session archive-idle failed', {
            event: 'session_store.archive_idle_failed',
            message: toErrorMessage(error),
          });
        });
    }
    return store;
  });

  // Single memory backend: SAGE is the only store. `Sage.enabled`
  // no longer swaps the backend — it only gates automatic context injection and
  // session-end hygiene (see wiring/sage.ts). This guarantees "one memory
  // system, no other" across TUI, slash commands, agent tools, and WebUI.
  //
  // The project SAGE server is the sole production owner of SQLite. Legacy
  // JSONL data is imported by that owner on first open; hosts only hold IPC
  // ports and cannot silently open a competing writable backend.
  //
  // `Sage.service.mode` selects the owner: `local` (default) is the project
  // SAGE server above; `wrongmemory` binds ONE WrongMemoryPort (no SQLite is
  // constructed or required, no inline fallback); `auto` picks WrongMemory in
  // `initialize()` only when a daemon is reachable and the project is
  // registered, else `local`.
  const sageService = config.Sage?.service;
  const sageMode = resolveSageServiceMode(sageService);
  const requireSqlite = (): void => {
    if (!isSqliteAvailable()) {
      throw new Error(
        'SAGE requires synchronous SQLite (node:sqlite on Node >= 22.5 or bun:sqlite on Bun). ' +
          'The JSONL compatibility fallback has been removed.',
      );
    }
  };
  if (sageMode === 'local') requireSqlite();
  const memoryStore = createSageMemoryPortForService({
    projectRoot: wpaths.projectRoot,
    directory: config.Sage?.storage?.directory,
    events: opts.events,
    workspaceRoot: wpaths.projectRoot,
    service: sageService,
    createLocal: (localOptions) => {
      requireSqlite();
      return createProjectSageMemoryPort(localOptions);
    },
  });
  container.bind(TOKENS.MemoryStore, () => memoryStore);
  container.bind(TOKENS.MemoryPort, () => memoryStore);

  const skillLoader = new DefaultSkillLoader({
    paths: wpaths,
    bundledDir: opts.bundledSkillsDir,
    readClaudeSkills: config.skills?.readClaudeSkills,
    foreignSources: config.skills?.foreignSources,
    extraDirs: withLaunchSkillDirs(config.skills?.extraDirs),
  });
  container.bind(TOKENS.SkillLoader, () => skillLoader);

  const promptLoader = new DefaultPromptLoader({
    paths: wpaths,
    bundledDir: opts.bundledPromptsDir,
  });
  container.bind(TOKENS.PromptLoader, () => promptLoader);

  if (opts.systemPrompt) {
    container.bind(
      TOKENS.SystemPromptBuilder,
      () =>
        new DefaultSystemPromptBuilder({
          instructionPaths: {
            globalDir: wpaths.globalInstructions,
            projectDir: wpaths.inProjectInstructions,
          },
          skillMode: config.skills?.mode,
          skillEagerMaxChars: config.skills?.eagerMaxChars,
          // SAGE's turn middleware owns memory injection — don't also
          // inject a static prompt section. Callers may override via
          // opts.systemPrompt if they truly want the static section.
          injectMemory: false,
          ...opts.systemPrompt,
        }),
    );
  }

  // Built eagerly so an invalid `.wrongstack/directory-rules.json` fails the
  // boot instead of the first tool call.
  const buildPermissionPolicy = createProjectPermissionPolicy({
    projectRoot: wpaths.projectRoot,
    trustFile: wpaths.projectTrust,
    config,
    permission: opts.permission,
  });
  container.bind(TOKENS.PermissionPolicy, buildPermissionPolicy);

  container.bind(TOKENS.Compactor, () =>
    // Strategy comes from config.context.strategy: 'hybrid' (default, lossless
    // rules, no LLM), 'intelligent' (LLM summarization), or 'selective'
    // (LLM-driven selection). The LLM strategies resolve their provider from
    // ctx at compact()-time, so binding here (before context.provider exists)
    // is safe. preserveK / eliseThreshold are class-level fallbacks; the active
    // ContextWindowPolicy in ctx.meta normally overrides both at runtime.
    // eliseThreshold is a TOKEN COUNT — a previous value of 0.7 elided
    // essentially every tool_result (anything > 1 token).
    createStrategyCompactor({
      strategy: config.context?.strategy,
      preserveK: opts.compactor?.preserveK ?? 10,
      eliseThreshold: opts.compactor?.eliseThreshold ?? 2000,
      smart: true,
      summarizerModel: config.context?.summarizerModel,
      llmSelector: config.context?.llmSelector,
      getSystemOneJudge: () =>
        resolveTypeSafeJudge({
          config: container.safeResolve(TOKENS.ConfigStore)?.get() ?? config,
          feature: 'compaction',
          logger: container.safeResolve(TOKENS.Logger),
        }),
    }),
  );

  // Kanban `agent` checks: judged by System One from the task's diff while a
  // TypeSafe account is configured, `typesafe.judgments.kanbanVerify` is not
  // false and the host answers; otherwise they stay open exactly as before.
  // Process-wide and resolved per check from the live config.
  setKanbanCriterionJudge(() => {
    const store = container.safeResolve(TOKENS.ConfigStore);
    const judge = resolveTypeSafeJudge({
      config: store?.get() ?? config,
      feature: 'kanbanVerify',
      logger: container.safeResolve(TOKENS.Logger),
    });
    return judge ? createTypeSafeCriterionJudge(judge) : undefined;
  });

  return container;
}
