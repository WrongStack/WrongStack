import { beforeEach, describe, expect, it } from 'vitest';
import { layoutLoomGraph } from '../src/loom/loom-layout';
import {
  applyLoomFrame,
  bindLoomFrames,
  resetLoomStore,
  useLoomStore,
} from '../src/loom/loom-store';

const runId = 'lr_20261205120000_abcdef';
const graph = {
  entry: 'a',
  nodes: [
    { id: 'a', type: 'check' },
    { id: 'b', type: 'agent' },
    { id: 'c', type: 'set' },
  ],
  edges: [
    { from: 'a', to: 'b' },
    { from: 'b', to: 'c' },
    { from: 'c', to: 'a', loopMax: 3 },
    { from: 'c', to: 'end.success' },
  ],
};
const run = {
  runId,
  pipelineId: 'p',
  status: 'running',
  live: true,
  trigger: { kind: 'manual' },
  createdAt: '',
  updatedAt: '',
};

beforeEach(() => resetLoomStore());

describe('loom store', () => {
  it('does not replace a live result with a late snapshot of an unanswered request', () => {
    const waiting = {
      type: 'loom.run.snapshot',
      payload: {
        run: { ...run, status: 'waiting' },
        graph,
        events: [
          {
            seq: 4,
            at: '',
            type: 'approval.requested',
            request: { node: 'a', message: 'Ship?', options: ['yes'] },
          },
        ],
      },
    };
    applyLoomFrame(waiting);
    applyLoomFrame({
      type: 'loom.run.event',
      payload: { runId, event: { seq: 5, at: '', type: 'run.finished', status: 'success' } },
    });
    applyLoomFrame(waiting);
    const open = useLoomStore.getState().runs[runId];
    expect(open?.view.status).toBe('success');
    expect(open?.view.waiting).toBeUndefined();
    expect(open?.snapshot.events.at(-1)?.seq).toBe(5);
  });

  it('opens a run from its snapshot and folds live lines into it', () => {
    applyLoomFrame({
      type: 'loom.run.snapshot',
      payload: {
        run,
        graph,
        events: [{ seq: 1, at: '', type: 'node.started', node: 'a', attempt: 1 }],
      },
    });
    expect(useLoomStore.getState().runs[runId]?.view.nodes['a']?.state).toBe('running');
    applyLoomFrame({
      type: 'loom.run.event',
      payload: {
        runId,
        event: {
          seq: 2,
          at: '',
          type: 'node.finished',
          node: 'a',
          result: { ok: true, output: 'x' },
        },
      },
    });
    const open = useLoomStore.getState().runs[runId];
    expect(open?.view.nodes['a']).toMatchObject({ state: 'ok', output: 'x' });
    expect(open?.snapshot.events).toHaveLength(2);
    // Lines of a run nobody opened are ignored.
    applyLoomFrame({
      type: 'loom.run.event',
      payload: {
        runId: 'lr_20261205120000_000000',
        event: { seq: 1, at: '', type: 'run.started' },
      },
    });
    expect(Object.keys(useLoomStore.getState().runs)).toEqual([runId]);
  });

  it('merges live progress, deduplicates the snapshot overlap and keeps a new attempt', () => {
    const oldLines = Array.from({ length: 200 }, (_, i) => ({
      at: '',
      seq: i,
      order: 1,
      node: 'a',
      attempt: 1,
      kind: 'text' as const,
      text: `old-${i}`,
    }));
    applyLoomFrame({
      type: 'loom.run.snapshot',
      payload: { run, graph, events: [], progress: oldLines },
    });
    const next = {
      at: '',
      seq: 0,
      order: 2,
      node: 'b',
      attempt: 2,
      kind: 'tool' as const,
      text: 'new attempt',
      name: 'read',
    };
    applyLoomFrame({
      type: 'loom.run.progress',
      payload: { runId, lines: [oldLines[150], next] },
    });
    const progress = useLoomStore.getState().runs[runId]?.snapshot.progress;
    expect(progress).toHaveLength(200);
    expect(progress?.at(-1)).toMatchObject({ attempt: 2, text: 'new attempt' });
    // The overlap is deduplicated; the two oldest lines are evicted by the cap.
    expect(progress?.filter((line) => line.text === 'old-150')).toHaveLength(1);
    expect(progress?.some((line) => line.text === 'old-0')).toBe(false);
  });

  it('orders a delayed earlier attempt before a later snapshot attempt', () => {
    const later = Array.from({ length: 5 }, (_, i) => ({
      at: '',
      seq: i,
      order: 20,
      node: 'b',
      attempt: 2,
      kind: 'text' as const,
      text: `later-${i}`,
    }));
    applyLoomFrame({
      type: 'loom.run.snapshot',
      payload: { run, graph, events: [], progress: later },
    });
    applyLoomFrame({
      type: 'loom.run.progress',
      payload: {
        runId,
        lines: [
          {
            at: '',
            seq: 0,
            order: 10,
            node: 'a',
            attempt: 1,
            kind: 'text' as const,
            text: 'earlier',
          },
        ],
      },
    });
    const texts = useLoomStore.getState().runs[runId]?.snapshot.progress?.map((line) => line.text);
    expect(texts?.[0]).toBe('earlier');
    expect(texts?.at(-1)).toBe('later-4');
  });

  it('remembers a started run and keeps failures as notices', () => {
    applyLoomFrame({
      type: 'loom.run.action',
      payload: { action: 'start', runId, ok: true, message: 'started' },
    });
    expect(useLoomStore.getState().lastStarted).toBe(runId);
    applyLoomFrame({ type: 'loom.error', payload: { message: 'boom', runId } });
    applyLoomFrame({
      type: 'loom.run.action',
      payload: { action: 'retry', runId, ok: false, message: 'Denied: no' },
    });
    const notices = useLoomStore.getState().notices.map((n) => n.text);
    expect(notices).toEqual(['boom', 'Denied: no']);
    useLoomStore.getState().dismiss(useLoomStore.getState().notices[0]?.id as number);
    expect(useLoomStore.getState().notices).toHaveLength(1);
  });

  it('binds to a client and unbinds', () => {
    const handlers = new Map<string, (m: { payload: unknown }) => void>();
    const stop = bindLoomFrames((type, handler) => {
      handlers.set(type, handler);
      return () => handlers.delete(type);
    });
    handlers.get('loom.state')?.({
      payload: { available: true, library: [], runs: [run], approvals: [] },
    });
    expect(useLoomStore.getState().state?.runs).toHaveLength(1);
    stop();
    expect(handlers.size).toBe(0);
  });
});

