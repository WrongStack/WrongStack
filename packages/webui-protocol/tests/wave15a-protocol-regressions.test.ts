import { describe, expect, it } from 'vitest';
import { decodeProtocolMessage } from '../src/decoder.js';
import { applyLoomEvent, emptyLoomRunView, parseLoomState } from '../src/loom.js';
import { parseLoomTriggers } from '../src/loom-library.js';

describe('Wave 15A webui-protocol regressions (F1241-F1243)', () => {
  it('F1241: rejects non-finite/negative costUsd, attempt, and child index in Loom parsing/folding', () => {
    const parsed = parseLoomState({
      available: true,
      runs: [{ runId: 'r1', pipelineId: 'p1', status: 'running', costUsd: Number.NaN }],
    });
    expect(parsed?.runs[0]?.costUsd).toBeUndefined();

    const base = emptyLoomRunView({ entry: 'a', nodes: [{ id: 'a', type: 'check' }], edges: [] });
    const v1 = applyLoomEvent(base, {
      seq: 1,
      at: '',
      type: 'node.started',
      node: 'a',
      attempt: Number.NaN,
    });
    expect(v1.nodes['a']?.attempt).toBe(1);

    const v2 = applyLoomEvent(v1, {
      seq: 2,
      at: '',
      type: 'node.child',
      node: 'a',
      index: Number.NaN,
      childRunId: 'c1',
    });
    expect(v2.nodes['a']?.children).toBeUndefined();
  });

  it('F1242: parseLoomTriggers rejects non-finite/negative trigger index and pid', () => {
    const parsed = parseLoomTriggers({
      serve: { running: true, pid: Number.NaN },
      pipelines: [
        {
          ref: 'user:p1',
          triggers: [
            { index: Number.NaN, kind: 'cron', summary: 'bad', armed: true },
            { index: -1, kind: 'cron', summary: 'neg', armed: true },
            { index: 0, kind: 'cron', summary: 'good', armed: true },
          ],
        },
      ],
    });
    expect(parsed?.serve.pid).toBeUndefined();
    expect(parsed?.pipelines[0]?.triggers).toHaveLength(1);
    expect(parsed?.pipelines[0]?.triggers[0]?.index).toBe(0);
  });

  it('F1243: decodeProtocolMessage does not bypass maxDepth via cyclic memoization', () => {
    let deep: Record<string, unknown> = { leaf: 1 };
    for (let i = 0; i < 29; i++) deep = { d: deep };
    const a: Record<string, unknown> = { b: null, deep };
    const b = { a };
    a['b'] = b;

    const decoded = decodeProtocolMessage(
      { type: 'ping', first: a, second: { wrap: b } },
      'client',
    );
    expect(decoded.ok).toBe(false);
    if (!decoded.ok) {
      expect(decoded.issue.code).toBe('too_deep');
    }
  });
});
