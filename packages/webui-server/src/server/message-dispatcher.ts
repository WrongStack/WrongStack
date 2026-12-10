/**
 * WebSocket message dispatcher for the standalone WebUI server.
 *
 * Phase 1b of the god-module split (issue: God-modules >1500 lines).
 * `startWebUI` in `./index.ts` previously inlined the entire `handleMessage`
 * function (~445 lines): the 13-route delegation prefix, the per-feature
 * handler short-circuits (worktree / collab / terminal), and the big
 * `switch (msg.type)` covering user_message, tool.confirm_result, abort,
 * tools.list, memory.*, skills.*, prompts.*, design.*, diag.get, worklist,
 * files.*, completion, stats.get, side_effects.list, process.*, webui.shutdown,
 * goal.get, autonomy.switch, and the mcp/prefs tripwire arms.
 *
 * All of that moves here. The factory returns the
 * `(ws, client, msg) => Promise<void>` dispatcher that the connection handler
 * calls after parsing + rate-limiting. Behaviour is preserved verbatim —
 * message shapes, ordering, validation, tripwire throws, and the runLock
 * guard around `agent.run` are all unchanged.
 */

import path from 'node:path';
import type { EventBus } from '@wrongstack/contracts/kernel';
import type { ProviderConfig } from '@wrongstack/contracts/types';
import type { PluginUiRegistry } from '@wrongstack/core/plugin';
import { backupConfigFile, resolveWstackPaths } from '@wrongstack/core/utils';
import { makeProviderFromConfig } from '@wrongstack/providers';
import type { WebSocket } from 'ws';
import { AgentRosterWSHandler } from './agent-roster-handlers.js';
import { patchConfig } from './boot.js';
import type { ClientTransportRouteHandlers } from './client-transport-routes.js';
import { handleCodebaseIndexServerControl } from './codebase-index-server-control.js';
import { createToolLspCompletionSource, handleCompletionRequest } from './completion-handlers.js';
import type { CompletionRouteHandlers } from './completion-routes.js';
import { createAutoHealer } from './connections/auto-healer.js';
import {
  handleConnectionsHealthRoute,
  handleConnectionsServiceAction,
} from './connections-health-route.js';
import { createConversationOperations } from './conversation-operations.js';
import { handleGoalGet, handleGoalStateMutation } from './goal-handlers.js';
import { createGoalRefinerAdapter } from './goal-refiner-adapter.js';
import type { GoalSnapshotRouteHandlers } from './goal-snapshot-routes.js';
import type { HostRouteHandlers } from './host-routes.js';
import type { KanbanHostRouteHandlers } from './kanban-host-routes.js';
import {
  createKanbanTaskDispatcher,
  createManagementDispatcher,
  registeredKanbanTools,
} from './kanban-management-dispatch.js';
import { handleKanbanRoute } from './kanban-routes.js';
import { createKanbanRunStart } from './kanban-run-start.js';
import { createKanbanSupervisor } from './kanban-supervisor.js';
import type { PendingConfirm } from './pending-confirms.js';
import { createPluginUiWsBridge } from './plugin-ui-ws-bridge.js';
import { broadcastBranchReplay, portableCommandRoute } from './portable-command-route.js';
import { authorizeWebUIAction } from './privileged-actions.js';
import {
  handleAgentWatchList,
  handleAgentWatchStop,
  handleProcessKill,
  handleProcessKillAll,
  handleProcessList,
  handleProcessOutput,
} from './process-handlers.js';
import type { ProcessRouteHandlers } from './process-routes.js';
import { routeProviderCfgThroughProxy } from './proxy-runtime.js';
import { createRouteFamilyDispatcher } from './route-family-dispatcher.js';
import type { AllRoutes, WebuiCallbacks, WebuiDeps, WebuiMutableState } from './routes.js';
import { collectDisplayedSessionIds } from './session-handlers.js';
import type { ConnectedClient, WSClientMessage } from './types.js';
import { createWorklistRouteHandlers } from './worklist-routes.js';
import { createSessionAwareWorklistContext } from './worklist-session-context.js';
import { broadcast, broadcastAll, errMessage, send, sendResult } from './ws-utils.js';

