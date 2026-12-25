import { number, record, rows, text } from '../session-coercion';
import { MAX_MESSAGES, type SessionState } from '../session-state';
import type { FrameReducer, FrameReducerTable } from './types';

const clampRatio = (value: unknown) => Math.max(0, Math.min(1, number(value)));

/** A message of the user started its turn; nothing when it is on screen already. */
function showMessage(
  state: SessionState,
  id: string,
  content: unknown,
  images: unknown,
): SessionState {
  if (!id || state.messages.some((message) => message.id === id)) return state;
  return {
    ...state,
    running: true,
    runOutcome: null,
    runFailure: '',
    messages: [
      ...state.messages.map((entry) => ({ ...entry, streaming: false })),
      {
        id,
        role: 'user' as const,
        text: text(content),
        images: rows(images).map((image) => ({
          data: text(image.data),
          mediaType: text(image.mediaType) || 'image/png',
        })),
      },
    ].slice(-MAX_MESSAGES),
  };
}

const stats: FrameReducer = (state, p) => {
  const usage = record(p.usage);
  const next: SessionState = {
    ...state,
    usage: {
      input: number(usage.input),
      output: number(usage.output),
      total: number(usage.total),
    },
  };
  if (!p.cache || typeof p.cache !== 'object') return next;
  const cache = record(p.cache);
  const last = record(cache.last);
  return {
    ...next,
    cache: {
      readTokens: number(cache.readTokens),
      writeTokens: number(cache.writeTokens),
      hitRatio: clampRatio(cache.hitRatio),
      lastHitRatio: typeof last.hitRatio === 'number' ? clampRatio(last.hitRatio) : null,
      coverageTokens: Math.max(
        0,
        Math.min(state.tokens, number(record(p.currentRequest).cacheRead)),
      ),
      capturedAt: Date.now(),
    },
  };
};

/** Context window, run lifecycle signals, preferences and usage statistics. */
export const runtimeReducers: FrameReducerTable = {
  'ctx.pct': (state, p) => {
    const nextMaxContext = number(p.maxContext);
    return {
      ...state,
      load: Math.max(0, number(p.load)),
      tokens: number(p.tokens),
      maxContext: nextMaxContext > 0 ? nextMaxContext : state.maxContext,
    };
  },
  'ctx.max_context': (state, p) => {
    const next = number(p.maxContext);
    return next > 0 ? { ...state, maxContext: next } : state;
  },
  'context.compacted': (state, p) => ({
    ...state,
    notice: `Context compacted: ${number(p.before).toLocaleString()} → ${number(p.after).toLocaleString()} tokens.`,
    tokens: number(p.after),
    load: state.maxContext > 0 ? number(p.after) / state.maxContext : 0,
  }),
  'iteration.started': (state) => ({ ...state, running: true, runOutcome: null }),
  // Written in another window of this chat; the one that wrote it knows the id.
  'session.user_message': (state, p) => showMessage(state, text(p.id), p.content, p.images),
  // A prompt of the shared queue starts its turn. One that was sent from here and
  // met a running turn has a bubble already, above the answer it waited for.
  'queue.drained': (state, p) => {
    const item = record(p.item);
    const sentAs = text(item.requestId);
    return showMessage(
      sentAs
        ? { ...state, messages: state.messages.filter((message) => message.id !== sentAs) }
        : state,
      text(item.id) && `queue:${text(item.id)}`,
      item.text,
      item.images,
    );
  },
  'queue.state': (state, p) => ({
    ...state,
    sharedQueue: rows(p.items).map((item) => ({
      id: text(item.id),
      text: text(item.text),
      imageCount: number(item.imageCount),
    })),
  }),
  'session.run_state': (state, p) => ({
    ...state,
    running: p.isRunning === true,
    runOutcome: p.isRunning === true ? null : state.runOutcome,
  }),
  'provider.retry': (state) => ({
    ...state,
    messages: state.messages.filter((m) => !m.streaming),
    notice: 'The provider is retrying the response.',
  }),
  'prefs.updated': (state, p) => ({ ...state, prefs: { ...state.prefs, ...p } }),
  'stats.get': stats,
};
