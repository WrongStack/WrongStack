import { describe, expect, it } from 'vitest';
import { formatAgentWatchRemaining } from '../src/agent-watch.js';
import { applyLoomEvent, emptyLoomRunView } from '../src/loom.js';

describe('Wave 6 webui-protocol regressions (F1048, F1051)', () => {
  it('F1048: applyLoomEvent ignores non-finite costUsd instead of poisoning view.costUsd', () => {
    const graph = { nodes: [{ id: 'a' }, { id: 'b' }], edges: [] } as never;
    let v = emptyLoomRunView(graph);
    v = applyLoomEvent(v, {
      seq: 1,
      at: '',
      type: 'node.finished',
      node: 'a',
      result: { ok: true, usage: { costUsd: Number.NaN } },
    } as never);
    v = applyLoomEvent(v, {
      seq: 2,
      at: '',
      type: 'node.finished',
      node: 'b',
      result: { ok: true, usage: { costUsd: 0.25 } },
    } as never);
    expect(v.costUsd).toBeCloseTo(0.25);
  });

  it('F1051: formatAgentWatchRemaining returns 0s on non-finite timestamps', () => {
    expect(formatAgentWatchRemaining(Number.NaN, 1000)).toBe('0s');
    expect(formatAgentWatchRemaining(Number.POSITIVE_INFINITY, 1000)).toBe('0s');
  });
});
