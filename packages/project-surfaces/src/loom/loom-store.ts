import {
  applyLoomEvent,
  LOOM_SNAPSHOT_MAX_EVENTS,
  LOOM_SNAPSHOT_MAX_PROGRESS,
  type LoomCatalogView,
  type LoomPipelineView,
  type LoomRunActionResult,
  type LoomRunSnapshot,
  type LoomRunView,
  type LoomState,
  type LoomTriggersView,
  loomRunViewOf,
  parseLoomBundle,
  parseLoomBundlePlan,
  parseLoomCatalog,
  parseLoomHistory,
  parseLoomItem,
  parseLoomPipeline,
  parseLoomResult,
  parseLoomRunAction,
  parseLoomRunEvent,
  parseLoomRunProgress,
  parseLoomRunSnapshot,
  parseLoomState,
  parseLoomTriggers,
  parseLoomTrust,
  parseLoomValidation,
} from '@wrongstack/webui-protocol';
import { create } from 'zustand';
import { surfaceClient } from '../host';

/** The server frames the Loom surface reads. */
export const LOOM_FRAME_TYPES = [
  'loom.state',
  'loom.pipeline',
  'loom.run.snapshot',
  'loom.run.event',
  'loom.run.progress',
  'loom.run.action',
  'loom.error',
  'loom.item',
  'loom.history',
  'loom.validation',
  'loom.catalog',
  'loom.result',
  'loom.bundle',
  'loom.bundle.plan',
  'loom.trust',
  'loom.triggers',
] as const;

/** A reply to a request that carried a token (see `requestLoom`). */
export interface LoomReply {
  type: string;
  /** The parsed payload (`loom.error`: `{ message }`). */
  payload: unknown;
}

const PARSERS: Record<string, (payload: unknown) => unknown> = {
  'loom.item': parseLoomItem,
  'loom.history': parseLoomHistory,
  'loom.validation': parseLoomValidation,
  'loom.catalog': parseLoomCatalog,
  'loom.result': parseLoomResult,
  'loom.bundle': parseLoomBundle,
  'loom.bundle.plan': parseLoomBundlePlan,
  'loom.trust': parseLoomTrust,
  'loom.triggers': parseLoomTriggers,
};
const MAX_REPLIES = 64;

export interface LoomNotice {
  id: number;
  kind: 'error' | 'action';
  text: string;
  runId?: string | undefined;
}

interface LoomStore {
  state: LoomState | null;
  /** Runs the user opened: their snapshot and the view folded from it and live lines. */
  runs: Record<string, { snapshot: LoomRunSnapshot; view: LoomRunView }>;
  pipelines: Record<string, LoomPipelineView>;
  notices: LoomNotice[];
  /** A run a start action created, so the surface can open it. */
  lastStarted: string | null;
  /** Replies to token-carrying requests, newest last. */
  replies: Record<string, LoomReply>;
  catalog: LoomCatalogView | null;
  triggers: LoomTriggersView | null;
  dismiss(id: number): void;
}

let noticeId = 0;
const MAX_NOTICES = 6;

export const useLoomStore = create<LoomStore>((set) => ({
  state: null,
  runs: {},
  pipelines: {},
  notices: [],
  lastStarted: null,
  replies: {},
  catalog: null,
  triggers: null,
  dismiss(id) {
    set((s) => ({ notices: s.notices.filter((n) => n.id !== id) }));
  },
}));

function notice(kind: LoomNotice['kind'], text: string, runId?: string): void {
  noticeId += 1;
  const entry: LoomNotice = { id: noticeId, kind, text, ...(runId ? { runId } : {}) };
  useLoomStore.setState((s) => ({ notices: [...s.notices, entry].slice(-MAX_NOTICES) }));
}

function onAction(result: LoomRunActionResult): void {
  if (result.ok && result.action === 'start') useLoomStore.setState({ lastStarted: result.runId });
  if (!result.ok) notice('error', result.message, result.runId);
}

function tokenOf(payload: unknown): string | undefined {
  const token = (payload as { token?: unknown } | null)?.token;
  return typeof token === 'string' ? token : undefined;
}

function keepReply(token: string, reply: LoomReply): void {
  useLoomStore.setState((s) => {
    const entries = Object.entries(s.replies).filter(([key]) => key !== token);
    entries.push([token, reply]);
    return { replies: Object.fromEntries(entries.slice(-MAX_REPLIES)) };
  });
}

let tokenSeq = 0;

/** Send a library request; its answer lands in `replies[token]`. */
export function requestLoom(type: string, payload: Record<string, unknown> = {}): string {
  tokenSeq += 1;
  const token = `l${Date.now().toString(36)}${tokenSeq}`;
  surfaceClient().send?.({ type, payload: { ...payload, token } });
  return token;
}

/** The answer to a request made with `requestLoom`, once it arrives. */
export function useLoomReply(token: string | null | undefined): LoomReply | undefined {
  return useLoomStore((s) => (token ? s.replies[token] : undefined));
}

