/**
 * Kanban Server Client — connect tools to the project server
 *
 * Resolves the project's endpoint, spawns the server detached if absent,
 * sends typed requests, and returns parsed responses. Production is
 * fail-closed: disabling the server never enables direct storage writes.
 *
 * Mirrors `packages/sage/src/project-server-client.ts`.
 */
import { type ChildProcess, spawn } from 'node:child_process';
import * as fs from 'node:fs';
import * as net from 'node:net';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  daemonSpawnArgs,
  isStandaloneBinary,
  retryWhileUnauthorized,
  standaloneDaemonUrl,
} from '@wrongstack/persistence';
import {
  OlderDaemonError,
  replaceOlderDaemon,
  retireOlderDaemon,
  shouldReplaceOlderDaemon,
} from '@wrongstack/primitives';
import type { KanbanDomainOperation } from '../domain-operations.js';
import {
  decodeLifecycleIssues,
  KanbanLifecycleError,
  StaleWriteError,
} from '../manager/lifecycle-error.js';
import { runInstalledKanbanCriterionJudge } from '../verification/plugins/system-one.js';
import { kanbanProjectServerEndpoint } from './endpoint.js';
import {
  KANBAN_PROJECT_SERVER_METADATA_FILE,
  KANBAN_PROJECT_SERVER_PROTOCOL_VERSION,
  type KanbanCriterionJudgeFrame,
  type KanbanHelloFrame,
  type KanbanProjectServerStatus,
  type KanbanRequest,
  type KanbanServerEvent,
  type KanbanServerMethod,
  type KanbanServerOperations,
} from './protocol.js';
import { KanbanConnectionLostError } from './request-retry.js';

const MAX_FRAME_CHARS = 8 * 1024 * 1024;
const CONNECT_TIMEOUT_MS = 5_000;
const REQUEST_TIMEOUT_MS = 30_000;
/**
 * Domain calls that run a card's checks in the daemon. Each check has its own
 * limit (minutes for a test suite) and a card may carry many, so the call as a
 * whole gets none: a daemon that stops answering fails the ping in
 * `startHeartbeat`, which rejects every pending request.
 */
const VERIFYING_OPERATIONS: ReadonlySet<unknown> = new Set<KanbanDomainOperation>([
  'verifyTaskCompletion',
  'finalizeTaskCompletion',
  'completeKanbanDispatch',
]);
const MAX_TIMER_MS = 2_147_483_647;
/** A timeout that fires this late means the process slept, not that the daemon is slow. */
const LATE_TIMEOUT_MS = 5_000;
/** How long to keep retrying a connect after spawning a daemon. */
const SPAWN_CONNECT_DEADLINE_MS = 5_000;
const SPAWN_CONNECT_RETRY_MS = 50;
const HEARTBEAT_MS = 10_000;
const MAX_CACHED_CONNECTIONS = 8;
const CLIENT_CLOSED = 'client closed';

interface PendingRequest {
  resolve: (result: unknown) => void;
  reject: (err: Error) => void;
  timer: ReturnType<typeof setTimeout>;
}

/**
 * Per-process connection cache keyed by project root. Tools in the same
 * process share the connection — only one net.Socket per project.
 */
const connections = new Map<string, KanbanServerConnection>();

function trimConnectionCache(protectedConnection: KanbanServerConnection): void {
  if (connections.size <= MAX_CACHED_CONNECTIONS) return;
  for (const [cacheKey, connection] of connections) {
    if (connections.size <= MAX_CACHED_CONNECTIONS) break;
    if (connection === protectedConnection || !connection.isEvictable()) continue;
    connections.delete(cacheKey);
    connection.close('evicted from idle client cache');
  }
}

class KanbanServerConnection {
  private socket: net.Socket | null = null;
  private connectingSocket: net.Socket | null = null;
  private buffer = '';
  private nextId = 1;
  private pending = new Map<number, PendingRequest>();
  private helloResolve!: (info: KanbanHelloFrame) => void;
  private helloReject!: (err: Error) => void;
  private helloPromise: Promise<KanbanHelloFrame>;
  private serverProcess: ChildProcess | null = null;
  private eventListeners = new Set<(ev: KanbanServerEvent) => void>();
  private disconnectListeners = new Set<() => void>();
  private destroyed = false;
  /** This process closed the connection itself, so nothing may reopen it. */
  private closedLocally = false;
  private heartbeatTimer: ReturnType<typeof setInterval> | null = null;
  private connectPromise: Promise<KanbanHelloFrame> | null = null;
  private authToken: string | undefined;
  /** From the latest heartbeat. */
  daemonStatus: KanbanProjectServerStatus | undefined;

