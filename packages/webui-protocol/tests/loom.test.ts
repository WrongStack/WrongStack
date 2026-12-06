import { describe, expect, it } from 'vitest';
import { decodeProtocolMessage } from '../src/decoder.js';
import {
  applyLoomEvent,
  CLIENT_LOOM_MESSAGE_TYPES,
  emptyLoomRunView,
  type LoomGraph,
  loomRunViewOf,
  parseLoomRunEvent,
  parseLoomRunSnapshot,
  parseLoomState,
  SERVER_LOOM_MESSAGE_TYPES,
} from '../src/loom.js';

const graph: LoomGraph = {
  entry: 'build',
  nodes: [
    { id: 'build', type: 'agent' },
    { id: 'ask', type: 'approval' },
  ],
  edges: [{ from: 'build', to: 'ask' }],
};

const run = {
  runId: 'lr_20261205120000_abcdef',
  pipelineId: 'p',
  status: 'running',
  live: true,
  trigger: { kind: 'manual' },
  createdAt: 'a',
  updatedAt: 'b',
};

describe('loom frames', () => {
  it('registers every loom frame in its direction', () => {
    for (const type of CLIENT_LOOM_MESSAGE_TYPES) {
      expect(decodeProtocolMessage({ type, payload: {} }, 'client').ok).toBe(true);
    }
    for (const type of SERVER_LOOM_MESSAGE_TYPES) {
      expect(decodeProtocolMessage({ type, payload: {} }, 'server').ok).toBe(true);
    }
  });

  it('keeps only well-formed parts of a state frame', () => {
    const state = parseLoomState({
      available: true,
      library: [
        { kind: 'pipeline', tier: 'bundled', ref: 'bundled:x', id: 'x' },
        { kind: 'nope', tier: 'user', ref: 'user:y', id: 'y' },
      ],
      runs: [run, { runId: 'bad' }],
      approvals: [{ runId: run.runId, node: 'ask', options: ['go', 1], message: 'Go?' }],
    });
    expect(state.available).toBe(true);
    expect(state.library.map((l) => l.ref)).toEqual(['bundled:x']);
    expect(state.runs.map((r) => r.runId)).toEqual([run.runId]);
    expect(state.approvals[0]?.options).toEqual(['go']);
    expect(parseLoomState(null)).toEqual({
      available: false,
      unavailableReason: undefined,
      library: [],
      runs: [],
      approvals: [],
    });
  });

  it('folds journal lines into node states', () => {
    let view = emptyLoomRunView(graph);
    const lines = [
      { seq: 1, at: '', type: 'run.started' },
      { seq: 2, at: '', type: 'node.started', node: 'build', attempt: 1 },
      {
        seq: 3,
        at: '',
        type: 'node.finished',
        node: 'build',
        result: { ok: true, output: 'done', usage: { costUsd: 0.5 } },
      },
      { seq: 4, at: '', type: 'edge.taken', from: 'build', to: 'ask' },
      { seq: 5, at: '', type: 'node.started', node: 'ask', attempt: 1 },
      {
        seq: 6,
        at: '',
        type: 'approval.requested',
        request: { node: 'ask', message: 'Go?', options: ['go', 'stop'] },
      },
    ];
    for (const line of lines) view = applyLoomEvent(view, line);
    expect(view.nodes['build']).toMatchObject({ state: 'ok', attempt: 1, costUsd: 0.5 });
    expect(view.nodes['ask']?.state).toBe('waiting');
    expect(view.status).toBe('waiting');
    expect(view.edgesTaken['build->ask']).toBe(1);
    expect(view.waiting?.options).toEqual(['go', 'stop']);
    // A replayed (older) line changes nothing.
    expect(applyLoomEvent(view, lines[1] as never)).toBe(view);

    view = applyLoomEvent(view, {
      seq: 7,
      at: '',
      type: 'run.finished',
      status: 'failure',
      error: { kind: 'x', message: 'boom' },
    });
    expect(view.nodes['ask']?.state).toBe('failed');
    expect(view.error?.message).toBe('boom');
    view = applyLoomEvent(view, { seq: 8, at: '', type: 'run.retried', node: 'ask', by: 'me' });
    expect(view.status).toBe('running');
    expect(view.nodes['ask']?.state).toBe('pending');
  });

  it('takes the run status from the run, not the journal', () => {
    const snapshot = parseLoomRunSnapshot({
      run: { ...run, status: 'interrupted' },
      graph,
      events: [{ seq: 1, at: '', type: 'node.started', node: 'build', attempt: 1 }, { nope: 1 }],
    });
    expect(snapshot?.events).toHaveLength(1);
    const view = loomRunViewOf(snapshot as never);
    expect(view.status).toBe('interrupted');
    expect(view.nodes['build']?.state).toBe('running');
    expect(parseLoomRunEvent({ runId: 'r', event: { seq: 'x' } })).toBeNull();
  });
});
