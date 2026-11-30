import { type PhaseGraph, PhaseGraphBuilder, prepareGoalGraphForResume } from '@wrongstack/goal';
import { describe, expect, it, vi } from 'vitest';
import type { WebSocket } from 'ws';
import type {
  GoalWSMessage,
  GoalWsHandlerInternals,
} from '../src/server/goal-ws-handler-internals.js';
import { dispatchGoalMessage } from '../src/server/goal-ws-message-dispatch.js';

/**
 * Retrying a task on a finished board reopens the graph (the phase goes back to
 * pending, `completedAt` and the terminal run state are cleared), but the host
 * kept reporting the run as `completed`. The WebUI offers Resume only for a
 * stopped or failed run and `/goal resume` skips a completed one, so the
 * requeued task could never run.
 */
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

async function finishedGraph(names: string[]): Promise<PhaseGraph> {
  const graph = await new PhaseGraphBuilder({
    title: 'Finished',
    phases: names.map(phase),
  }).build();
  graph.worktrees = false;
  graph.startedAt = 1;
  for (const p of graph.phases.values()) {
    p.status = 'completed';
    for (const task of p.taskGraph.nodes.values()) task.status = 'completed';
    graph.completedPhaseIds.push(p.id);
  }
  return graph;
}

function taskOf(graph: PhaseGraph, index: number): string {
  return [...[...graph.phases.values()][index]!.taskGraph.nodes.keys()][0]!;
}

async function retry(graph: PhaseGraph, runStatus: string, taskId: string) {
  const host = {
    graph,
    orchestrator: null,
    runStatus,
    statusAtBroadcast: undefined as string | undefined,
    afterBoardMutation: vi.fn(() => {
      host.statusAtBroadcast = host.runStatus;
    }),
  };
  await dispatchGoalMessage(
    host as unknown as GoalWsHandlerInternals,
    {} as WebSocket,
    { type: 'goal.retryTask', payload: { taskId } } as GoalWSMessage,
  );
  expect(host.afterBoardMutation).toHaveBeenCalledOnce();
  return host;
}

describe('goal.retryTask on a finished board', () => {
  it('reports a reopened completed Goal as stopped, so it can be resumed', async () => {
    const graph = await finishedGraph(['Build']);
    graph.runState = 'completed';
    graph.completedAt = 2;

    const host = await retry(graph, 'completed', taskOf(graph, 0));

    expect(graph.completedAt).toBeUndefined();
    await expect(prepareGoalGraphForResume(structuredClone(graph))).resolves.toBeUndefined();
    expect(host.runStatus).toBe('stopped');
    expect(host.statusAtBroadcast).toBe('stopped');
  });

  it('reports a failed Goal whose only failure was retried as stopped', async () => {
    const graph = await finishedGraph(['Build']);
    const built = [...graph.phases.values()][0]!;
    built.status = 'failed';
    [...built.taskGraph.nodes.values()][0]!.status = 'failed';
    graph.completedPhaseIds = [];
    graph.failedPhaseIds = [built.id];
    graph.runState = 'failed';

    const host = await retry(graph, 'failed', taskOf(graph, 0));

    expect(host.runStatus).toBe('stopped');
  });

  it('keeps a Goal failed while another phase is still failed', async () => {
    const graph = await finishedGraph(['Build', 'Test']);
    const test = [...graph.phases.values()][1]!;
    test.status = 'failed';
    graph.completedPhaseIds = graph.completedPhaseIds.filter((id) => id !== test.id);
    graph.failedPhaseIds = [test.id];
    graph.runState = 'failed';

    const host = await retry(graph, 'failed', taskOf(graph, 0));

    expect(host.runStatus).toBe('failed');
  });

  it('leaves a live run status alone', async () => {
    const graph = await finishedGraph(['Build']);
    graph.runState = 'running';

    const host = await retry(graph, 'running', taskOf(graph, 0));

    expect(host.runStatus).toBe('running');
  });
});
