import { expect, it } from 'vitest';
import { buildWiringGraph, pageRank } from '../src/graph-rank.js';

const graph = buildWiringGraph([{ fromId: 1, toId: 2, callType: 'call' }]);

it.each([
  [0.5, 1],
  [Number.NaN, 1],
  [0, Number.POSITIVE_INFINITY],
])('ignores invalid seed index or weight (%s, %s)', (node, weight) => {
  expect(pageRank(graph, { seeds: new Map([[node, weight]]) })).toEqual(pageRank(graph));
});

it('preserves relative seed weights when their sum overflows', () => {
  const rank = (scale: number) =>
    pageRank(graph, {
      seeds: new Map([
        [0, scale],
        [1, scale / 2],
      ]),
    });
  expect(rank(Number.MAX_VALUE)).toEqual(rank(1));
});
