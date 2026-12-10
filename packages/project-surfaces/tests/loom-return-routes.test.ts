import type { Edge, Node } from '@xyflow/react';
import { describe, expect, it } from 'vitest';
import { routeLoomEdges } from '../src/loom/loom-flow';

const nodes: Node[] = ['start', 'review', 'publish', 'archive', 'finish'].map((id, i) => ({
  id,
  position: { x: 0, y: i * 136 },
  data: {},
}));

function route(id: string, source: string, target: string): Edge {
  return { id, source, target };
}

function lane(edge: Edge | undefined): number {
  const value = edge?.data?.['laneX'];
  if (typeof value !== 'number') throw new Error(`Missing return lane for ${edge?.id}`);
  return value;
}

const forward = route('forward', 'start', 'review');

describe('Loom return-route spacing', () => {
  it('separates nested and parallel returns, including a self-loop, without changing forward links', () => {
    const routes = [
      route('long', 'publish', 'start'),
      route('inner', 'review', 'start'),
      route('alternate', 'publish', 'start'),
      route('self', 'review', 'review'),
      forward,
    ];
    const arranged = routeLoomEdges(nodes, routes);
    const [long, inner, alternate, self, next] = arranged.edges;
    const lanes = [long, inner, alternate, self].map(lane).sort((a, b) => a - b);
    expect(lanes[0]).toBeGreaterThan(208);
    for (const [i, x] of lanes.entries()) {
      if (i > 0) expect(x - (lanes[i - 1] ?? x)).toBeGreaterThan(20);
    }
    expect(next).toBe(forward);
    expect(arranged.edges.map((edge) => edge.id)).toEqual(routes.map((edge) => edge.id));
    expect(routeLoomEdges(nodes, routes)).toEqual(arranged);
  });

  it('reuses space when spans are disjoint and leaves a graph with no returns unchanged', () => {
    const { edges } = routeLoomEdges(nodes, [
      route('upper', 'review', 'start'),
      route('lower', 'finish', 'archive'),
    ]);
    expect(lane(edges[0])).toBe(lane(edges[1]));
    expect(routeLoomEdges(nodes, [forward]).edges).toEqual([forward]);
    expect(routeLoomEdges([], []).edges).toEqual([]);
  });
});