  constructor(
    public readonly projectRoot: string,
    public readonly endpoint: string,
    private readonly cacheKey: string,
  ) {
    this.helloPromise = new Promise<KanbanHelloFrame>((resolve, reject) => {
      this.helloResolve = resolve;
      this.helloReject = reject;
    });
    // `connectOnce()` hands `helloPromise` to the caller only on the success
    // path. When the connect fails, `connect()` still calls `helloReject` so a
    // late awaiter sees the real error — but on that path nobody has awaited it
    // yet, so the rejection is orphaned and surfaces as an unhandled rejection
    // that takes the whole process (or a test run) down. Attach an inert
    // handler at construction: awaiting `helloPromise` still rejects normally,
    // it just can never be unhandled.
    this.helloPromise.catch(() => undefined);
  }

  async connect(): Promise<KanbanHelloFrame> {
    if (this.destroyed) throw new Error('Connection closed');
    if (this.connectPromise) return this.connectPromise;
    this.connectPromise = this.connectOnce().catch((error) => {
      this.helloReject(error);
      throw error;
    });
    return this.connectPromise;
  }

  private async connectOnce(): Promise<KanbanHelloFrame> {
    // A restarted daemon mints a new token, so a cached one authenticates
    // nothing. Drop it and re-read on first use.
    this.authToken = undefined;
    await this.tryConnectExisting();
    if (this.socket) return this.helloPromise;
    await this.spawnServer();
    // Retry until a deadline instead of trusting one fixed sleep. Under load a
    // freshly spawned daemon needs longer than 100ms to bind, and a single
    // failed attempt used to bubble up as a connect error that callers answered
    // by spawning yet another daemon.
    const deadline = Date.now() + SPAWN_CONNECT_DEADLINE_MS;
    while (!this.destroyed && !this.socket && Date.now() < deadline) {
      await this.tryConnectExisting();
      if (this.socket) break;
      // The daemon we started exits at once when another still holds the
      // endpoint — one on its way out. Once that one is gone nobody binds, so
      // a single spawn waited out the deadline against an empty endpoint.
      // Start another whenever ours has exited.
      const child = this.serverProcess;
      if (child && (child.exitCode !== null || child.signalCode !== null)) {
        await this.spawnServer();
      }
      await new Promise((r) => setTimeout(r, SPAWN_CONNECT_RETRY_MS));
    }
    if (this.destroyed) throw new Error('Connection closed');
    if (!this.socket)
      throw new Error(`Failed to connect to kanban project server at ${this.endpoint}`);
    return this.helloPromise;
  }