/** Feeds one server frame to the Loom store; both the WebUI and the desktop call it. */
export function applyLoomFrame(frame: { type: string; payload?: unknown }): void {
  const parse = PARSERS[frame.type];
  if (parse) {
    const parsed = parse(frame.payload);
    if (parsed === null) return;
    if (frame.type === 'loom.catalog')
      useLoomStore.setState({ catalog: parsed as LoomCatalogView });
    if (frame.type === 'loom.triggers')
      useLoomStore.setState({ triggers: parsed as LoomTriggersView });
    const token = tokenOf(frame.payload);
    if (token) keepReply(token, { type: frame.type, payload: parsed });
    return;
  }
  switch (frame.type) {
    case 'loom.state':
      useLoomStore.setState({ state: parseLoomState(frame.payload) });
      return;
    case 'loom.pipeline': {
      const view = parseLoomPipeline(frame.payload);
      if (view) {
        useLoomStore.setState((s) => ({ pipelines: { ...s.pipelines, [view.ref]: view } }));
      }
      return;
    }
    case 'loom.run.snapshot': {
      const snapshot = parseLoomRunSnapshot(frame.payload);
      if (!snapshot) return;
      // A refreshed snapshot can race a newer journal push on the same connection.
      const current = useLoomStore.getState().runs[snapshot.run.runId];
      if (current && current.view.seq > (snapshot.events.at(-1)?.seq ?? 0)) return;
      useLoomStore.setState((s) => ({
        runs: { ...s.runs, [snapshot.run.runId]: { snapshot, view: loomRunViewOf(snapshot) } },
      }));
      return;
    }
    case 'loom.run.event': {
      const line = parseLoomRunEvent(frame.payload);
      if (!line) return;
      useLoomStore.setState((s) => {
        const open = s.runs[line.runId];
        if (!open) return s;
        const view = applyLoomEvent(open.view, line.event);
        if (view === open.view) return s;
        const events = [...open.snapshot.events, line.event].slice(-LOOM_SNAPSHOT_MAX_EVENTS);
        return {
          runs: { ...s.runs, [line.runId]: { snapshot: { ...open.snapshot, events }, view } },
        };
      });
      return;
    }
    case 'loom.run.progress': {
      const line = parseLoomRunProgress(frame.payload);
      if (!line) return;
      useLoomStore.setState((s) => {
        const open = s.runs[line.runId];
        if (!open) return s;
        // A snapshot can overlap the first live frame (both start at byte zero).
        // `seq` orders lines inside one attempt; the journal seq carried as
        // `order` orders attempts, so a delayed earlier attempt cannot land
        // after a newer one.
        const merged = [...(open.snapshot.progress ?? []), ...line.lines];
        const groups = new Map<string, typeof merged>();
        const attemptOrder = new Map<string, number>();
        for (const entry of merged) {
          const key = `${entry.node}:${entry.attempt}`;
          const group = groups.get(key);
          if (group) group.push(entry);
          else {
            groups.set(key, [entry]);
            attemptOrder.set(key, entry.order);
          }
        }
        const progress = [...groups.keys()]
          .sort((a, b) => (attemptOrder.get(a) ?? 0) - (attemptOrder.get(b) ?? 0))
          .flatMap((key) => {
            const seen = new Set<string>();
            return [...(groups.get(key) ?? [])]
              .sort((a, b) => a.seq - b.seq)
              .filter((entry) => {
                const dedupe = `${entry.seq}:${entry.kind}:${entry.name ?? ''}:${entry.text}`;
                if (seen.has(dedupe)) return false;
                seen.add(dedupe);
                return true;
              });
          })
          .slice(-LOOM_SNAPSHOT_MAX_PROGRESS);
        return {
          runs: {
            ...s.runs,
            [line.runId]: { ...open, snapshot: { ...open.snapshot, progress } },
          },
        };
      });
      return;
    }
    case 'loom.run.action': {
      const result = parseLoomRunAction(frame.payload);
      if (result) onAction(result);
      return;
    }
    case 'loom.error': {
      const payload = (frame.payload ?? {}) as { message?: unknown; runId?: unknown };
      const token = tokenOf(frame.payload);
      if (token) {
        // The surface that asked shows it where it asked.
        keepReply(token, {
          type: 'loom.error',
          payload: { message: typeof payload.message === 'string' ? payload.message : '' },
        });
        return;
      }
      notice(
        'error',
        typeof payload.message === 'string' ? payload.message : 'Loom request failed',
        typeof payload.runId === 'string' ? payload.runId : undefined,
      );
      return;
    }
    default:
      return;
  }
}

/** Subscribes the Loom store to a client's frames (the desktop's per-project stream). */
export function bindLoomFrames(
  on: (type: string, handler: (message: { payload: unknown }) => void) => () => void,
): () => void {
  const stops = LOOM_FRAME_TYPES.map((type) =>
    on(type, (message) => applyLoomFrame({ type, payload: message.payload })),
  );
  return () => {
    for (const stop of stops) stop();
  };
}

/** Forget what one project showed before another opens (the store is module state). */
export function resetLoomStore(): void {
  useLoomStore.setState({
    state: null,
    runs: {},
    pipelines: {},
    notices: [],
    lastStarted: null,
    replies: {},
    catalog: null,
    triggers: null,
  });
}