/**
 * Shared run-lock control. `user_message` acquires/releases it around
 * `agent.run`. Both the dispatcher and the mutable-state wiring read through this object
 * so a second user_message while running is rejected and a project swap can
 * tear down the in-flight run.
 */
/**
 * Run locks, one per conversation.
 *
 * There is no "the run" and no current session: this server can be driving
 * four tabs at once, and every one of them owns its own controller. Both
 * accessors REQUIRE the session id for that reason — the optional forms
 * (and the "most recent run" pointer that answered them) were the shape
 * that let a zero-argument caller abort, or fail to register, somebody
 * else's run.
 */
interface RunLockControl {
  /** Controller for this conversation's run, if one is in flight. */
  get(sessionId: string): AbortController | null;
  /** Register (or release, with `null`) this conversation's controller. */
  set(ctrl: AbortController | null, sessionId: string): void;
  has(sessionId: string): boolean;
  hasAny(): boolean;
  delete(sessionId: string): void;
  /** Snapshot of every session id that currently holds a run lock. */
  sessionIds(): string[];
  /**
   * Abort the session run and its fleet. Present on the standalone host lock.
   * `subagentIds` are workers the screen still shows.
   */
  abortRunLock?(sessionId?: string, subagentIds?: readonly string[]): void;
}
interface MessageDispatcherOptions {
  state: WebuiMutableState;
  deps: WebuiDeps;
  routes: AllRoutes;
  /** Prompt-library context ({ promptLoader, promptUsage }). */
  promptsCtx: { promptLoader: unknown; promptUsage: unknown };
  /** Codebase-indexing side-effect hook (files.write notifies the indexer). */
  codebaseIndexing: { onFileWritten: (filePath: string) => void };
  /** Shared run-lock guarding concurrent agent.run() calls. */
  runLock: RunLockControl;
  /** Pending permission confirmations — tool.confirm_result resolves one. */
  pendingConfirms: Map<string, PendingConfirm>;
  updateGlobalConfig?: WebuiCallbacks['updateGlobalConfig'] | undefined;
  /**
   * Caller-supplied register hook. The dispatcher calls this **once** during
   * construction to hand its disposer to the caller. The caller is
   * responsible for invoking the registered disposer during its own shutdown
   * — the dispatcher itself never invokes the disposer.
   */
  onDispose?: ((disposer: () => void) => void) | undefined;
  events?: EventBus | undefined;
  pluginUiRegistry?: PluginUiRegistry | undefined;
  pluginSlashRegistry?: import('@wrongstack/core/registry').SlashCommandRegistry | undefined;
  reloadPlugins?:
    | ((
        targetName?: string,
        opts?: { force?: boolean | undefined },
      ) => Promise<{ reloaded: string[]; unloaded: string[]; failed: string[] }>)
    | undefined;
  sessionStartPayload?:
    | ((opts?: {
        reset?: boolean;
        sessionId?: string;
      }) => Promise<Record<string, unknown>> | Record<string, unknown>)
    | undefined;
}

/**
 * Build the inbound message dispatcher. Mirrors the `handleMessage` closure
 * that lived inline in `startWebUI`. Reads live config/session/projectRoot
 * through `state` and services through `deps` — same reference semantics,
 * no behaviour change.
 */
