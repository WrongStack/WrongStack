import { describe, expect, it } from 'vitest';
import { PhaseGraphBuilder, PhaseOrchestrator } from '../src/index.js';

const phase = (name: string) => ({
  name,
  description: '',
  priority: 'high' as const,
  estimateHours: 1,
  parallelizable: false,
  taskTemplates: [
    {
      title: name,
      description: '',
      type: 'chore' as const,
      priority: 'high' as const,
      estimateHours: 1,
    },
  ],
});

describe('moveTask on a task a worker is executing', () => {
  it('refuses the move and leaves both phases untouched', async () => {
    const graph = await new PhaseGraphBuilder({
      title: 'Move',
      phases: [phase('Alpha'), phase('Beta')],
    }).build();
    const [alpha, beta] = [...graph.phases.values()];
    const task = [...alpha!.taskGraph.nodes.values()][0]!;
    task.status = 'in_progress';
    const orch = new PhaseOrchestrator({ graph, ctx: { executeTask: async () => {} } });

    expect(orch.moveTask(task.id, beta!.id)).toBe(false);
    expect(alpha!.taskGraph.nodes.get(task.id)).toBe(task);
    expect(beta!.taskGraph.nodes.has(task.id)).toBe(false);

    task.status = 'pending';
    expect(orch.moveTask(task.id, beta!.id)).toBe(true);
    expect(beta!.taskGraph.nodes.get(task.id)).toBe(task);
  });
});
