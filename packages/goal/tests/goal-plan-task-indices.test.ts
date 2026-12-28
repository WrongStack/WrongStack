import { expect, it } from 'vitest';
import { GoalPlanner } from '../src/goal-planner.js';
import { PhaseGraphBuilder } from '../src/phase-graph-builder.js';

async function edges(tasks: unknown[]) {
  const planner = new GoalPlanner({ goal: 'g', runOnce: async () => '' });
  const { phases } = planner.parse(JSON.stringify([{ name: 'P', tasks }]));
  const graph = await new PhaseGraphBuilder({ title: 't', phases }).build();
  const tasksGraph = [...graph.phases.values()][0]?.taskGraph;
  const title = (id: string) => tasksGraph?.nodes.get(id)?.title;
  return tasksGraph?.edges.map((edge) => `${title(edge.from)}->${title(edge.to)}`);
}

it('dependsOn indices still name the same task after an unusable one is dropped', async () => {
  const plan = [
    { title: ' ' },
    { title: 'Schema' },
    { title: 'API', dependsOn: [1] },
    { title: 'UI', dependsOn: [2, 0] },
  ];
  expect(await edges(plan)).toEqual(['Schema->API', 'API->UI']);
  expect(await edges(plan.slice(1).map(({ title }) => ({ title })))).toEqual([]);
});

it('a dependsOn title matches its task when only the spacing differs', async () => {
  expect(await edges([{ title: ' Schema ' }, { title: 'API', dependsOn: [' Schema '] }])).toEqual([
    'Schema->API',
  ]);
});

it('keeps an index that points past the list out of the graph', async () => {
  expect(await edges([{ title: 'A' }, { title: 'B', dependsOn: [7] }])).toEqual([]);
});