  private async tryConnectExisting(): Promise<void> {
    if (this.destroyed) throw new Error('Connection closed');
    if (this.socket) return;
    const sock = net.createConnection(this.endpoint);
    this.connectingSocket = sock;
    sock.setEncoding('utf8');
    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => {
        sock.destroy();
        reject(new Error('connect-timeout'));
      }, CONNECT_TIMEOUT_MS);
      timer.unref?.();
      const onClose = () => {
        clearTimeout(timer);
        reject(new Error('Connection closed before connect'));
      };
      sock.once('close', onClose);
      sock.once('connect', () => {
        clearTimeout(timer);
        sock.removeListener('close', onClose);
        resolve();
      });
      sock.once('error', (err) => {
        clearTimeout(timer);
        sock.removeListener('close', onClose);
        reject(err);
      });
    }).catch(() => {
      sock.destroy();
      // Connection refused → no server running; caller will spawn one
    });
    if (this.connectingSocket === sock) this.connectingSocket = null;
    if (this.destroyed) {
      sock.destroy();
      throw new Error('Connection closed');
    }
    if (sock.destroyed) return;
    this.socket = sock;
    sock.on('data', (chunk: string) => this.onData(chunk));
    sock.on('close', () => this.onClose('disconnected'));
    sock.on('error', () => this.onClose('error'));
  }

  private async spawnServer(): Promise<void> {
    if (this.destroyed) return;
    try {
      const url = isStandaloneBinary()
        ? standaloneDaemonUrl('kanban')
        : new URL('./project-server.js', import.meta.url);
      if (url.protocol === 'file:' && !fs.existsSync(fileURLToPath(url))) return;
      if (url.protocol !== 'file:' && !isStandaloneBinary()) return;
      const args = daemonSpawnArgs(url, ['--project-root', this.projectRoot]);
      this.serverProcess = spawn(process.execPath, args, {
        detached: true,
        // 'ignore' rather than 'pipe': piping kept two handles open in THIS
        // process for a daemon we immediately unref, and nothing reads them.
        stdio: 'ignore',
        env: process.env,
        windowsHide: true,
      });
      this.serverProcess.unref?.();
    } catch {
      // In test runners or non-file URL contexts, ignore spawn error gracefully
    }
  }

  private onData(chunk: string): void {
    if (this.destroyed) return;
    this.buffer += chunk;
    // Check the cap on append, not inside the frame loop. A peer that never
    // sends a newline never enters the loop, so the in-loop check could not
    // fire and the buffer grew without limit. Matches the correct placement in
    // tools' project-server-client and sage's project-server.
    if (this.buffer.length > MAX_FRAME_CHARS) {
      this.buffer = '';
      this.socket?.destroy(new Error('Frame buffer exceeded maximum size'));
      return;
    }
    for (;;) {
      const nl = this.buffer.indexOf('\n');
      if (nl === -1) break;
      const line = this.buffer.slice(0, nl);
      this.buffer = this.buffer.slice(nl + 1);
      if (!line.trim()) continue;
      try {
        const parsed = JSON.parse(line) as { type?: string; [k: string]: unknown };
        if (parsed.type === 'hello') {
          if (parsed.protocolVersion !== KANBAN_PROJECT_SERVER_PROTOCOL_VERSION) {
            const error = new Error(
              `Kanban protocol mismatch: client=${KANBAN_PROJECT_SERVER_PROTOCOL_VERSION}, server=${String(parsed.protocolVersion)}`,
            );
            this.helloReject(error);
            this.socket?.destroy(error);
            return;
          }
          if (shouldReplaceOlderDaemon(parsed['runtimeVersion'])) {
            const shutdown = () =>
              `${JSON.stringify({
                id: this.nextId++,
                method: 'shutdown',
                params: {},
                authToken: this.currentAuthToken(),
              })}\n`;
            const hello = { pid: parsed['pid'], runtimeVersion: parsed['runtimeVersion'] };
            this.helloReject(
              retireOlderDaemon(this.socket, shutdown, hello, 'Kanban project server'),
            );
            return;
          }
          this.helloResolve(parsed as unknown as KanbanHelloFrame);
          this.startHeartbeat();
          continue;
        }
        if (parsed.type === 'criterion-judge') {
          // The daemon is verifying one of OUR domain calls and asks this
          // host to judge a criterion. Never blocks the frame loop.
          void this.answerCriterionJudge(parsed as unknown as KanbanCriterionJudgeFrame);
          continue;
        }
        if (parsed.type === 'event') {
          for (const listener of this.eventListeners) {
            try {
              listener(parsed as unknown as KanbanServerEvent);
            } catch {
              // One bad listener must not break the others — mirrors the
              // disconnect-listener isolation in onClose() and the server-side
              // emitter in event-emitter.ts.
            }
          }
          continue;
        }
        if (typeof parsed.id === 'number') {
          const pending = this.pending.get(parsed.id);
          if (pending) {
            this.pending.delete(parsed.id);
            clearTimeout(pending.timer);
            if (parsed.ok === true) {
              pending.resolve((parsed as { result?: unknown }).result);
            } else {
              const errPayload = (parsed as { error?: { code?: unknown; message?: unknown } })
                .error;
              const message = errPayload?.message;
              const code = errPayload?.code;
              const original = typeof message === 'string' ? message : 'request failed';
              // Reconstruct the typed error across the IPC boundary so callers
              // can recover the structured validation issues instead of the
              // JSON-encoded message they would otherwise have to re-parse.
              const error =
                code === 'LIFECYCLE'
                  ? new KanbanLifecycleError(
                      original,
                      decodeLifecycleIssues({ message: original } as Error),
                    )
                  : // Optimistic-locking retries all read `instanceof
                    // StaleWriteError`. Reconstructing it here means a caller
                    // writes the same check whether the mutation was local or
                    // went through the daemon; `error.code === 'STALE_WRITE'`
                    // keeps working for anything already written that way.
                    code === 'STALE_WRITE'
                    ? new StaleWriteError(original)
                    : new Error(original);
              if (typeof code === 'string') (error as { code?: string }).code = code;
              // Re-read the token on the next attempt: the file may name another daemon.
              if (code === 'UNAUTHORIZED') this.authToken = undefined;
              pending.reject(error);
            }
          }
        }
      } catch {
        // Drop malformed frames silently — server should never emit JSON errors as events
      }
    }
  }

  /**
   * Judge with this process's installed judge and report back. Any failure —
   * no judge, a malformed request, a judge error, a lost connection — answers
   * "no judgment" (or nothing at all), which the daemon turns into an open,
   * skipped criterion. The daemon's own timeout covers an answer that never
   * arrives.
   */
  private async answerCriterionJudge(frame: KanbanCriterionJudgeFrame): Promise<void> {
    const input = frame.input;
    if (
      typeof frame.judgeId !== 'string' ||
      typeof input?.criterion !== 'string' ||
      typeof input.diff !== 'string' ||
      !Array.isArray(input.changedFiles) ||
      !input.changedFiles.every((file) => typeof file === 'string')
    ) {
      return;
    }
    const result = await runInstalledKanbanCriterionJudge({
      criterion: input.criterion,
      diff: input.diff,
      changedFiles: input.changedFiles,
    });
    const answer =
      result && typeof result.probability === 'number' && Number.isFinite(result.probability)
        ? {
            probability: result.probability,
            ...(typeof result.model === 'string' && result.model.length > 0
              ? { model: result.model }
              : {}),
          }
        : undefined;
    try {
      await this.request('criterionJudgeResult', {
        judgeId: frame.judgeId,
        ...(answer ? { result: answer } : {}),
      });
    } catch {
      // The verification call already owns the outcome; a lost answer is a
      // timed-out (skipped) criterion on the daemon side.
    }
  }

  private onClose(reason: string): void {
    if (this.destroyed) return;
    this.destroyed = true;
    const connecting = this.connectingSocket;
    this.connectingSocket = null;
    connecting?.destroy();
    if (this.heartbeatTimer) clearInterval(this.heartbeatTimer);
    this.heartbeatTimer = null;
    this.socket = null;
    const message = `Kanban server ${this.endpoint}: ${reason}`;
    const err = this.closedLocally
      ? new Error(message)
      : new KanbanConnectionLostError(message, true);
    this.helloReject(err);
    for (const [, pending] of this.pending) {
      clearTimeout(pending.timer);
      pending.reject(err);
    }
    this.pending.clear();
    if (connections.get(this.cacheKey) === this) connections.delete(this.cacheKey);
    for (const listener of this.disconnectListeners) {
      try {
        listener();
      } catch {
        // Connection lifecycle observers are isolated from one another.
      }
    }
    this.disconnectListeners.clear();
    this.eventListeners.clear();
  }

  /**
   * An idle cached connection can be recreated on the next request. Never
   * evict a connection with an in-flight request or a live event subscriber.
   */
  isEvictable(): boolean {
    return (
      this.pending.size === 0 &&
      this.eventListeners.size === 0 &&
      this.disconnectListeners.size === 0
    );
  }

  close(reason = CLIENT_CLOSED): void {
    if (this.destroyed) return;
    const socket = this.socket;
    this.closedLocally = reason === CLIENT_CLOSED;
    this.onClose(reason);
    if (socket && !socket.destroyed) socket.destroy();
    this.buffer = '';
    this.serverProcess = null;
  }

  /**
   * WS-027: the per-process token, read from the daemon's owner-only
   * `server.json` — never from the `hello` frame, which the daemon sends to
   * every socket that connects (the mistake WS-028 found in SAGE).
   *
   * Read lazily and re-read while still unknown: a daemon that idles out and
   * respawns mints a new token, and a cached wrong one would be sticky.
   */
  private currentAuthToken(): string | undefined {
    if (this.authToken === undefined) {
      try {
        const raw = fs.readFileSync(
          path.join(this.projectRoot, '.wrongstack', KANBAN_PROJECT_SERVER_METADATA_FILE),
          'utf8',
        );
        const parsed = JSON.parse(raw) as { authToken?: unknown };
        if (typeof parsed.authToken === 'string' && parsed.authToken.length > 0) {
          this.authToken = parsed.authToken;
        }
      } catch {
        // Left undefined; the daemon answers with a clear UNAUTHORIZED, which
        // beats a connect that silently succeeds and then fails every call.
      }
    }
    return this.authToken;
  }

  request<M extends KanbanServerMethod>(
    method: M,
    params: KanbanServerOperations[M]['args'],
    opts: { timeoutMs?: number } = {},
  ): Promise<KanbanServerOperations[M]['result']> {
    return retryWhileUnauthorized(
      () => this.requestOnce(method, params, opts),
      (error) => (error as { code?: unknown } | null)?.code === 'UNAUTHORIZED',
    );
  }

  private closedBeforeSend(): Error {
    const message = 'Connection closed';
    return this.closedLocally ? new Error(message) : new KanbanConnectionLostError(message, false);
  }

  private async requestOnce<M extends KanbanServerMethod>(
    method: M,
    params: KanbanServerOperations[M]['args'],
    opts: { timeoutMs?: number },
  ): Promise<KanbanServerOperations[M]['result']> {
    if (this.destroyed) throw this.closedBeforeSend();
    await this.helloPromise;
    if (this.destroyed) throw this.closedBeforeSend();
    const id = this.nextId++;
    const frame: KanbanRequest<M> = { id, method, params, authToken: this.currentAuthToken() };
    // Serialization can throw before anything is sent; do not allocate a
    // pending entry or timer until the complete frame exists.
    const encoded = JSON.stringify(frame) + '\n';
    const socket = this.socket;
    if (this.destroyed || !socket || socket.destroyed) {
      // The close event may still be on its way: leave the cache now, or the
      // next attempt gets this dead connection again.
      this.onClose('disconnected');
      throw this.closedBeforeSend();
    }
    const verifies =
      method === 'domainCall' &&
      VERIFYING_OPERATIONS.has((params as { operation?: unknown }).operation);
    const rawTimeoutMs = opts.timeoutMs ?? (verifies ? MAX_TIMER_MS : REQUEST_TIMEOUT_MS);
    const timeoutMs = Number.isFinite(rawTimeoutMs)
      ? Math.max(0, Math.min(MAX_TIMER_MS, rawTimeoutMs))
      : REQUEST_TIMEOUT_MS;
    return new Promise((resolve, reject) => {
      const armTimeout = (): ReturnType<typeof setTimeout> => {
        const dueAt = Date.now() + timeoutMs;
        const timer = setTimeout(() => {
          const pending = this.pending.get(id);
          // After a sleep this fires before the socket is read, so the answer
          // may already be here. Wait once more from now.
          if (pending && Date.now() - dueAt > LATE_TIMEOUT_MS) {
            pending.timer = armTimeout();
            return;
          }
          this.pending.delete(id);
          reject(new Error(`Request ${method} timed out`));
        }, timeoutMs);
        timer.unref?.();
        return timer;
      };
      const timer = armTimeout();
      this.pending.set(id, {
        resolve: (result) => resolve(result as KanbanServerOperations[M]['result']),
        reject,
        timer,
      });
      try {
        socket.write(encoded);
      } catch (error) {
        clearTimeout(timer);
        this.pending.delete(id);
        reject(error);
      }
    });
  }

  subscribe(listener: (ev: KanbanServerEvent) => void): () => void {
    if (this.destroyed) return () => {};
    this.eventListeners.add(listener);
    return () => this.eventListeners.delete(listener);
  }

  /**
   * Observe terminal socket loss. Event subscribers use this to attach to the
   * replacement project-server connection after daemon restart.
   */
  onDisconnect(listener: () => void): () => void {
    if (this.destroyed) {
      let cancelled = false;
      queueMicrotask(() => {
        if (!cancelled) listener();
      });
      return () => {
        cancelled = true;
      };
    }
    this.disconnectListeners.add(listener);
    return () => this.disconnectListeners.delete(listener);
  }

  private startHeartbeat(): void {
    if (this.heartbeatTimer) return;
    this.heartbeatTimer = setInterval(() => {
      void this.request('ping', {}).then(
        (status) => {
          this.daemonStatus = status;
        },
        () => {
          this.socket?.destroy();
        },
      );
    }, HEARTBEAT_MS);
    this.heartbeatTimer.unref?.();
  }
}

