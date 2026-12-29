import { createHash, type Hash } from 'node:crypto';
import type { EventBus } from '@wrongstack/contracts/kernel/events';
import type { ChronicleContext } from './context.js';
import type { ChronicleEventSink } from './sink.js';
import type { ChronicleEventInput } from './types.js';

export interface ChronicleStreamAdapterOptions {
  events: EventBus;
  journal: ChronicleEventSink;
  context: ChronicleContext | (() => ChronicleContext);
  onPersistError?: ((error: unknown, event: ChronicleEventInput) => void) | undefined;
}
interface StreamState {
  sessionId?: string;
  agentId?: string;
  attemptId: string;
  logicalRequestId: string;
  providerId: string;
  model: string;
  startedAtMs: number;
  firstChunkAtMs?: number;
  lastChunkAtMs?: number;
  textChunks: number;
  textBytes: number;
  thinkingChunks: number;
  thinkingBytes: number;
  textHash: Hash;
  thinkingHash: Hash;
}

/** Max age in ms before an incomplete stream state is force-flushed as a failure. */
const MAX_STATE_AGE_MS = 300_000;

/**
 * How often the independent stale-state reaper sweeps the states Map.
 * Set to 1/6 of MAX_STATE_AGE_MS so every stale entry is caught within
 * ~50 s of expiry regardless of whether any text delta arrives.
 */
const STALE_STATE_SWEEP_INTERVAL_MS = Math.round(MAX_STATE_AGE_MS / 6);

/** Aggregates high-frequency streaming deltas without dropping their volume/timing/content identity. */
export function wireProviderStreamsToChronicle(options: ChronicleStreamAdapterOptions): () => void {
  const states = new Map<string, StreamState>();
  // Keep absent identifiers distinct from all literal names, including "__leader__".
  const key = (sessionId: string | undefined, agentId: string | undefined) =>
    JSON.stringify([sessionId, agentId]);
  const update = (
    sessionId: string | undefined,
    agentId: string | undefined,
    text: string,
    thinking: boolean,
  ): void => {
    const now = Date.now();
    // Proactive sweep: flush every state that has been alive too long without
    // completion/failure. Runs on every delta to catch completely silent stale
    // states — even entries that never receive another delta for their own key
    // will eventually be swept when a delta arrives for ANY active attempt.
    sweepStaleStates(states, flush, now);
    const k = key(sessionId, agentId);
    const state = states.get(k);
    if (!state) return;
    const bytes = Buffer.byteLength(text);
    state.firstChunkAtMs ??= now;
    state.lastChunkAtMs = now;
    if (thinking) {
      state.thinkingChunks++;
      state.thinkingBytes += bytes;
      state.thinkingHash.update(text);
    } else {
      state.textChunks++;
      state.textBytes += bytes;
      state.textHash.update(text);
    }
  };
  const flush = (
    sessionId: string | undefined,
    agentId: string | undefined,
    outcome: 'success' | 'failure',
    expectedAttemptId?: string,
  ): void => {
    const k = key(sessionId, agentId);
    const state = states.get(k);
    if (!state) return;
    if (expectedAttemptId !== undefined && state.attemptId !== expectedAttemptId) return;
    states.delete(k);
    const context = typeof options.context === 'function' ? options.context() : options.context;
    const endedAtMs = Date.now();
    const input: ChronicleEventInput = {
      eventType: 'provider.stream.summarized',
      outcome,
      scope: {
        ...context.scope,
        ...(state.sessionId ? { sessionId: state.sessionId } : {}),
        ...(state.agentId ? { agentId: state.agentId } : {}),
      },
      correlation: {
        ...context.correlation,
        attemptId: state.attemptId,
        logicalRequestId: state.logicalRequestId,
      },
      runtime: { providerId: state.providerId, modelId: state.model },
      durationNs: String(Math.max(0, endedAtMs - state.startedAtMs) * 1_000_000),
      attributes: {
        textChunks: state.textChunks,
        textBytes: state.textBytes,
        thinkingChunks: state.thinkingChunks,
        thinkingBytes: state.thinkingBytes,
        textHash: state.textHash.digest('hex'),
        thinkingHash: state.thinkingHash.digest('hex'),
        firstChunkLatencyMs:
          state.firstChunkAtMs === undefined ? undefined : state.firstChunkAtMs - state.startedAtMs,
        streamActiveMs:
          state.firstChunkAtMs === undefined || state.lastChunkAtMs === undefined
            ? 0
            : state.lastChunkAtMs - state.firstChunkAtMs,
      },
    };
    void options.journal.append(input).catch((error) => options.onPersistError?.(error, input));
  };
  const offs = [
    options.events.on('provider.attempt.started', (event) => {
      const k = key(event.sessionId, event.agentId);
      const existing = states.get(k);
      if (existing) {
        if (existing.attemptId === event.attemptId) return;
        flush(existing.sessionId, existing.agentId, 'failure', existing.attemptId);
      }
      const parsedStartedAt = Date.parse(event.startedAt);
      states.set(k, {
        sessionId: event.sessionId,
        ...(event.agentId !== undefined ? { agentId: event.agentId } : {}),
        attemptId: event.attemptId,
        logicalRequestId: event.logicalRequestId,
        providerId: event.providerId,
        model: event.model,
        startedAtMs: Number.isFinite(parsedStartedAt) ? parsedStartedAt : Date.now(),
        textChunks: 0,
        textBytes: 0,
        thinkingChunks: 0,
        thinkingBytes: 0,
        textHash: createHash('sha256'),
        thinkingHash: createHash('sha256'),
      });
    }),
    options.events.on('provider.text_delta', (event) =>
      update(event.sessionId, event.ctx.agentId, event.text, false),
    ),
    options.events.on('provider.thinking_delta', (event) =>
      update(event.sessionId, event.ctx.agentId, event.text, true),
    ),
    options.events.on('provider.attempt.completed', (event) =>
      flush(event.sessionId, event.agentId, 'success', event.attemptId),
    ),
    options.events.on('provider.attempt.failed', (event) =>
      flush(event.sessionId, event.agentId, 'failure', event.attemptId),
    ),
  ];

  // Independent stale-state reaper: catches orphaned StreamState entries
  // that never receive a completion/failure event AND never see another
  // text/thinking delta (the delta-triggered sweep in update() alone is
  // not sufficient — an attempt that starts and goes silent stays in the
  // map until a DIFFERENT attempt produces a delta for a different key).
  const reaperTimer = setInterval(
    () => sweepStaleStates(states, flush, Date.now()),
    STALE_STATE_SWEEP_INTERVAL_MS,
  );
  if (typeof reaperTimer.unref === 'function') reaperTimer.unref();

  return () => {
    offs.forEach((off) => {
      off();
    });
    clearInterval(reaperTimer);
    for (const state of [...states.values()]) {
      flush(state.sessionId, state.agentId, 'failure', state.attemptId);
    }
  };
}

/**
 * Sweep stale states from the map — any entry past MAX_STATE_AGE_MS is
 * force-flushed as a failure and removed. Idempotent: safe to call from
 * both the delta-triggered path and the independent interval reaper.
 */
function sweepStaleStates(
  states: Map<string, StreamState>,
  flushFn: (
    sessionId: string | undefined,
    agentId: string | undefined,
    outcome: 'success' | 'failure',
  ) => void,
  now: number,
): void {
  if (states.size === 0) return;
  for (const s of states.values()) {
    if (now - s.startedAtMs > MAX_STATE_AGE_MS) {
      const sid = s.sessionId;
      const aid = s.agentId;
      flushFn(sid, aid, 'failure');
    }
  }
}
