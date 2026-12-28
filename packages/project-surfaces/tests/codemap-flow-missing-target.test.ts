import { describe, expect, it } from 'vitest';
import { sliceCanvasExecutionFlow } from '../src/atlas/codemap-analysis';
import type { CodeMapGraphResponse } from '../src/atlas/codemap-graph-types';

const edge = (source: string, target: string, weight: number) => ({ source, target, weight });
const flow = (edges: ReturnType<typeof edge>[]) =>
  sliceCanvasExecutionFlow(
    {
      nodes: ['a', 'b', 'c'].map((id) => ({ id, label: id })),
      edges,
    } as unknown as CodeMapGraphResponse,
    'a',
  )?.nodes.map((node) => node.id) ?? null;

describe('sliceCanvasExecutionFlow with edges that leave the shown graph', () => {
  it('follows the strongest edge to a node that is shown', () => {
    expect(flow([edge('a', 'hidden', 9), edge('a', 'b', 2), edge('b', 'c', 1)])).toEqual([
      'a',
      'b',
      'c',
    ]);
  });

  it('has no flow when every edge leaves the graph', () => {
    expect(flow([edge('a', 'hidden', 9)])).toBeNull();
  });
});