/**
 * Resolve (and lazily spawn) the connection to the kanban project server
 * for the given project root. Returns null only when explicitly disabled;
 * production storage callers treat that as an error rather than falling back.
 */
export async function getKanbanServerConnection(
  projectRoot: string,
): Promise<KanbanServerConnection | null> {
  if (process.env['WRONGSTACK_KANBAN_SERVER'] === '0') return null;
  const cacheKey = canonicalRoot(projectRoot);
  const olderAttempts = { count: 0 };
  for (;;) {
    let conn = connections.get(cacheKey);
    if (!conn) {
      const endpoint = kanbanProjectServerEndpoint(projectRoot);
      conn = new KanbanServerConnection(projectRoot, endpoint, cacheKey);
      connections.set(cacheKey, conn);
    } else {
      // Map insertion order is the LRU order.
      connections.delete(cacheKey);
      connections.set(cacheKey, conn);
    }
    try {
      await conn.connect();
    } catch (err) {
      if (connections.get(cacheKey) === conn) connections.delete(cacheKey);
      conn.close('connection failed');
      // An older daemon was asked to stop: connect again, starting this release's daemon.
      if (err instanceof OlderDaemonError && olderAttempts.count < 3) {
        await replaceOlderDaemon(err, olderAttempts);
        continue;
      }
      throw err;
    }
    trimConnectionCache(conn);
    return conn;
  }
}

