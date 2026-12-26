import { decodeProtocolMessage } from '@wrongstack/webui-protocol';
import { EngineOperations } from './engine-operations';
import { emptyEngineState, engineEvent, replayEngineBatch } from './engine-state';
import { HostPollFailures } from './host-poll';
import { type MemoryReviews, mergeMemoryReviews } from './memory-reviews';
import { request } from './platform';

export type BackendScope = 'engine' | 'project' | 'profile';
type EngineState = ReturnType<typeof replayEngineBatch>;
type EngineEvent = NonNullable<ReturnType<typeof engineEvent>>;
type Subscriber = { changed: () => void; onError: (error: unknown) => void };
/** Readers kept with their state after their last view closed, most recently used last. */
export const DORMANT_STREAM_LIMIT = 8;
/**
 * How long a reader keeps quietly retrying while the host is still starting a project's
 * services. Opening a project right after the window starts reads its journal before the
 * services are registered; that is "not ready yet", not an error to show in a banner.
 */
const SERVICES_STARTING_GRACE_MS = 30_000;
const SERVICES_STARTING = /Project services (have not started|are starting)/;
const ACTIVE_POLL_MS = 100;
const IDLE_POLL_MS = 500;
/**
 * An idle reader in a hidden window has nobody looking at it. Polling it twice a second kept a
 * minimized desktop talking to the host all day; nothing is lost by reading it slowly, because
 * the window asks every reader for a fresh page the moment it becomes visible again.
 */
const HIDDEN_IDLE_POLL_MS = 3000;
const ACTIVE_WINDOW_MS = 1000;
/** How often views hear about a first read's progress before it reaches the journal's end. */
export const REPLAY_NOTIFY_MS = 250;
/**
 * How much of a project or profile journal a first read replays. Those journals hold replies
 * and broadcast snapshots, not a conversation, and grow to hundreds of megabytes; replaying
 * one from its start page by page through the session host took minutes. A conversation
 * journal is always read whole. A host that predates `recent` ignores it and reads from 0.
 */
export const RECENT_JOURNAL_BYTES = 32 * 1024 * 1024;
/** Whether `error` is the host saying the project's services are not up yet. */
function servicesStarting(error: unknown): boolean {
  return SERVICES_STARTING.test(error instanceof Error ? error.message : String(error));
}

/**
 * One journal reader per backend. Every view of the same project used to replay the whole
 * project journal on its own; they now share the reader, its state and its acknowledgements,
 * and a view that opens later starts from the state already read.
 *
 * A reader whose last view closed keeps its state and journal position, so going back to a
 * conversation continues where it was instead of replaying it from its first message.
 */
