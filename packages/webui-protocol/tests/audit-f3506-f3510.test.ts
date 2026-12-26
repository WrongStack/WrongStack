import { describe, expect, it } from 'vitest';
import { parseAgentWatchNotice } from '../src/agent-watch.js';
import { decodeProtocolMessage } from '../src/decoder.js';
import {
  applyLoomEvent,
  emptyLoomRunView,
  parseLoomRunAction,
  parseLoomRunEvent,
} from '../src/loom.js';

describe('Round 10 webui-protocol audit regressions (F3506-F3510)', () => {
  it('uses null-prototype maps and Object.hasOwn in loom run view folding (F3506)', () => {
    const base = emptyLoomRunView({ entry: 'a', nodes: [{ id: 'a', type: 'agent' }], edges: [] });
    const s = applyLoomEvent(base, {
      seq: 1,
      at: '',
      type: 'node.started',
      node: 'toString',
    }).nodes['toString'];
    const p = applyLoomEvent(base, { seq: 1, at: '', type: 'node.started', node: '__proto__' });
    expect(Object.getPrototypeOf(p.nodes)).toBeNull();
    expect(Number.isFinite(s?.attempt)).toBe(true);
  });

  it('rejects NaN/non-integer seq in parseLoomRunEvent and applyLoomEvent (F3507)', () => {
    expect(
      parseLoomRunEvent({ runId: 'r1', event: { seq: Number.NaN, at: '', type: 'node.started' } }),
    ).toBeNull();
    const base = emptyLoomRunView({ entry: 'a', nodes: [{ id: 'a', type: 'agent' }], edges: [] });
    const v5 = applyLoomEvent(base, { seq: 5, at: '', type: 'node.started', node: 'a' });
    const vNan = applyLoomEvent(v5, { seq: Number.NaN, at: '', type: 'node.started', node: 'a' });
    expect(vNan.seq).toBe(5);
  });

  it('avoids exponential DAG traversal in decodeProtocolMessage (F3508)', () => {
    let dag: Record<string, unknown> = { leaf: 1 };
    for (let i = 0; i < 20; i++) dag = { a: dag, b: dag };
    const t0 = performance.now();
    decodeProtocolMessage({ type: 'ping', payload: dag }, 'client');
    expect(performance.now() - t0).toBeLessThan(50);
  });

  it('accepts source "host" in parseAgentWatchNotice (F3509)', () => {
    const parsed = parseAgentWatchNotice({
      sessionId: 's1',
      source: 'host',
      handle: 'h1',
      title: 'Host notice',
      ts: 1000,
    });
    expect(parsed?.source).toBe('host');
  });

  it('rejects unknown action strings in parseLoomRunAction (F3510)', () => {
    expect(parseLoomRunAction({ action: 'delete_everything', runId: 'r1', ok: true })).toBeNull();
    expect(parseLoomRunAction({ action: 'pause', runId: 'r1', ok: true })?.action).toBe('pause');
  });
});
