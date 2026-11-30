import { type PhaseGraph, PhaseGraphBuilder, prepareGoalGraphForResume } from '@wrongstack/goal';
import { describe, expect, it, vi } from 'vitest';
import type { WebSocket } from 'ws';
import type {
  GoalWSMessage,
  GoalWsHandlerInternals,
} from '../src/server/goal-ws-handler-internals.js';
import { dispatchGoalMessage } from '../src/server/goal-ws-message-dispatch.js';

/**
 * `goal.load` must not read "every phase finished" as a completed Goal. The
 * Goal completes only after its final verification sets `completedAt`; the
 * WebUI hides Resume for a completed board, so a run stopped before that gate
 * would otherwise be stranded.
 */
async function phasesFinishedGraph(): Promise<PhaseGraph> {
  const graph = await new PhaseGraphBuilder({
    title: 'Stopped before final gate',
    phases: [
      {
        name: 'Build',
        description: '',
        priority: 'high',
        estimateHours: 1,
        parallelizable: false,
        taskTemplates: [
          { title: 'Build', description: '', type: 'chore', priority: 'high', estimateHours: 1 },
        ],
      },
    ],
  }).build();
  graph.worktrees = false;
  const phase = [...graph.phases.values()][0]!;
  phase.status = 'completed';
  [...phase.taskGraph.nodes.values()][0]!.status = 'completed';
  graph.completedPhaseIds = [phase.id];
  return graph;
}

async function load(graph: PhaseGraph): Promise<string> {
  const host = {
    startInFlight: false,
    runPromise: null,
    runStatus: 'idle',
    graph: null,
    orchestrator: null,
    store: { load: vi.fn(async () => graph) },
    broadcast: vi.fn(),
    buildState: vi.fn(() => ({})),
    handleResumeGraph: vi.fn(async () => undefined),
  };
  await dispatchGoalMessage(
    host as unknown as GoalWsHandlerInternals,
    {} as WebSocket,
    { type: 'goal.load', payload: { graphId: graph.id } } as GoalWSMessage,
  );
  expect(host.graph).toBe(graph);
  return host.runStatus;
}

describe('goal.load run status', () => {
  it('loads a run stopped before its final verification as stopped, so it can resume', async () => {
    const graph = await phasesFinishedGraph();
    graph.runState = 'stopped';
    // The shared resume preflight accepts this board: only the final gate remains.
    await expect(prepareGoalGraphForResume(structuredClone(graph))).resolves.toBeUndefined();

    expect(await load(graph)).toBe('stopped');
  });

  it('loads a Goal whose planning failed (no phases) as failed', async () => {
    const graph = await new PhaseGraphBuilder({ title: 'Plan failed', phases: [] }).build();
    graph.runState = 'failed';
    graph.runError = 'Planning failed: boom';

    expect(await load(graph)).toBe('failed');
  });

  it('loads a Goal that reached completion as completed', async () => {
    const graph = await phasesFinishedGraph();
    graph.runState = 'completed';
    graph.completedAt = Date.now();

    expect(await load(graph)).toBe('completed');
  });

  it('loads a Goal whose final verification failed as failed', async () => {
    const graph = await phasesFinishedGraph();
    graph.runState = 'failed';
    graph.finalVerification = { status: 'failed', checkedAt: 1, error: 'tests red' };

    expect(await load(graph)).toBe('failed');
  });
});