export class BackendStream {
  state: EngineState = { ...emptyEngineState, hydrating: true, synced: false };
  readonly operations: EngineOperations;
  private subscribers = new Set<Subscriber>();
  private listeners = new Set<(event: EngineEvent) => void>();
  private stopped = true;
  private run = 0;
  private offset = 0;
  private runtimeId: string | undefined;
  private read = false;
  private readonly failures = new HostPollFailures();
  private startedAt = 0;
  private notifiedAt = 0;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private wake: (() => void) | undefined;
  private activeUntil = 0;
  constructor(
    private scope: BackendScope,
    private id: string,
    private registry: Map<string, BackendStream>,
  ) {
    this.operations = new EngineOperations(this.send);
  }
  /** Stable storage scope for window-local surface state. */
  get identity(): string {
    return this.key();
  }
  /** Whether a view keeps this reader running now. */
  get open(): boolean {
    return !this.stopped;
  }
  /** Read once now: the window is visible again and a view may be waiting on this reader. */
  wakeNow(): void {
    this.wake?.();
  }
  private target() {
    return this.scope === 'project' ? { projectId: this.id } : { id: this.id };
  }
  send = async (type: string, payload: Record<string, unknown> = {}) => {
    const message = { type, payload };
    const decoded = decodeProtocolMessage(message, 'client');
    if (!decoded.ok) throw new Error(decoded.issue.message);
    await request(`${this.scope}.send`, { ...this.target(), message });
    this.activeUntil = Date.now() + ACTIVE_WINDOW_MS;
    this.wake?.();
  };
  private error(error: unknown) {
    for (const subscriber of this.subscribers) subscriber.onError(error);
  }
  /**
   * Calls `listener` with every event this reader reads from now on, while a view keeps the
   * reader running; returns the unsubscribe.
   */
  listen(listener: (event: EngineEvent) => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }
  subscribe(subscriber: Subscriber): () => void {
    this.subscribers.add(subscriber);
    if (this.stopped) this.start();
    return () => {
      this.subscribers.delete(subscriber);
      if (this.subscribers.size === 0) this.stop();
    };
  }
  private key() {
    return `${this.scope}:${this.id}`;
  }
  private start() {
    this.stopped = false;
    this.registry.set(this.key(), this);
    // A quick unsubscribe and resubscribe (React StrictMode) must not leave two readers running.
    const run = ++this.run;
    this.startedAt = Date.now();
    if (!this.read) {
      this.offset = 0;
      this.runtimeId = undefined;
      this.state = { ...emptyEngineState, hydrating: true, synced: false };
      this.read = true;
    }
    this.operations.replaying();
    const failures = this.failures;
    const poll = async () => {
      this.timer = undefined;
      try {
        const result = await request<{
          offset: number;
          events: unknown[];
          hasMore?: boolean;
          size?: number;
          runtimeId?: string;
        }>(`${this.scope}.events`, {
          ...this.target(),
          offset: this.offset,
          ...(this.runtimeId ? { runtimeId: this.runtimeId } : {}),
          ...(this.offset === 0 && this.scope !== 'engine' ? { recent: RECENT_JOURNAL_BYTES } : {}),
        });
        if (run !== this.run || this.stopped) return;
        failures.recovered();
        const nextRuntimeId =
          typeof result.runtimeId === 'string' && result.runtimeId ? result.runtimeId : undefined;
        const rotated =
          nextRuntimeId !== undefined &&
          this.runtimeId !== undefined &&
          nextRuntimeId !== this.runtimeId;
        if (nextRuntimeId !== undefined) this.runtimeId = nextRuntimeId;
        if (rotated) {
          this.offset = 0;
          this.state = { ...emptyEngineState, hydrating: true, synced: false };
          this.operations.replaying();
        }
        // Hosts report `hasMore`; a host that predates it paged by 200 lines or 256 KiB.
        const hasMore =
          result.hasMore ?? (result.events.length === 200 || result.offset - this.offset >= 262144);
        this.offset = result.offset;
        const events = result.events.map(engineEvent).filter((event) => event !== null);
        if (events.length) this.activeUntil = Date.now() + ACTIVE_WINDOW_MS;
        for (const event of events) {
          this.operations.receive(event);
          for (const listener of this.listeners) listener(event);
        }
        if (!hasMore) this.operations.caughtUp();
        if (this.scope === 'engine' && events.some((event) => event.type === 'run.result'))
          void this.send('stats.get').catch((error) => this.error(error));
        // An idle poll changes nothing, so it does not re-render every view ten times a second.
        if (rotated || events.length || this.state.hydrating !== hasMore) {
          this.state = replayEngineBatch(this.state, events, hasMore, {
            read: result.offset,
            total: result.size ?? 0,
          });
          // While a long journal is read for the first time the views show only its progress;
          // re-rendering every one of them after every page made the window crawl until the
          // read finished. Progress is reported a few times a second, and the end at once.
          const now = Date.now();
          if (!hasMore || this.state.synced || now - this.notifiedAt >= REPLAY_NOTIFY_MS) {
            this.notifiedAt = now;
            for (const subscriber of this.subscribers) subscriber.changed();
          }
        }
        // changed() may unsubscribe the last view and stop this reader. Arming
        // the next poll after that starts a read nobody is watching.
        if (run !== this.run || this.stopped) return;
        const active =
          this.state.running || this.operations.awaitingReply || Date.now() < this.activeUntil;
        const idle =
          typeof document !== 'undefined' && document.hidden ? HIDDEN_IDLE_POLL_MS : IDLE_POLL_MS;
        this.timer = setTimeout(poll, hasMore ? 0 : active ? ACTIVE_POLL_MS : idle);
      } catch (error) {
        if (run === this.run && !this.stopped) {
          const starting =
            servicesStarting(error) && Date.now() - this.startedAt < SERVICES_STARTING_GRACE_MS;
          if (starting) failures.recovered();
          else if (failures.shouldReport(error)) this.error(error);
          if (run !== this.run || this.stopped) return;
          this.timer = setTimeout(poll, starting ? 250 : 1000);
        }
      }
    };
    this.wake = () => {
      if (this.timer === undefined) return;
      clearTimeout(this.timer);
      this.timer = setTimeout(poll, 0);
    };
    void poll();
  }
  private stop() {
    this.stopped = true;
    this.failures.recovered();
    clearTimeout(this.timer);
    this.timer = undefined;
    this.wake = undefined;
    this.operations.clear();
    if (this.registry.get(this.key()) !== this) return;
    // Most recently closed last; the oldest closed readers beyond the limit are dropped.
    this.registry.delete(this.key());
    this.registry.set(this.key(), this);
    const dormant = [...this.registry].filter(([, stream]) => stream.stopped);
    for (const [key] of dormant.slice(0, Math.max(0, dormant.length - DORMANT_STREAM_LIMIT)))
      this.registry.delete(key);
  }
}

const streams = new Map<string, BackendStream>();
// A window that comes back must not wait out the hidden idle delay for its first update.
if (typeof document !== 'undefined')
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) return;
    for (const stream of streams.values()) stream.wakeNow();
  });
/**
 * How far this window has read a backend's journal, for the reconnect diagnostics; null when
 * nothing has read it, or its reader was dropped with the oldest closed ones.
 */
export function journalReader(scope: BackendScope, id: string) {
  const stream = streams.get(`${scope}:${id}`);
  if (!stream) return null;
  const { hydrating, replay, lastAt, sessionId, messages } = stream.state;
  return { open: stream.open, hydrating, replay, lastAt, sessionId, messages: messages.length };
}
/** The newest memory reviews every project reader of this window has read. */
export function projectMemoryReviews(): MemoryReviews {
  return mergeMemoryReviews(
    [...streams].flatMap(([key, stream]) =>
      key.startsWith('project:') ? [stream.state.memoryReviews] : [],
    ),
  );
}
export function backendStream(scope: BackendScope, id: string): BackendStream {
  const key = `${scope}:${id}`;
  let stream = streams.get(key);
  if (!stream) {
    stream = new BackendStream(scope, id, streams);
    streams.set(key, stream);
  }
  return stream;
}