/**
 * Memory of the largest connected Kanban daemon, for the host's memory log.
 * Uses the heartbeats that run anyway: it never connects or starts a daemon.
 */
export function kanbanDaemonMemoryStats(): Record<string, number> {
  let largest: { pid: number; rss: number; heapUsed: number } | undefined;
  for (const { daemonStatus } of connections.values()) {
    const { pid, rss, heapUsed } = daemonStatus ?? {};
    if (pid === undefined || rss === undefined || heapUsed === undefined) continue;
    if (!largest || rss > largest.rss) largest = { pid, rss, heapUsed };
  }
  if (!largest) return {};
  return {
    kanbanDaemonPid: largest.pid,
    kanbanDaemonRss: largest.rss,
    kanbanDaemonHeapUsed: largest.heapUsed,
  };
}

/** Disconnect this process from every Kanban server without stopping daemons. */
export function closeKanbanServerConnections(): void {
  const cached = [...connections.values()];
  connections.clear();
  for (const connection of cached) connection.close();
}

export async function isKanbanServerAvailable(projectRoot: string): Promise<boolean> {
  if (process.env['WRONGSTACK_KANBAN_SERVER'] === '0') return false;
  const endpoint = kanbanProjectServerEndpoint(projectRoot);
  return new Promise<boolean>((resolve) => {
    const sock = net.createConnection(endpoint);
    const timer = setTimeout(() => {
      sock.destroy();
      resolve(false);
    }, 500);
    timer.unref?.();
    sock.once('connect', () => {
      clearTimeout(timer);
      sock.destroy();
      resolve(true);
    });
    sock.once('error', () => {
      clearTimeout(timer);
      resolve(false);
    });
  });
}

export { KANBAN_PROJECT_SERVER_PROTOCOL_VERSION } from './protocol.js';

function canonicalRoot(projectRoot: string): string {
  const resolved = path.resolve(projectRoot);
  return process.platform === 'win32' ? resolved.toLowerCase() : resolved;
}
