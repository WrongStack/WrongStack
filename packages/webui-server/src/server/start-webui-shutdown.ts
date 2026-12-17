import type * as http from 'node:http';
import * as path from 'node:path';
import type { EventBus } from '@wrongstack/contracts/kernel';
import type { Logger, MemoryPort, Usage } from '@wrongstack/contracts/types';
import type { DefaultTokenCounter } from '@wrongstack/core/infrastructure';
import type { DefaultSessionStore } from '@wrongstack/core/storage';
import { addFatalSalvageHook, toErrorMessage } from '@wrongstack/core/utils';
import type { MCPRegistry } from '@wrongstack/mcp';
import type { WebSocket, WebSocketServer } from 'ws';
import type { createAgentServices } from './backend-services.js';
import { unregisterInstance } from './instance-registry.js';
import { type armEvents, registerShutdown } from './server-runtime.js';
import type { StandaloneSessionIdentityLifecycle } from './standalone-session-identity.js';
import type { ConnectedClient } from './types.js';

/** The leader tab's journal writer — the one this host closes on the way out. */
type LeaderSession = Awaited<ReturnType<DefaultSessionStore['create']>>;
type AgentServices = Awaited<ReturnType<typeof createAgentServices>>;

export function setupWebuiShutdown(options: {
  /** Live view: the store may swap the session (post-/new) after wiring. */
  getSession: () => LeaderSession;
  tokenCounter: DefaultTokenCounter;
  clients: Map<WebSocket, ConnectedClient>;
  httpServer: http.Server;
  companionServer: http.Server | null;
  wssPrimary: WebSocketServer;
  wssSecondary?: WebSocketServer | null | undefined;
  stopEmptySessionCleanup: { dispose: () => Promise<void> };
  getKanbanSupervisorDispose: () => (() => void | Promise<void>) | null;
  /** HQ presence and the dependency watcher: stopped before the fleet host they use. */
  stopHostServices?: (() => void) | undefined;
  /**
   * The boot event bus. F15: shutdown emits `session.ended` here so the
   * dep-watcher's in-flight audits register their teardown wait (the kernel
   * contract: cleanup joins every waitUntil producer). Optional for legacy
   * callers; without it the drain stays inert (the pre-F15 behavior).
   */
  events?: EventBus | undefined;
  todosCheckpoint: { detach: () => Promise<void> };
  stopHeapWatchdog: () => Promise<void>;
  /** Push buffered OTLP spans/metrics and stop the exporter timers. */
  stopTelemetryExport?: (() => Promise<void>) | undefined;
  stopLiveStatusLogger?: (() => void) | undefined;
  /** Erase the fixed status panel and restore the raw console. */
  stopTerminalDashboard?: (() => void) | undefined;
  getCredentialWatcherClose: () => (() => void) | undefined;
  getProxyInstantApplyDispose: () => () => void;
  disposeRealtimeHandlers: () => void;
  governanceHandle?:
    | { close: () => Promise<{ ok: boolean; action?: string; message?: string } | undefined> }
    | undefined;
  logger: Logger;
  brainMonitor: AgentServices['brainMonitor'];
  agentServices: AgentServices;
  mcpRegistry: MCPRegistry;
  sessionIdentity: StandaloneSessionIdentityLifecycle;
  eventArming: ReturnType<typeof armEvents>;
  getEternalSubscription: () => { dispose: () => void } | null;
  clearEternalSubscription: () => void;
  codebaseIndexing: AgentServices['codebaseIndexing'];
  memoryStore: MemoryPort;
  /** Vector memory store (mirrors CLI's teardown). `undefined` when the
   *  standalone WebUI host failed to construct one (read-only FS, etc.). */
  vectorMemoryStore: { close(): void } | undefined;
  /** Detaches the live SAGE→vector event mirror before the store closes. */
  disposeVectorMirror?: (() => void) | undefined;
  /** Unsubscribes the Chronicle producers and closes the project journal. */
  disposeChronicle?: (() => Promise<void>) | undefined;
  /** Writes the tool audit entries still queued (`session.toolAudit`). */
  settleToolAudit?: (() => Promise<void>) | undefined;
  /**
   * Drain every open tab's journal synchronously. Registered as a fatal-exit
   * salvage hook: this host had none at all, so a crash truncated the buffered
   * tail of the leader's journal AND of every other open tab.
   */
  flushSessionJournalsSync?: (() => void) | undefined;
  /**
   * End and close the journals of every tab that is not the leader's. Without
   * it a clean quit left them with no trailing `session_end`, which is exactly
   * what a crash looks like — the next launch offered them all for recovery.
   */
  closeSessionJournals?: (() => Promise<void>) | undefined;
  /**
   * The root agent's own journal and its usage. A resume hands the leader role to another
   * session's agent while the root keeps the session it booted with; neither the leader's
   * close nor `closeSessionJournals` reaches it, so it stayed open to the end: no
   * `session_end` (it read as a crash) and, when unused, a 0-byte transcript the empty-session
   * sweep can never prove empty.
   */
  getRootSession?:
    | (() =>
        | { session: Pick<LeaderSession, 'id' | 'append' | 'close'>; usage: () => Usage }
        | undefined)
    | undefined;
  globalConfigPath: string;
}): () => void {
  let unregister = (): void => {};
  const disposeEternal = (): void => {
    const eternalSub = options.getEternalSubscription();
    if (!eternalSub) return;
    eternalSub.dispose();
    options.clearEternalSubscription();
  };
  const releaseSalvage = addFatalSalvageHook(() => {
    try {
      options.getSession().flushSync?.();
    } catch {
      // best-effort — the process is already going down
    }
    try {
      options.flushSessionJournalsSync?.();
    } catch {
      // one writer that cannot drain must not stop the others
    }
  });
  unregister = registerShutdown({
    flushSession: async () => {
      // Background tabs first: they are only reachable through the registry,
      // and the leader's close below is what ends the host.
      await options.closeSessionJournals?.().catch(() => undefined);
      const root = options.getRootSession?.();
      if (root && root.session.id !== options.getSession().id) {
        // A writer another closer already ended ignores the append, and close is idempotent.
        await root.session
          .append({ type: 'session_end', ts: new Date().toISOString(), usage: root.usage() })
          .catch(() => undefined);
        await root.session.close().catch(() => undefined);
      }
      await options.getSession().append({
        type: 'session_end',
        ts: new Date().toISOString(),
        usage: options.tokenCounter.total(),
      });
      await options.getSession().close();
    },
    clients: () => options.clients.keys(),
    servers: [
      options.httpServer,
      ...(options.companionServer ? [options.companionServer] : []),
      options.wssPrimary,
      ...(options.wssSecondary ? [options.wssSecondary] : []),
    ],
    onPreShutdown: async () => {
      // First: an eternal loop stops before anything aborts its turn, so the
      // shutdown is not read as the user stopping it (which would move the
      // tab and the saved default autonomy to `off`).
      disposeEternal();
      await options.agentServices.closeChimera?.();
      // An ACP leader's agent (and the MCP servers it started) would otherwise outlive the
      // engine until the forced exit; bounded, like the CLI's exit path.
      await options.agentServices
        .closeAcpLeader?.()
        .catch((err: unknown) =>
          options.logger.warn(`ACP leader disposal failed: ${toErrorMessage(err)}`),
        );
      // Plugins (and their hooks, tools, extensions) go before the journals they write to.
      await options.agentServices
        .closePlugins?.()
        .catch((err: unknown) =>
          options.logger.warn(`plugin disposal failed: ${toErrorMessage(err)}`),
        );
      await options.stopEmptySessionCleanup.dispose();
      const disposeKanban = options.getKanbanSupervisorDispose();
      await disposeKanban?.();
      // F15: the kernel's session.ended contract (session-events.ts) says
      // cleanup waits for every waitUntil-registered producer. The dep-watcher's
      // in-flight tech-stack audits register exactly there (runtime/dep-watcher
      // consumers.ts); the CLI emits this event in execution-cleanup, but this
      // engine never did — the drain was inert and audits were reaped at exit
      // with their reports lost. Emit after closeChimera (its boot-bus listener
      // is detached by dispose) and BEFORE stopHostServices unsubscribes the
      // dep-watcher. Each registered audit wait is already bounded (45s,
      // consumers.ts boundAuditWait); the outer deadline guards the exit path
      // against any future producer registering unbounded work.
      if (options.events) {
        const ending = options.getSession();
        const producers: Promise<void>[] = [];
        options.events.emit('session.ended', {
          id: ending.id,
          sessionId: ending.id,
          usage: options.tokenCounter.total(),
          waitUntil: (work) => {
            producers.push(work);
          },
        });
        if (producers.length > 0) {
          await Promise.race([
            Promise.allSettled(producers),
            new Promise<void>((resolve) => {
              const timer = setTimeout(resolve, 50_000);
              (timer as unknown as { unref?: () => void }).unref?.();
            }),
          ]);
        }
      }
      try {
        options.stopHostServices?.();
      } catch (err) {
        options.logger.warn(`host services disposal failed: ${toErrorMessage(err)}`);
      }
    },
    onShutdown: async () => {
      unregister();
      releaseSalvage();
      await options.todosCheckpoint.detach();
      await options.stopHeapWatchdog();
      await options.stopTelemetryExport?.().catch(() => undefined);
      options.getCredentialWatcherClose()?.();
      try {
        options.getProxyInstantApplyDispose()?.();
      } catch (err) {
        options.logger.warn(`proxy instant-apply disposal failed: ${toErrorMessage(err)}`);
      }
      if (options.disposeRealtimeHandlers) {
        options.disposeRealtimeHandlers();
      }
      options.stopLiveStatusLogger?.();
      options.stopTerminalDashboard?.();
      const governanceCleanup = await options.governanceHandle?.close();
      if (governanceCleanup && !governanceCleanup.ok) {
        options.logger.warn(
          `governance: standalone WebUI ${governanceCleanup.action} cleanup failed`,
          {
            message: governanceCleanup.message,
          },
        );
      }
      options.brainMonitor.stop();
      await options.agentServices.brainLedger?.stop().catch(() => {});
      await options.mcpRegistry.stopAll().catch(() => undefined);
      await options.sessionIdentity.stop();
      options.eventArming.getDispose()?.();
      disposeEternal();
      options.codebaseIndexing.dispose();
      // After the agents and MCP servers stopped: their last events are recorded.
      await options
        .disposeChronicle?.()
        .catch((err: unknown) =>
          options.logger.warn(`chronicle disposal failed: ${toErrorMessage(err)}`),
        );
      await options
        .settleToolAudit?.()
        .catch((err: unknown) =>
          options.logger.warn(`tool audit flush failed: ${toErrorMessage(err)}`),
        );
      await options.agentServices
        .runSageSessionHygiene()
        .catch((err: unknown) =>
          options.logger.warn(`sage session hygiene failed: ${toErrorMessage(err)}`),
        );
      await options.memoryStore
        .dispose()
        .catch((err: unknown) =>
          options.logger.warn(`sage connection disposal failed: ${toErrorMessage(err)}`),
        );
      // Close the vector memory SQLite handle — keeps the WAL frame file
      // consistent and mirrors the CLI's teardown contract. Safe when the
      // store failed to construct (undefined).
      // Detach the live mirror BEFORE closing the store — a SAGE event that
      // lands after close() would otherwise hit a closed SQLite handle.
      options.disposeVectorMirror?.();
      options.vectorMemoryStore?.close();
      await unregisterInstance(process.pid, path.dirname(options.globalConfigPath));
    },
  });
  return () => {
    unregister();
    releaseSalvage();
  };
}
