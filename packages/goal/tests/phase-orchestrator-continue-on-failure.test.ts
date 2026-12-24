import { describe, expect, it, vi } from 'vitest';
import { PhaseGraphBuilder } from '../src/phase-graph-builder.js';
import { PhaseOrchestrator } from '../src/phase-orchestrator.js';

const phaseTemplate = (name: string) => ({
  name,
  description: '',
  priority: 'high' as const,
  estimateHours: 1,
  parallelizable: false,
  taskTemplates: [
    {
      title: `Task ${name}`,
      description: '',
      type: 'feature' as const,
      priority: 'high' as const,
      estimateHours: 1,
    },
  ],
});

describe('PhaseOrchestrator with stopOnFailure: false (F3401)', () => {
  it('fails the phase with the failed task, runs independent phases, and fails the graph', async () => {
    const graph = await new PhaseGraphBuilder({
      title: 'Continue on failure',
      phases: ['A', 'B', 'C'].map(phaseTemplate),
    }).build();
    const [a, b, c] = [...graph.phases.values()];
    // A and B are independent; C needs A.
    a!.dependsOn = [];
    b!.dependsOn = [];
    c!.dependsOn = [a!.id];
    a!.nextPhases = [c!.id];
    b!.nextPhases = [];
    graph.rootPhaseIds = [a!.id, b!.id];

    const ran: string[] = [];
    const completed: string[] = [];
    const emit = vi.fn();
    await new PhaseOrchestrator({
      graph,
      stopOnFailure: false,
      maxConcurrentPhases: 1,
      maxRetries: 0,
      events: { emit } as never,
      ctx: {
        executeTask: async (task) => {
          ran.push(task.title);
          if (task.title === 'Task A') throw new Error('A is broken');
        },
        onPhaseComplete: (phase) => {
          completed.push(phase.name);
        },
      },
    }).start();

    expect(ran).toEqual(['Task A', 'Task B']);
    expect(completed).toEqual(['B']);
    expect(a!.status).toBe('failed');
    expect(b!.status).toBe('completed');
    // C never ran, so it is still pending rather than failed.
    expect(c!.status).toBe('pending');
    expect(graph.failedPhaseIds).toEqual([a!.id]);
    const failed = emit.mock.calls.filter(([type]) => type === 'graph.failed');
    expect(failed).toHaveLength(1);
    expect(failed[0]![1]).toMatchObject({ failedPhaseId: a!.id, error: 'Phase "A" failed' });
    expect(emit.mock.calls.some(([type]) => type === 'graph.completed')).toBe(false);
  });
});
