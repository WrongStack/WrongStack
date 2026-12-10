import type { LoomGraph } from '@wrongstack/webui-protocol';
import { describe, expect, it } from 'vitest';
import { layoutLoomGraph } from '../src/loom/loom-layout';

function graph(entry: string, ids: string[], edges: LoomGraph['edges']): LoomGraph {
  return { entry, nodes: ids.map((id) => ({ id, type: 'check' })), edges };
}

function positions(pipeline: LoomGraph, includeUnusedTerminals = false) {
  const { nodes, terminals } = layoutLoomGraph(pipeline, includeUnusedTerminals);
  return Object.fromEntries(
    [...nodes, ...terminals].map((node) => [node.id, { x: node.x, y: node.y }]),
  );
}

describe('Loom graph auto layout', () => {
  it('stacks a linear pipeline on one vertical line, with its terminal below', () => {
    const { read, review, done } = positions(
      graph(
        'read',
        ['review', 'done', 'read'],
        [
          { from: 'read', to: 'review' },
          { from: 'review', to: 'done' },
          { from: 'done', to: 'end.success' },
        ],
      ),
    );
    expect(read?.x).toBe(review?.x);
    expect(review?.x).toBe(done?.x);
    expect(review?.y).toBeGreaterThan(read?.y ?? Infinity);
    expect(done?.y).toBeGreaterThan(review?.y ?? Infinity);
  });

  it('centers a fork over its join and keeps loopbacks from changing forward ranks', () => {
    const pipeline = graph(
      'start',
      ['join', 'left', 'right', 'start'],
      [
        { from: 'start', to: 'left', when: 'inputs.review' },
        { from: 'start', to: 'right', when: 'else' },
        { from: 'right', to: 'join' },
        { from: 'left', to: 'join' },
        { from: 'start', to: 'join', when: 'inputs.fast' },
        { from: 'join', to: 'end.success' },
      ],
    );
    const arranged = positions(pipeline);
    const { start, left, right, join, 'end.success': terminal } = arranged;
    expect(left?.y).toBe(right?.y);
    expect(right?.x).toBeGreaterThan(left?.x ?? Infinity);
    expect((Number(left?.x) + Number(right?.x)) / 2).toBe(start?.x);
    expect(join?.x).toBe(start?.x);
    expect(join?.y).toBeGreaterThan(left?.y ?? Infinity);
    expect(terminal?.y).toBeGreaterThan(join?.y ?? Infinity);
    expect(
      positions({
        ...pipeline,
        edges: [...pipeline.edges, { from: 'join', to: 'start', loopMax: 3 }],
      }),
    ).toEqual(arranged);
  });

  it('keeps unplugged draft steps outside the active path and includes connectable editor outcomes', () => {
    const draft = graph(
      'start',
      ['unused', 'start', 'follower'],
      [{ from: 'unused', to: 'follower' }],
    );
    const {
      start,
      unused,
      follower,
      'end.success': success,
      'end.failure': failure,
    } = positions(draft, true);
    expect(success?.y).toBeGreaterThan(start?.y ?? Infinity);
    expect(failure?.y).toBe(success?.y);
    expect(unused?.y).toBeGreaterThan(success?.y ?? Infinity);
    expect(follower?.y).toBeGreaterThan(unused?.y ?? Infinity);
    expect(layoutLoomGraph(draft).terminals).toEqual([]);
  });

  it('still places every declared step once in incomplete drafts with dangling edges and unmarked cycles', () => {
    const draft = graph(
      'missing',
      ['start', 'next', 'isolated'],
      [
        { from: 'start', to: 'next' },
        { from: 'next', to: 'start' },
        { from: 'next', to: 'ghost' },
        { from: 'ghost', to: 'end.failure' },
      ],
    );
    const layout = layoutLoomGraph(draft);
    expect(layout.nodes.map(({ id }) => id).sort()).toEqual(['isolated', 'next', 'start']);
    expect(new Set(layout.nodes.map(({ x, y }) => `${x},${y}`)).size).toBe(3);
    expect(layout.terminals).toEqual([]);
    expect(layoutLoomGraph(draft)).toEqual(layout);
    expect(layoutLoomGraph(graph('', [], []))).toEqual({ nodes: [], terminals: [] });
  });
});