export function createMessageDispatcher(
  opts: MessageDispatcherOptions,
): (ws: WebSocket, _client: ConnectedClient, msg: WSClientMessage) => Promise<void> {
  const { state, deps, routes, promptsCtx, codebaseIndexing, runLock, pendingConfirms } = opts;

  const worklistSessionContext = createSessionAwareWorklistContext({
    rootContext: deps.context,
    peekAgent: deps.peekAgent,
    getAgent: deps.getAgent,
    sessionsDir: deps.wpaths.projectSessions,
    send: (w, m) => send(w, m),
    broadcast: (m) => broadcast(state.getClients(), m),
  });

  function makeSkillsContext() {
    const projectRoot = state.getProjectRoot();
    return {
      skillLoader: deps.skillLoader,
      skillInstaller: deps.skillInstaller,
      projectRoot,
      projectSkillsDir: path.join(projectRoot, '.wrongstack', 'skills'),
      globalSkillsDir: deps.wpaths.globalSkills,
    };
  }

  function messageSessionId(msg: WSClientMessage): string | undefined {
    const payload = msg.payload;
    return payload &&
      typeof payload === 'object' &&
      typeof (payload as { sessionId?: unknown }).sessionId === 'string'
      ? (payload as { sessionId: string }).sessionId
      : undefined;
  }

  /**
   * Session gate mirroring conversation-operations.ts: a request that
   * explicitly targets a DIFFERENT session than the one this runtime is
   * currently on is rejected with an error frame. Both consumers of the
   * `false` return (worklist `allowMessage` and introspection
   * `sessionAllowed`) stop silently, so the frame must be sent HERE.
   * Allowed requests rebind the client so session-filtered broadcasts and
   * the onClose abort cleanup (keyed by client.sessionId) follow the
   * client's session; rejected ones must NOT rebind — the runtime never
   * switched, and a stale binding would misroute the abort.
   */
  function ensureCurrentSession(ws: WebSocket, msg: WSClientMessage, phase: string): boolean {
    const requested = messageSessionId(msg);
    const current = state.getSession().id;
    if (!requested || !current || requested === current) {
      const client = state.getClients().get(ws);
      if (client && requested) {
        client.sessionId = requested;
      }
      return true;
    }
    if (deps.hasSession?.(requested)) {
      const client = state.getClients().get(ws);
      if (client && requested) {
        client.sessionId = requested;
      }
      return true;
    }
    send(ws, {
      type: 'error',
      payload: {
        sessionId: current,
        phase,
        message: `Request targeted session ${requested}, but this WebUI runtime is currently on ${current}.`,
        requestedSessionId: requested,
      },
    });
    return false;
  }

  const worklistRoutes = createWorklistRouteHandlers({
    getContext: (message) => worklistSessionContext(message),
    allowMessage: (ws, msg) => ensureCurrentSession(ws, msg, msg.type),
  });
  const processRoutes: ProcessRouteHandlers = {
    list: (ws, msg) => handleProcessList(ws, msg),
    output: (ws, msg) => handleProcessOutput(ws, msg.payload),
    kill: (ws, msg) => handleProcessKill(ws, msg.payload, deps.trustBoundary, deps.logger),
    killAll: (ws, msg) =>
      handleProcessKillAll(ws, deps.trustBoundary, deps.logger, undefined, msg.payload),
    agentWatchList: (ws) => handleAgentWatchList(ws),
    agentWatchStop: (ws, msg) =>
      handleAgentWatchStop(ws, msg.payload, deps.trustBoundary, deps.logger),
  };
  const hostRoutes: HostRouteHandlers = {
    shutdown: async (ws) => {
      const authorization = await authorizeWebUIAction(
        deps.trustBoundary,
        {
          // 'elevated' (not 'critical') so the default compatibility trust
          // boundary allows WS-authenticated clients to shut down their own
          // agent process. 'critical' is unconditionally denied for
          // remote-client actors, which would silently break the Exit button.
          capability: 'host.shutdown',
          subject: { kind: 'process', id: String(process.pid) },
          risk: 'elevated',
          metadata: { transport: 'websocket' },
        },
        deps.logger,
      );
      if (authorization.allowed) {
        console.log('[WebUI] Shutdown requested from client');
        process.kill(process.pid, 'SIGINT');
      } else {
        sendResult(ws, false, `Shutdown denied: ${authorization.reason}`);
      }
    },
  };
  const clientTransportRoutes: ClientTransportRouteHandlers = {
    collaboration: (ws, msg) => {
      deps.collabHandler.handleMessage(ws, msg as { type: string; payload?: unknown | undefined });
    },
    terminal: (ws, msg) => {
      // Detached from the connection-lifecycle try/catch, so a rejection here
      // (e.g. authorizeWebUIAction denies) would otherwise be an unhandled
      // rejection and the client would never see terminal.exit — log it.
      void deps.terminalHandler.handleMessage(ws, msg).catch((err) => {
        console.warn(
          JSON.stringify({
            level: 'warn',
            event: 'webui.terminal_handler_failed',
            message: errMessage(err),
          }),
        );
      });
    },
  };
  const conversationRoutes = createConversationOperations({
    // Session-filtered: queue updates reach exactly the pages showing a session.
    broadcast: (message) => broadcast(state.getClients(), message),
    promptQueueSessionsDir: deps.wpaths?.projectSessions,
    getAgent: (sessionId?: string) => deps.getAgent?.(sessionId) ?? deps.agent,
    getSessionId: () => state.getSession().id,
    withSessionTransition: state.withSessionTransition,
    hasSession: (id: string) => (deps.hasSession ? deps.hasSession(id) : false),
    runControl: {
      // The host's per-session lock map is the ONLY registry. A second
      // dispatcher-local map used to shadow it, so the host's
      // `isRunActive(sessionId)` never saw a running session.
      begin: (_ws, sessionId) => {
        const key = sessionId || state.getSession().id || '__default__';
        if (runLock.has(key)) return undefined;
        const controller = new AbortController();
        runLock.set(controller, key);
        return controller;
      },
      end: (_ws, sessionId, controller) => {
        const key = sessionId || state.getSession().id || '__default__';
        // Release only when this controller still owns the slot: a retry
        // for the same session may already have installed a newer one.
        if (runLock.get(key) === controller) runLock.set(null, key);
      },
      abort: (_ws, sessionId, subagentIds) => {
        if (runLock.abortRunLock) {
          runLock.abortRunLock(sessionId || undefined, subagentIds);
          return;
        }
        if (sessionId) {
          // Session-scoped abort NEVER reaches another tab's run.
          runLock.get(sessionId)?.abort();
          runLock.set(null, sessionId);
          return;
        }
        for (const key of runLock.sessionIds()) {
          runLock.get(key)?.abort();
          runLock.set(null, key);
        }
      },
    },
    pendingConfirms,
    submitUserInput: (sessionId, response) => {
      deps.events.emit('user.input_submitted', { sessionId, response });
    },
    send,
    notifyAbort: (_ws, message) => broadcast(state.getClients(), message),
    getMaxIterations: (sessionId?: string) => {
      const meta =
        (sessionId ? deps.getAgent?.(sessionId)?.ctx.meta : undefined) ?? deps.context.meta;
      return typeof meta['maxIterations'] === 'number' ? meta['maxIterations'] : undefined;
    },
    // Background-delegation auto-wake: a user submit resets the wake chain; a finished,
    // un-aborted run may wake its leader for results that arrived meanwhile.
    ...(deps.autoWake
      ? {
          onUserMessage: (sessionId: string) => deps.autoWake?.onUserMessage(sessionId),
          onRunEnded: (sessionId: string, info: { aborted: boolean }) =>
            deps.autoWake?.onRunEnded(sessionId, info),
        }
      : {}),
  });
  deps.autoWake?.bindRuntimeTurnStarter(conversationRoutes.startRuntimeTurn);
  // Eternal autonomy runs each directive through the same conversation path.
  deps.eternal?.bindTurnRunner(conversationRoutes.runRuntimeTurn);
  const completionRoutes: CompletionRouteHandlers = {
    request: (ws, msg) =>
      handleCompletionRequest(ws, msg, {
        projectRoot: state.getProjectRoot(),
        provider: deps.context.provider,
        model: deps.context.model,
        indexDir:
          typeof deps.context.meta['codebaseIndexDir'] === 'string'
            ? deps.context.meta['codebaseIndexDir']
            : undefined,
        lspCompletion: createToolLspCompletionSource(
          deps.toolRegistry.get('lsp_completion'),
          deps.context,
        ),
      }),
  };
  const goalSnapshotRoutes: GoalSnapshotRouteHandlers = {
    getSnapshot: () =>
      handleGoalGet(state.getProjectRoot(), (message) => broadcast(state.getClients(), message)),
    mutate: (_ws, msg) => {
      const payload = msg.payload as Record<string, unknown> | undefined;
      const sessionId = typeof payload?.sessionId === 'string' ? payload.sessionId : undefined;
      const targetContext = sessionId
        ? sessionId === deps.context.session?.id || !deps.getAgent
          ? deps.context
          : deps.getAgent?.(sessionId)?.ctx
        : deps.context;
      if (!targetContext) {
        broadcast(state.getClients(), {
          type: 'goal-state.error',
          payload: { message: 'Goal refiner session is unavailable.' },
        });
        return;
      }
      const provider = targetContext.provider;
      const model = targetContext.model;
      const config = state.getConfig();
      const activeProviderId = provider?.id ?? config.provider;
      const createProvider = (providerId: string) => {
        if (providerId === activeProviderId && provider) return provider;
        const providerConfig = config.providers?.[providerId];
        if (!providerConfig) return undefined;
        const factoryType = providerConfig.type ?? providerId;
        const routed = routeProviderCfgThroughProxy(providerConfig, config.baseUrl, providerId);
        try {
          return deps.providerRegistry.has(factoryType)
            ? deps.providerRegistry.create(
                { ...routed, type: providerId } as ProviderConfig,
                factoryType,
              )
            : makeProviderFromConfig(providerId, { ...routed, type: factoryType });
        } catch {
          return undefined;
        }
      };
      return handleGoalStateMutation(
        state.getProjectRoot(),
        msg.type as
          | 'goal-state.set'
          | 'goal-state.refine'
          | 'goal-state.pause'
          | 'goal-state.resume'
          | 'goal-state.clear',
        payload,
        (message) => broadcast(state.getClients(), message),
        createGoalRefinerAdapter({
          config,
          primaryProvider: provider,
          primaryModel: model,
          activeProviderId,
          createProvider,
          onUsage: (usage, source) => {
            // Journal to the TARGET session's writer — the goal refine may
            // target a non-default session (ensureCurrentSession accepts
            // foreign ids), so the default writer would misattribute spend.
            void targetContext.session
              .append({
                type: 'enhance_usage',
                ts: new Date().toISOString(),
                usage,
                provider: source.providerId,
                model: source.model,
              })
              .catch(() => {
                // Session journaling is best-effort by contract.
              });
          },
          onOutcome: (outcome) => {
            deps.agent.events.emit('enhance.outcome', {
              providerId: outcome.providerId,
              model: outcome.model,
              result: outcome.result,
              passes: 1,
              parseRejections: 0,
              durationMs: outcome.durationMs,
              reason: outcome.reason,
              failureKind: outcome.failureKind,
            });
          },
        }),
      );
    },
  };
  const kanbanSupervisor = createKanbanSupervisor({
    projectRoot: () => state.getProjectRoot(),
    broadcast: (message: { type: string; payload: unknown }) =>
      broadcast(state.getClients(), message),
    log: (message) => deps.logger.warn?.(`[KanbanSupervisor] ${message}`),
    dispatchTask: createManagementDispatcher(deps, state),
  });
  // Opt-in server-side watchdog (env WRONGSTACK_AUTO_HEAL_SERVICES=1): reuses
  // the exact restart path behind the RotateCcw button for services stuck in
  // `error`. Disabled by default; `start()` is a no-op unless enabled.
  const autoHealer = createAutoHealer({
    projectRoot: () => state.getProjectRoot(),
    indexDir: () =>
      typeof deps.context.meta['codebaseIndexDir'] === 'string'
        ? deps.context.meta['codebaseIndexDir']
        : undefined,
    trustBoundary: deps.trustBoundary,
    logger: deps.logger,
    onStatus: (event) =>
      broadcast(state.getClients(), {
        type: 'connections.auto_heal_status',
        payload: event,
      }),
  });
  autoHealer.start();
  const pluginUiBridge = createPluginUiWsBridge({
    registry: opts.pluginUiRegistry,
    broadcast: (m) => broadcastAll(state.getClients(), m),
    logger: deps.logger,
  });
  if (opts.onDispose) {
    const dispose = async () => {
      pluginUiBridge.dispose();
      kanbanSupervisor.dispose();
      await autoHealer.dispose();
    };
    opts.onDispose(dispose);
  }
  const kanbanContext = () => ({
    dispatchTask: createKanbanTaskDispatcher(deps, state),
    projectRoot: state.getProjectRoot(),
    context: deps.context,
    broadcast: (message: object) => broadcast(state.getClients(), message),
    // Every board a tab is displaying is live, not just the runtime's.
    getDisplayedSessionIds: () =>
      collectDisplayedSessionIds({ getSession: state.getSession, clients: state.getClients() }),
    supervisor: kanbanSupervisor,
  });
  const kanbanHostRoutes: KanbanHostRouteHandlers = {
    meta: async (ws) => {
      const skills = deps.skillLoader
        ? (await deps.skillLoader.list()).map((skill) => ({
            name: skill.name,
            description: skill.description,
            source: skill.source,
          }))
        : [];
      send(ws, {
        type: 'kanban.meta',
        payload: {
          success: true,
          data: {
            tools: registeredKanbanTools(deps).map((tool) => ({
              name: tool.name,
              description: tool.description ?? '',
            })),
            skills,
            fallbackProfiles: state.getConfig().fallbackProfiles ?? {},
            sessionProvider: deps.context.provider,
            sessionModel: deps.context.model,
          },
        },
      });
    },
    supervisorStatus: async (ws, msg) => {
      await handleKanbanRoute(ws, msg, kanbanContext());
    },
    supervisorAudit: async (ws, msg) => {
      await handleKanbanRoute(ws, msg, kanbanContext());
    },
    runStart: createKanbanRunStart({
      agent: deps.agent,
      events: deps.events,
      getProjectRoot: () => state.getProjectRoot(),
      goalHandler: deps.goalHandler,
      kanbanRunMirror: deps.kanbanRunMirror ?? undefined,
      subagentFactory: deps.subagentFactory,
      brain: deps.brain,
      send,
      broadcast: (message) => broadcast(state.getClients(), message),
    }),
  };

  const dispatch = createRouteFamilyDispatcher({
    routes: {
      shellGit: routes.shellGitRoutes,
      mailbox: routes.mailboxRoutes,
      mcp: routes.mcpRoutes,
      provider: routes.providerRoutes,
      session: routes.sessionRoutes,
      project: routes.projectRoutes,
      mode: routes.modeRoutes,
      prefs: routes.prefsRoutes,
      brain: routes.brainRoutes,
      chimera: routes.chimeraRoutes,
      codeAssist: routes.codeAssistRoutes,
      worklist: worklistRoutes,
      process: processRoutes,
      host: hostRoutes,
      clientTransport: clientTransportRoutes,
      conversation: conversationRoutes,
      completion: completionRoutes,
      autonomy: routes.autonomyRoutes,
      goalSnapshot: goalSnapshotRoutes,
      goal: routes.goalRoutes,
      specs: routes.specsRoutes,
      sddBoard: routes.sddBoardRoutes,
      sddWizard: routes.sddWizardRoutes,
      worktree: deps.worktreeHandler,
      kanbanHost: kanbanHostRoutes,
      agentRoster: {
        rosterHandler: new AgentRosterWSHandler({
          projectRoot: state.getProjectRoot,
          getAutoOptimizeSettings: () => state.getConfig().fleet?.learning?.autoOptimize,
          getLlm: () => {
            const ctx = deps.agent.ctx;
            return ctx.provider && ctx.model
              ? { provider: ctx.provider, model: ctx.model }
              : undefined;
          },
          broadcast: (m) => broadcast(state.getClients(), m),
        }),
      },
    },
    memory: {
      getProjectRoot: state.getProjectRoot,
      getMemoryStore: () => deps.memoryStore,
      getConfig: state.getConfig,
      send,
      sendResult,
    },
    content: {
      getProjectRoot: state.getProjectRoot,
      getSkillsContext: makeSkillsContext,
      getPromptsContext: () => promptsCtx as never,
      getDesignContext: (sessionId) => ({
        projectRoot: state.getProjectRoot(),
        // The active kit is pinned on the picking tab's own context, the same
        // way the system-prompt variant is.
        agentMeta: (sessionId ? deps.getAgent?.(sessionId)?.ctx : undefined) ?? deps.context,
      }),
      onFileWritten: codebaseIndexing.onFileWritten,
    },
    chronicle: { getProjectRoot: state.getProjectRoot, send },
    introspection: {
      agent: deps.agent,
      // Answer `diag.get` / `stats.get` / `side_effects.list` from the agent
      // that owns the ASKING session, not the one the runtime last switched to.
      getAgent: (sessionId?: string) => deps.getAgent?.(sessionId),
      peekAgent: (sessionId) =>
        deps.hasSession?.(sessionId) ? deps.getAgent?.(sessionId) : undefined,
      modelsRegistry: deps.modelsRegistry,
      configStore: deps.configStore,
      updateGlobalConfig: opts.updateGlobalConfig,
      getConfig: state.getConfig,
      getProjectRoot: state.getProjectRoot,
      getSessionId: () => state.getSession().id,
      getSessionStartedAt: state.getSessionStartedAt,
      getModeId: state.getModeId,
      send,
      allowSessionMessage: (socket, message) => ensureCurrentSession(socket, message, message.type),
    },
    loom: {
      getProjectRoot: state.getProjectRoot,
      broadcast: (message) => broadcastAll(state.getClients(), message),
      trustBoundary: deps.trustBoundary,
      logger: deps.logger,
      // The socket is already authenticated; the chat token only correlates replies.
      hasConversation: (sessionId) =>
        state.getSession().id === sessionId ||
        deps.peekAgent?.(sessionId)?.ctx.session?.id === sessionId,
      // A pushed chat state reaches only the connections displaying that
      // conversation (the payload's sessionId scopes the broadcast).
      sendToConversation: (sessionId, message) => broadcast(state.getClients(), message, sessionId),
      // The runtime's current session is this connection's conversation gate.
      currentSessionId: () => state.getSession().id,
    },
    commands: portableCommandRoute({
      getSessionStore: state.getSessionStore,
      getProjectRoot: state.getProjectRoot,
      getContext: (sessionId) => deps.getAgent?.(sessionId)?.ctx ?? deps.context,
      getConfigStore: () => deps.configStore,
      getMemoryStore: () => deps.memoryStore,
      getPaths: () => resolveWstackPaths({ projectRoot: state.getProjectRoot() }),
      skillLoader: deps.skillLoader,
      vault: deps.vault,
      patchProfileConfig: opts.updateGlobalConfig
        ? (mutate) => opts.updateGlobalConfig!(mutate, 'gitid')
        : undefined,
      fleet: () => deps.fleetCommands,
      ensureReviewDirector: deps.ensureReviewDirector,
      getPermissionPolicy: () => deps.permissionPolicy,
      getToolRegistry: () => deps.toolRegistry,
      // `/plugin` writes the profile config with the engine's own backups and
      // applies the change live, as the management tools do.
      backupConfig: (configPath) =>
        backupConfigFile(configPath, { globalRoot: deps.wpaths.globalRoot }),
      applyConfigPatch: (patch) => {
        const next = patchConfig(state.getConfig(), patch);
        state.setConfig(next);
        deps.configStore.replace(next);
      },
      getProfileConfigPath: () => deps.profileConfigPath,
      getMcpRegistry: () => deps.mcpRegistry,
      tuneup: deps.tuneupHooks,
      events: opts.events,
      extensionRegistry: () => deps.agent.extensions,
      pluginUiRegistry: opts.pluginUiRegistry,
      pluginSlashRegistry: opts.pluginSlashRegistry,
      reloadPlugins: opts.reloadPlugins,
      broadcast: (m) => broadcast(state.getClients(), m),
      onTreeMessagesReplaced: (messages) =>
        broadcastBranchReplay({
          sessionId: state.getSession().id,
          messages,
          sessionStartPayload: opts.sessionStartPayload,
          broadcast: (m) => broadcast(state.getClients(), m),
          logger: deps.logger,
        }),
      send,
    }),
    getKanbanContext: kanbanContext,
    onUnknown: (ws, msg) => {
      send(ws, {
        type: 'error',
        payload: { phase: 'handleMessage', message: `Unknown message type: ${msg.type}` },
      });
    },
  });

  const connCtx = {
    trustBoundary: deps.trustBoundary,
    logger: deps.logger,
    getProjectRoot: state.getProjectRoot,
    getIndexDir: () =>
      typeof deps.context.meta['codebaseIndexDir'] === 'string'
        ? deps.context.meta['codebaseIndexDir']
        : undefined,
    send,
    backend: 'standalone' as const,
  };

  return async (ws, _client, msg) => {
    if (pluginUiBridge.handleClientMessage(msg)) return;
    if (await handleConnectionsHealthRoute(connCtx, ws, msg)) return;
    if (await handleConnectionsServiceAction(ws, msg, connCtx)) return;
    if (await handleCodebaseIndexServerControl(ws, msg, connCtx)) return;
    await dispatch(ws, msg);
  };
}
