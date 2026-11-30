import { type PhaseGraph, PhaseGraphBuilder } from '@wrongstack/goal';
import { describe, expect, it, vi } from 'vitest';
import type { WebSocket } from 'ws';
import type {
  GoalWSMessage,
  GoalWsHandlerInternals,
} from '../src/server/goal-ws-handler-internals.js';
import { dispatchGoalMessage } from '../src/server/goal-ws-message-dispatch.js';

/**
 * A stopped run, a `goal.load`ed board and a Goal reopened after a restart all
 * keep their board (`host.graph`) without a live orchestrator. Retry and task
 * status already edit such a board; moving, adding and assigning tasks were
 * dropped without a word, so a drag snapped back and a new task vanished.
 */
const phase = (name: string) => ({
  name,
  description: '',
  priority: 'high' as const,
  estimateHours: 1,
  parallelizable: false,
  taskTemplates: [
    {
      title: `${name} task`,
      description: '',
      type: 'chore' as const,
      priority: 'high' as const,
      estimateHours: 1,
    },
  ],
});

async function stoppedBoard(): Promise<PhaseGraph> {
  const graph = await new PhaseGraphBuilder({
    title: 'Stopped',
    phases: [phase('Build'), phase('Test')],
  }).build();
  graph.worktrees = false;
  graph.startedAt = 1;
  graph.runState = 'stopped';
  return graph;
}

const phases = (graph: PhaseGraph) => [...graph.phases.values()];
const firstTask = (graph: PhaseGraph, index: number) =>
  [...phases(graph)[index]!.taskGraph.nodes.values()][0]!;

async function completedBoard(): Promise<PhaseGraph> {
  const graph = await stoppedBoard();
  for (const p of phases(graph)) {
    p.status = 'completed';
    for (const task of p.taskGraph.nodes.values()) task.status = 'completed';
    graph.completedPhaseIds.push(p.id);
  }
  graph.runState = 'completed';
  graph.completedAt = 2;
  return graph;
}

async function send(graph: PhaseGraph, msg: GoalWSMessage, runStatus = 'stopped') {
  const host = { graph, orchestrator: null, runStatus, afterBoardMutation: vi.fn() };
  await dispatchGoalMessage(host as unknown as GoalWsHandlerInternals, {} as WebSocket, msg);
  return host;
}

describe('board edits on a Goal without a live run', () => {
  it('moves a task to another phase', async () => {
    const graph = await stoppedBoard();
    const task = firstTask(graph, 0);
    const [build, test] = phases(graph);

    const host = await send(graph, {
      type: 'goal.moveTask',
      payload: { taskId: task.id, toPhaseId: test!.id },
    } as GoalWSMessage);

    expect(build!.taskGraph.nodes.has(task.id)).toBe(false);
    expect(test!.taskGraph.nodes.get(task.id)).toBe(task);
    expect(host.afterBoardMutation).toHaveBeenCalledOnce();
  });

  it('adds a task to a phase', async () => {
    const graph = await stoppedBoard();
    const build = phases(graph)[0]!;

    const host = await send(graph, {
      type: 'goal.addTask',
      payload: { phaseId: build.id, title: '  Write docs  ' },
    } as GoalWSMessage);

    const titles = [...build.taskGraph.nodes.values()].map((t) => t.title);
    expect(titles).toEqual(['Build task', 'Write docs']);
    expect(host.afterBoardMutation).toHaveBeenCalledOnce();
  });

  it('assigns a task to an agent', async () => {
    const graph = await stoppedBoard();
    const task = firstTask(graph, 1);

    const host = await send(graph, {
      type: 'goal.assignTask',
      payload: { taskId: task.id, agentName: 'curie' },
    } as GoalWSMessage);

    expect(firstTask(graph, 1).assignee).toBe('curie');
    expect(host.afterBoardMutation).toHaveBeenCalledOnce();
  });

  it('reports a completed Goal that gained a task as stopped, so it can be resumed', async () => {
    const graph = await completedBoard();
    const build = phases(graph)[0]!;

    const host = await send(
      graph,
      { type: 'goal.addTask', payload: { phaseId: build.id, title: 'Follow-up' } } as GoalWSMessage,
      'completed',
    );

    expect(build.status).toBe('pending');
    expect(graph.completedAt).toBeUndefined();
    expect(host.runStatus).toBe('stopped');
  });

  it('keeps a completed Goal completed when only an assignee changes', async () => {
    const graph = await completedBoard();

    const host = await send(
      graph,
      {
        type: 'goal.assignTask',
        payload: { taskId: firstTask(graph, 0).id, agentName: 'curie' },
      } as GoalWSMessage,
      'completed',
    );

    expect(host.afterBoardMutation).toHaveBeenCalledOnce();
    expect(host.runStatus).toBe('completed');
  });

  it('still ignores an edit that names an unknown phase or task', async () => {
    const graph = await stoppedBoard();
    const before = JSON.stringify(phases(graph).map((p) => [...p.taskGraph.nodes.keys()]));

    const moved = await send(graph, {
      type: 'goal.moveTask',
      payload: { taskId: firstTask(graph, 0).id, toPhaseId: 'no-such-phase' },
    } as GoalWSMessage);
    const added = await send(graph, {
      type: 'goal.addTask',
      payload: { phaseId: 'no-such-phase', title: 'x' },
    } as GoalWSMessage);
    const assigned = await send(graph, {
      type: 'goal.assignTask',
      payload: { taskId: 'no-such-task', agentName: 'curie' },
    } as GoalWSMessage);

    expect(JSON.stringify(phases(graph).map((p) => [...p.taskGraph.nodes.keys()]))).toBe(before);
    expect(moved.afterBoardMutation).not.toHaveBeenCalled();
    expect(added.afterBoardMutation).not.toHaveBeenCalled();
    expect(assigned.afterBoardMutation).not.toHaveBeenCalled();
  });

  it('ignores edits while there is no board at all', async () => {
    const host = {
      graph: null,
      orchestrator: null,
      runStatus: 'idle',
      afterBoardMutation: vi.fn(),
    };
    for (const msg of [
      { type: 'goal.moveTask', payload: { taskId: 't1', toPhaseId: 'p2' } },
      { type: 'goal.addTask', payload: { phaseId: 'p1', title: 'x' } },
      { type: 'goal.assignTask', payload: { taskId: 't1', agentName: 'curie' } },
    ]) {
      await dispatchGoalMessage(
        host as unknown as GoalWsHandlerInternals,
        {} as WebSocket,
        msg as GoalWSMessage,
      );
    }
    expect(host.afterBoardMutation).not.toHaveBeenCalled();
  });
});
