import { describe, expect, it } from 'vitest';
import { decodeProtocolMessage } from '../src/decoder.js';
import {
  applyLoomEvent,
  CLIENT_LOOM_MESSAGE_TYPES,
  emptyLoomRunView,
  type LoomGraph,
  loomRunViewOf,
  parseLoomChatState,
  parseLoomPipeline,
  parseLoomRunAction,
  parseLoomRunEvent,
  parseLoomRunProgress,
  parseLoomRunSnapshot,
  parseLoomState,
  SERVER_LOOM_MESSAGE_TYPES,
} from '../src/loom.js';
import {
  CLIENT_LOOM_LIBRARY_MESSAGE_TYPES,
  SERVER_LOOM_LIBRARY_MESSAGE_TYPES,
} from '../src/loom-library.js';

/**
 * Every Loom request that expects a direct reply and the reply type it gets.
 * A request carrying a `token` must see it echoed on that reply, so the UI can
 * match answers to what it asked (loom.ts header, "Correlation").
 */
const CORRELATED: [request: string, reply: string][] = [
  ['loom.state.get', 'loom.state'],
  ['loom.pipeline.get', 'loom.pipeline'],
  ['loom.run.get', 'loom.run.snapshot'],
  ['loom.run.start', 'loom.run.action'],
  ['loom.run.resume', 'loom.run.action'],
  ['loom.run.pause', 'loom.run.action'],
  ['loom.run.cancel', 'loom.run.action'],
  ['loom.run.retry', 'loom.run.action'],
  ['loom.run.approve', 'loom.run.action'],
  ['loom.chat.list', 'loom.chat.state'],
  ['loom.chat.start', 'loom.chat.state'],
  ['loom.chat.approve', 'loom.chat.state'],
  ['loom.item.get', 'loom.item'],
  ['loom.item.history', 'loom.history'],
  ['loom.validate', 'loom.validation'],
  ['loom.catalog.get', 'loom.catalog'],
  ['loom.bundle.export', 'loom.bundle'],
  ['loom.bundle.preview', 'loom.bundle.plan'],
  ['loom.trust.review', 'loom.trust'],
  ['loom.triggers.get', 'loom.triggers'],
  ['loom.item.save', 'loom.result'],
  ['loom.trigger.arm', 'loom.result'],
];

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

  it('names a registered direct reply for every correlatable request', () => {
    // The library verbs register in their own direction lists.
    const clients = [
      ...CLIENT_LOOM_MESSAGE_TYPES,
      ...CLIENT_LOOM_LIBRARY_MESSAGE_TYPES,
    ] as readonly string[];
    const servers = [
      ...SERVER_LOOM_MESSAGE_TYPES,
      ...SERVER_LOOM_LIBRARY_MESSAGE_TYPES,
    ] as readonly string[];
    for (const [request, reply] of CORRELATED) {
      expect(clients).toContain(request);
      expect(servers).toContain(reply);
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
      approvals: [{ seq: 4, runId: run.runId, node: 'ask', options: ['go', 1], message: 'Go?' }],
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

describe('loom parsers keep only well-formed parts', () => {
  it('parses every library, run and approval field', () => {
    const state = parseLoomState({
      available: 'yes',
      unavailableReason: 'no cli',
      library: [
        'nope',
        {
          kind: 'profile',
          tier: 'user',
          ref: 'user:p',
          id: 'p',
          title: 'T',
          description: 'D',
          tags: ['a', 2],
          trusted: true,
        },
        { kind: 'prompt', tier: 'project', ref: 'project:q', id: 'q', tags: 'x', trusted: 'y' },
        { kind: 'pipeline', tier: 'nope', ref: 'r', id: 'r' },
        { kind: 'pipeline', tier: 'user', id: 'r' },
        { kind: 'pipeline', tier: 'user', ref: 'user:r' },
      ],
      runs: [
        null,
        { pipelineId: 'p', status: 'running' },
        { runId: 'r', status: 'running' },
        { runId: 'r', pipelineId: 'p' },
        { runId: 'r', pipelineId: 'p', status: 'odd' },
        {
          runId: 'full',
          pipelineId: 'p',
          status: 'failure',
          live: true,
          trigger: { kind: 'cron', detail: 'every minute' },
          createdAt: 'c',
          updatedAt: 'u',
          costUsd: 1.5,
          error: { kind: 'boom', message: 'bad' },
          parentRunId: 'parent',
        },
        { runId: 'bare', pipelineId: 'p', status: 'success', error: {} },
      ],
      approvals: [
        7,
        { node: 'n', options: ['a'] },
        { runId: 'r', options: ['a'] },
        { runId: 'r', node: 'n', options: 'a' },
        { runId: 'r', node: 'n', options: [] },
        {
          seq: 5,
          runId: 'r',
          node: 'n',
          options: ['a'],
          pipelineId: 'p',
          message: 'm',
          expiresAt: 'e',
        },
      ],
    });
    expect(state.available).toBe(false);
    expect(state.unavailableReason).toBe('no cli');
    expect(state.library).toEqual([
      {
        kind: 'profile',
        tier: 'user',
        ref: 'user:p',
        id: 'p',
        title: 'T',
        description: 'D',
        tags: ['a'],
        trusted: true,
      },
      {
        kind: 'prompt',
        tier: 'project',
        ref: 'project:q',
        id: 'q',
        title: undefined,
        description: undefined,
        tags: undefined,
        trusted: undefined,
      },
    ]);
    expect(state.runs).toEqual([
      {
        runId: 'full',
        pipelineId: 'p',
        status: 'failure',
        live: true,
        trigger: { kind: 'cron', detail: 'every minute' },
        createdAt: 'c',
        updatedAt: 'u',
        costUsd: 1.5,
        error: { kind: 'boom', message: 'bad' },
        parentRunId: 'parent',
      },
      {
        runId: 'bare',
        pipelineId: 'p',
        status: 'success',
        live: false,
        trigger: { kind: 'manual', detail: undefined },
        createdAt: '',
        updatedAt: '',
        costUsd: undefined,
        error: { kind: 'error', message: '' },
        parentRunId: undefined,
      },
    ]);
    expect(state.approvals).toEqual([
      {
        seq: 5,
        runId: 'r',
        node: 'n',
        options: ['a'],
        pipelineId: 'p',
        message: 'm',
        expiresAt: 'e',
      },
    ]);
    expect(parseLoomState({ library: 'x', runs: 'x', approvals: 'x' }).library).toEqual([]);
    expect(
      parseLoomState({
        approvals: [undefined, 0, 1.5, 6].map((seq) => ({
          seq,
          runId: 'r',
          node: 'n',
          options: ['a'],
        })),
      }).approvals,
    ).toEqual([{ seq: 6, runId: 'r', node: 'n', options: ['a'], pipelineId: '', message: '' }]);
  });

  it('parses run snapshots and their graphs', () => {
    expect(parseLoomRunSnapshot('x')).toBeNull();
    expect(parseLoomRunSnapshot({ run: { runId: 'r' } })).toBeNull();
    const snapshot = parseLoomRunSnapshot({
      run,
      graph: {
        nodes: [
          'x',
          { id: 'a', type: 'agent', description: 'first' },
          { id: 'b' },
          { type: 'agent' },
          { id: 'c', type: 'check' },
        ],
        edges: [
          'x',
          { from: 'a', to: 'c', when: 'ok', loopMax: 3 },
          { from: 'c', to: 'a', loopMax: 'inputs.n' },
          { from: 'a', to: 'b', loopMax: true },
          { from: 'a' },
          { to: 'a' },
        ],
      },
      events: [{ seq: 1, type: 'run.started', at: 'now', extra: 1 }, { seq: 2, type: 3 }, 'nope'],
      truncated: true,
    });
    expect(snapshot?.truncated).toBe(true);
    expect(snapshot?.events).toEqual([{ seq: 1, type: 'run.started', at: 'now', extra: 1 }]);
    expect(snapshot?.graph).toEqual({
      entry: 'a',
      nodes: [
        { id: 'a', type: 'agent', description: 'first' },
        { id: 'c', type: 'check', description: undefined },
      ],
      edges: [
        { from: 'a', to: 'c', when: 'ok', loopMax: 3 },
        { from: 'c', to: 'a', when: undefined, loopMax: 'inputs.n' },
        { from: 'a', to: 'b', when: undefined, loopMax: undefined },
      ],
    });
    const bare = parseLoomRunSnapshot({ run, graph: { entry: 'z', nodes: 'x', edges: 'x' } });
    expect(bare?.graph).toEqual({ entry: 'z', nodes: [], edges: [] });
    expect(bare?.events).toEqual([]);
    expect(bare?.truncated).toBe(false);
    expect(parseLoomRunSnapshot({ run, graph: {} })?.graph.entry).toBe('');
    expect(parseLoomRunSnapshot({ run })?.graph).toEqual({ entry: '', nodes: [], edges: [] });
  });

  it('parses live progress lines and frames', () => {
    const line = {
      at: '2026-12-06T12:00:00.000Z',
      seq: 42,
      order: 7,
      node: 'build',
      attempt: 1,
      kind: 'tool',
      text: '{"path":"src/a.ts"}',
      name: 'read',
      ok: true,
    };
    const snapshot = parseLoomRunSnapshot({ run, progress: [line, { ...line, seq: 'x' }] });
    expect(snapshot?.progress).toEqual([line]);
    expect(parseLoomRunSnapshot({ run, progress: [{ ...line, kind: 'nope' }] })?.progress).toBe(
      undefined,
    );

    expect(parseLoomRunProgress({ runId: 'r', lines: [line] })).toEqual({
      runId: 'r',
      lines: [line],
    });
    expect(parseLoomRunProgress({ runId: 'r', lines: [{ ...line, node: 3 }] })).toBeNull();
    expect(parseLoomRunProgress({ lines: [line] })).toBeNull();
  });

  it('rejects malformed progress lines and fills optional fields', () => {
    const line = { seq: 1, order: 2, node: 'build', attempt: 1, kind: 'text' };
    expect(parseLoomRunProgress({ runId: 'r', lines: [line] })).toEqual({
      runId: 'r',
      lines: [{ ...line, at: '', text: '', name: undefined, ok: undefined }],
    });
    expect(
      parseLoomRunProgress({ runId: 'r', lines: [{ ...line, ok: 'yes' }] })?.lines[0]?.ok,
    ).toBe(undefined);
    for (const bad of [
      'not-a-record',
      { ...line, attempt: 1.5 },
      { ...line, attempt: '1' },
      { ...line, order: Number.NaN },
      { ...line, order: 'x' },
      { ...line, seq: Number.POSITIVE_INFINITY },
    ]) {
      expect(parseLoomRunProgress({ runId: 'r', lines: [bad] })).toBeNull();
    }
    expect(parseLoomRunProgress('nope')).toBeNull();
    expect(parseLoomRunProgress({ runId: 'r', lines: 'x' })).toBeNull();
  });

  it('parses run events', () => {
    expect(parseLoomRunEvent(null)).toBeNull();
    expect(parseLoomRunEvent({ event: { seq: 1, type: 't' } })).toBeNull();
    expect(parseLoomRunEvent({ runId: 'r', event: { seq: 1, type: 't' } })).toEqual({
      runId: 'r',
      event: { seq: 1, type: 't', at: '' },
    });
  });

  it('parses pipelines', () => {
    expect(parseLoomPipeline([])).toBeNull();
    expect(parseLoomPipeline({ ref: 1 })).toBeNull();
    expect(
      parseLoomPipeline({
        ref: 'user:p',
        graph: { entry: 'a', nodes: [{ id: 'a', type: 'agent' }], edges: [] },
        inputs: [
          'x',
          { name: 'n', type: 'number', required: true, default: 2, description: 'count' },
          { name: 'm', type: 'string' },
          { name: 'no-type' },
          { type: 'string' },
        ],
        issues: ['bad', 1],
      }),
    ).toEqual({
      ref: 'user:p',
      graph: { entry: 'a', nodes: [{ id: 'a', type: 'agent', description: undefined }], edges: [] },
      inputs: [
        { name: 'n', type: 'number', required: true, default: 2, description: 'count' },
        { name: 'm', type: 'string', required: false, default: undefined, description: undefined },
      ],
      issues: ['bad'],
    });
    expect(parseLoomPipeline({ ref: 'user:p', inputs: 'x', issues: 'x' })).toEqual({
      ref: 'user:p',
      graph: { entry: '', nodes: [], edges: [] },
      inputs: [],
      issues: [],
    });
  });

  it('parses run action answers', () => {
    expect(parseLoomRunAction(1)).toBeNull();
    expect(parseLoomRunAction({ runId: 'r' })).toBeNull();
    expect(parseLoomRunAction({ action: 'start' })).toBeNull();
    expect(parseLoomRunAction({ action: 'start', runId: '', ok: true, message: 'm' })).toEqual({
      action: 'start',
      runId: '',
      ok: true,
      message: 'm',
    });
    expect(parseLoomRunAction({ action: 'pause', runId: 'r' })).toEqual({
      action: 'pause',
      runId: 'r',
      ok: false,
      message: '',
    });
  });

  it('parses a conversation run list and drops malformed runs', () => {
    expect(parseLoomChatState(null)).toEqual({ sessionId: '', runs: [] });
    expect(parseLoomChatState({ sessionId: 's', runs: 'no' })).toEqual({
      sessionId: 's',
      runs: [],
    });

    const state = parseLoomChatState({
      sessionId: 's1',
      token: 't1',
      truncated: true,
      runs: [
        'not-a-record',
        { ref: 'p', status: 'running' },
        { runId: 'r0', status: 'running' },
        { runId: 'r0', ref: 'p' },
        { runId: 'r0', ref: 'p', status: 'bogus' },
        {
          runId: 'r1',
          ref: 'p@1',
          status: 'waiting',
          message: 'paused',
          approval: {
            seq: 7,
            node: 'gate',
            message: 'ok?',
            options: ['yes', 3, 'no'],
            expiresAt: '2026-12-11T00:00:00Z',
          },
          result: 'out',
          costUsd: 0.25,
          elapsedMs: 1200,
          startedAt: '2026-12-10T00:00:00Z',
          updatedAt: '2026-12-10T00:00:01Z',
        },
        {
          runId: 'r2',
          ref: 'p',
          status: 'starting',
          approval: { seq: 1, node: 'gate', options: ['go'] },
          costUsd: -1,
          elapsedMs: Number.NaN,
        },
        { runId: 'r3', ref: 'p', status: 'start-failed', approval: 'nope', costUsd: 'x' },
        {
          runId: 'r4',
          ref: 'p',
          status: 'success',
          approval: { seq: 'x', node: 'n', options: ['a'] },
        },
        {
          runId: 'r5',
          ref: 'p',
          status: 'success',
          approval: { seq: Number.POSITIVE_INFINITY, node: 'n', options: ['a'] },
        },
        { runId: 'r6', ref: 'p', status: 'success', approval: { seq: 1, options: ['a'] } },
        { runId: 'r7', ref: 'p', status: 'success', approval: { seq: 1, node: 'n', options: [] } },
        { runId: 'r8', ref: 'p', status: 'success', approval: { seq: 1, node: 'n', options: 'a' } },
      ],
    });

    expect(state.sessionId).toBe('s1');
    expect(state.token).toBe('t1');
    expect(state.truncated).toBe(true);
    expect(state.runs.map((r) => r.runId)).toEqual([
      'r1',
      'r2',
      'r3',
      'r4',
      'r5',
      'r6',
      'r7',
      'r8',
    ]);
    expect(state.runs[0]).toEqual({
      runId: 'r1',
      ref: 'p@1',
      status: 'waiting',
      message: 'paused',
      approval: {
        seq: 7,
        node: 'gate',
        message: 'ok?',
        options: ['yes', 'no'],
        expiresAt: '2026-12-11T00:00:00Z',
      },
      result: 'out',
      costUsd: 0.25,
      elapsedMs: 1200,
      startedAt: '2026-12-10T00:00:00Z',
      updatedAt: '2026-12-10T00:00:01Z',
    });
    expect(state.runs[1]).toEqual({
      runId: 'r2',
      ref: 'p',
      status: 'starting',
      message: undefined,
      approval: { seq: 1, node: 'gate', message: '', options: ['go'] },
      result: undefined,
    });
    for (const run of state.runs.slice(2)) {
      expect(run.approval).toBeUndefined();
      expect(run.costUsd).toBeUndefined();
    }
    expect(parseLoomChatState({ sessionId: 's', runs: [], truncated: 'yes' })).not.toHaveProperty(
      'truncated',
    );
  });
});

describe('loom run view folding', () => {
  const at = '';

  it('starts with an explicit status and counts attempts', () => {
    let view = emptyLoomRunView(graph, 'waiting');
    expect(view.status).toBe('waiting');
    view = applyLoomEvent(view, { seq: 1, at, type: 'node.started', node: 'build' });
    view = applyLoomEvent(view, { seq: 2, at, type: 'node.started', node: 'build' });
    expect(view.nodes['build']).toMatchObject({ state: 'running', attempt: 2 });
    // Lines without a node leave the nodes alone.
    view = applyLoomEvent(view, { seq: 3, at, type: 'node.started' });
    view = applyLoomEvent(view, { seq: 4, at, type: 'node.finished' });
    view = applyLoomEvent(view, { seq: 5, at, type: 'run.skipped' });
    view = applyLoomEvent(view, { seq: 6, at, type: 'some.other', node: 7 });
    expect(view.seq).toBe(6);
    expect(view.nodes['build']?.attempt).toBe(2);
  });

  it('folds finished nodes with and without results', () => {
    let view = emptyLoomRunView(graph);
    view = applyLoomEvent(view, {
      seq: 1,
      at,
      type: 'node.finished',
      node: 'build',
      result: {
        ok: false,
        error: { kind: 'tool', message: 'broke' },
        usage: { costUsd: 0.25, elapsedMs: 12 },
      },
    });
    expect(view.nodes['build']).toMatchObject({
      state: 'failed',
      error: { kind: 'tool', message: 'broke' },
      costUsd: 0.25,
      elapsedMs: 12,
    });
    view = applyLoomEvent(view, {
      seq: 2,
      at,
      type: 'node.finished',
      node: 'new',
      result: { ok: true, error: {}, usage: 'x' },
    });
    expect(view.nodes['new']).toMatchObject({
      state: 'ok',
      error: { kind: 'error', message: '' },
      costUsd: undefined,
      elapsedMs: undefined,
    });
    view = applyLoomEvent(view, { seq: 3, at, type: 'node.finished', node: 'ask' });
    expect(view.nodes['ask']?.state).toBe('failed');
    expect(view.costUsd).toBe(0.25);
  });

  it('carries sessions, token usage and child runs into the node view', () => {
    let view = emptyLoomRunView(graph);
    view = applyLoomEvent(view, {
      seq: 1,
      at,
      type: 'node.session',
      node: 'build',
      attempt: 1,
      sessionId: 'sess-1',
    });
    expect(view.nodes['build']?.sessionId).toBe('sess-1');

    view = applyLoomEvent(view, {
      seq: 2,
      at,
      type: 'node.child',
      node: 'ask',
      attempt: 1,
      index: 0,
      childRunId: 'lr_20261205120000_child0',
    });
    expect(view.nodes['ask']?.children).toEqual({ 0: 'lr_20261205120000_child0' });

    view = applyLoomEvent(view, {
      seq: 3,
      at,
      type: 'node.finished',
      node: 'build',
      result: {
        ok: true,
        sessionId: 'sess-2',
        usage: { inputTokens: 120, outputTokens: 30, iterations: 4 },
      },
    });
    expect(view.nodes['build']).toMatchObject({
      sessionId: 'sess-2',
      inputTokens: 120,
      outputTokens: 30,
      iterations: 4,
    });

    view = applyLoomEvent(view, {
      seq: 4,
      at,
      type: 'approval.requested',
      request: {
        node: 'ask',
        message: 'Go?',
        options: ['go'],
        expiresAt: '2026-12-05T12:00:00.000Z',
      },
    });
    expect(view.waiting?.expiresAt).toBe('2026-12-05T12:00:00.000Z');
    // A malformed child link is ignored rather than inventing a run.
    view = applyLoomEvent(view, {
      seq: 5,
      at,
      type: 'node.child',
      node: 'ask',
      index: 'x',
      childRunId: 7,
    });
    expect(view.nodes['ask']?.children).toEqual({ 0: 'lr_20261205120000_child0' });
  });

  it('ignores session and child lines without a node or link and appends children', () => {
    let view = emptyLoomRunView(graph);
    view = applyLoomEvent(view, { seq: 1, at, type: 'node.session', sessionId: 's' });
    expect(view.nodes['build']?.sessionId).toBeUndefined();
    view = applyLoomEvent(view, { seq: 2, at, type: 'node.session', node: 'build' });
    expect(view.nodes['build']?.sessionId).toBeUndefined();
    view = applyLoomEvent(view, { seq: 3, at, type: 'node.child', index: 0, childRunId: 'c0' });
    expect(view.nodes['build']?.children).toBeUndefined();
    view = applyLoomEvent(view, {
      seq: 4,
      at,
      type: 'node.child',
      node: 'build',
      index: 0,
      childRunId: 'c0',
    });
    view = applyLoomEvent(view, {
      seq: 5,
      at,
      type: 'node.child',
      node: 'build',
      index: 1,
      childRunId: 'c1',
    });
    expect(view.nodes['build']?.children).toEqual({ 0: 'c0', 1: 'c1' });
  });

  it('folds approvals, resumes, skips and edges', () => {
    let view = emptyLoomRunView(graph);
    view = applyLoomEvent(view, { seq: 1, at, type: 'approval.requested' });
    expect(view.status).toBe('waiting');
    expect(view.waiting).toBeUndefined();
    view = applyLoomEvent(view, {
      seq: 2,
      at,
      type: 'approval.requested',
      request: { node: 'ask', options: 'x' },
    });
    expect(view.waiting).toEqual({ seq: 2, node: 'ask', message: '', options: [] });
    view = applyLoomEvent(view, { seq: 3, at, type: 'approval.resolved', node: 'ask' });
    expect(view.waiting).toBeUndefined();
    expect(view.nodes['ask']?.state).toBe('running');
    view = applyLoomEvent(view, { seq: 4, at, type: 'approval.resolved' });
    expect(view.status).toBe('running');
    view = applyLoomEvent(view, { seq: 5, at, type: 'edge.taken', from: 'a', to: 'b' });
    view = applyLoomEvent(view, { seq: 6, at, type: 'edge.taken', from: 'a', to: 'b' });
    expect(view.edgesTaken['a->b']).toBe(2);
    view = applyLoomEvent(view, { seq: 7, at, type: 'run.finished', status: 'cancelled' });
    expect(view.status).toBe('cancelled');
    view = applyLoomEvent(view, { seq: 8, at, type: 'run.resumed' });
    expect(view.status).toBe('running');
    view = applyLoomEvent(view, { seq: 9, at, type: 'run.retried' });
    expect(view.status).toBe('running');
    view = applyLoomEvent(view, { seq: 10, at, type: 'run.skipped', node: 'build' });
    expect(view.nodes['build']).toMatchObject({ state: 'skipped', output: undefined });
  });

  it('settles live nodes when the run finishes', () => {
    let view = emptyLoomRunView(graph);
    view = applyLoomEvent(view, { seq: 1, at, type: 'node.started', node: 'build' });
    view = applyLoomEvent(view, {
      seq: 2,
      at,
      type: 'approval.requested',
      request: { node: 'ask', message: 'ok?', options: ['y'] },
    });
    const done = applyLoomEvent(view, { seq: 3, at, type: 'run.finished', status: 'success' });
    expect(done.status).toBe('success');
    expect(done.nodes['build']?.state).toBe('ok');
    expect(done.nodes['ask']?.state).toBe('ok');
    expect(done.error).toBeUndefined();
    const odd = applyLoomEvent(view, {
      seq: 3,
      at,
      type: 'run.finished',
      status: 'bogus',
      error: {},
    });
    expect(odd.status).toBe('waiting');
    expect(odd.error).toEqual({ kind: 'error', message: '' });
    expect(odd.nodes['build']?.state).toBe('failed');
    const none = applyLoomEvent(view, { seq: 3, at, type: 'run.finished' });
    expect(none.status).toBe('waiting');
  });

  it('prefers the journal error when the run carries none', () => {
    const snapshot = parseLoomRunSnapshot({
      run: { ...run, status: 'failure' },
      events: [{ seq: 1, type: 'run.finished', status: 'failure', error: { message: 'j' } }],
    });
    expect(loomRunViewOf(snapshot as never).error).toEqual({ kind: 'error', message: 'j' });
    const owned = parseLoomRunSnapshot({
      run: { ...run, status: 'failure', error: { kind: 'k', message: 'r' } },
      events: [],
    });
    expect(loomRunViewOf(owned as never).error).toEqual({ kind: 'k', message: 'r' });
  });
});