describe('loom layout', () => {
  it('places nodes by forward distance; a loop back edge does not move its target', () => {
    const { nodes, terminals } = layoutLoomGraph(graph);
    const y = Object.fromEntries(nodes.map((n) => [n.id, n.y]));
    expect(y['a']).toBe(0);
    expect(y['b']).toBeGreaterThan(y['a'] ?? Infinity);
    expect(y['c']).toBeGreaterThan(y['b'] ?? Infinity);
    expect(terminals.map((t) => t.id)).toEqual(['end.success']);
    expect(terminals[0]?.y).toBeGreaterThan(y['c'] ?? Infinity);
  });

  it('puts unreachable nodes on a row of their own, off every route', () => {
    const { nodes, terminals } = layoutLoomGraph({
      entry: 'start',
      nodes: [
        { id: 'start', type: 'check' },
        { id: 'loose', type: 'agent' },
      ],
      edges: [
        { from: 'start', to: 'end.success' },
        { from: 'start', to: 'end.failure' },
      ],
    });
    const at = Object.fromEntries(nodes.map((n) => [n.id, n]));
    const routeRows = new Set([at['start']?.y, ...terminals.map((t) => t.y)]);
    expect(routeRows.has(at['loose']?.y)).toBe(false);
    expect(at['loose']?.y).toBeGreaterThan(Math.max(...terminals.map((t) => t.y)));
    expect(at['loose']?.reachable).toBe(false);
  });
});
