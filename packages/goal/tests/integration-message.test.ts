import { expect, it } from 'vitest';
import { integrationMessage, repairMessage } from '../src/integration-message.js';
import type { PhaseGraph, PhaseNode } from '../src/types.js';

const phase = (name: string, tasks: [title: string, status: string][]) =>
  ({
    name,
    taskGraph: { nodes: new Map(tasks.map(([title, status], i) => [`t${i}`, { title, status }])) },
  }) as unknown as PhaseNode;
const goal = (title: string) => ({ title }) as PhaseGraph;

it('names the phase, the goal and the finished tasks', () => {
  const work = phase('Build', [
    ['Add the export', 'completed'],
    ['Write docs', 'failed'],
    ['Cover\nthe export', 'completed'],
  ]);
  expect(integrationMessage(goal('CSV export'), work)).toBe(
    'Build: CSV export\n\n- Add the export\n- Cover the export',
  );
});

it('keeps the first line short and on one line', () => {
  const [subject, ...rest] = integrationMessage(
    goal(`Export\n${'all orders '.repeat(20)}`),
    phase('Build', []),
  ).split('\n');
  expect(rest).toEqual([]);
  expect(subject?.length).toBeLessThanOrEqual(72);
  expect(subject).toMatch(/^Build: Export all orders .*…$/);
  expect(repairMessage(goal('CSV export'))).toBe('Repair after the final check: CSV export');
});
