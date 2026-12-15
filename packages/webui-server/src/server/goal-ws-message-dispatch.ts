import { PhaseOrchestrator, summarizeGoal } from '@wrongstack/goal';
import type { WebSocket } from 'ws';
import { sourceBoard } from './goal-ws-handler-internals.js';
import { setGoalRunState } from './goal-run-state-sync.js';
import type { GoalWSMessage, GoalWsHandlerInternals } from './goal-ws-handler-internals.js';

/**
 * Per-Goal message dispatch for `GoalWebSocketHandler`: runs one `goal.*`
 * control message against the handler that owns the Goal (after the
 * multi-Goal router has resolved which handler that is).
 */
export async function dispatchGoalMessage(
  host: GoalWsHandlerInternals,
  ws: WebSocket,
  msg: GoalWSMessage,
): Promise<void> {
  switch (msg.type) {
    case 'goal.assess':
      await host.handleAssess(ws, msg.payload);
      break;
    case 'goal.start':
      await host.handleStart({ ...msg.payload, sourceBoardId: msg[sourceBoard] });
      break;
    case 'goal.pause':
      // A finished run keeps `host.orchestrator`; the lifecycle table refuses
      // completed/failed -> paused, so a late pause no longer rewrites the
      // finished Goal as paused.
      // A refused pause answers with the authoritative state only — announcing
      // `goal.paused` for a finished run made clients flash "paused".
      if (host.orchestrator && host.graph) {
        if (setGoalRunState(host, host.graph, 'paused')) {
          host.orchestrator.pause();
          host.persistDetached(host.graph);
          host.broadcast({ type: 'goal.paused', payload: {} });
        }
        host.broadcastState();
        break;
      }
      host.broadcast({ type: 'goal.paused', payload: {} });
      if (host.orchestrator) host.broadcastState();
      break;
    case 'goal.resume':
      if (
        host.orchestrator &&
        host.runStatus === 'paused' &&
        host.graph &&
        setGoalRunState(host, host.graph, 'running')
      ) {
        host.orchestrator.resume();
        host.persistDetached(host.graph);
        host.broadcast({ type: 'goal.resumed', payload: {} });
        host.broadcastState();
      } else {
        const graphId =
          typeof msg.payload?.graphId === 'string' ? msg.payload.graphId : host.graph?.id;
        // An optional `budget` replaces the saved one, e.g. to continue past a budget stop.
        if (graphId) await host.handleResumeGraph(graphId, msg.payload?.budget);
        else
          host.broadcast({
            type: 'goal.error',
            payload: { message: 'No saved Goal to resume.' },
          });
      }
      break;
    case 'goal.stop':
      await host.handleStop();
      break;
    case 'goal.clear':
      await host.handleClear();
      break;
    case 'goal.revert':
      await host.handleRevert();
      break;
    case 'goal.status':
      host.broadcastState();
      break;
    case 'goal.selectPhase': {
      const phaseId = msg.payload?.phaseId as string;
      if (phaseId && host.graph) {
        host.broadcastState(phaseId);
      }
      break;
    }
    case 'goal.taskStatus': {
      // Coerce instead of destructuring `msg.payload` directly: a payload-less
      // frame must reach the handler's own validation/error framing (undefined
      // fields → "Invalid task status" error frame, no mutation) rather than
      // dying in a TypeError that the dispatch layer reports only as a
      // generic `message_handler_failed` log.
      const { taskId, status } = (msg.payload ?? {}) as { taskId: string; status: string };
      await handleTaskStatusChange(host, taskId, status);
      break;
    }
    case 'goal.moveTask': {
      const { taskId, toPhaseId } = (msg.payload ?? {}) as { taskId: string; toPhaseId: string };
      if (boardEditor(host)?.moveTask(taskId, toPhaseId)) await afterBoardEdit(host);
      break;
    }
    case 'goal.assignTask': {
      const { taskId, agentId, agentName } = (msg.payload ?? {}) as {
        taskId: string;
        agentId?: string;
        agentName?: string;
      };
      if (boardEditor(host)?.setTaskAssignee(taskId, agentId, agentName))
        await afterBoardEdit(host);
      break;
    }
    case 'goal.addTask': {
      const { phaseId, title, description, type, priority } = (msg.payload ?? {}) as {
        phaseId: string;
        title: string;
        description?: string;
        type?: import('@wrongstack/contracts/types').TaskNode['type'];
        priority?: import('@wrongstack/contracts/types').TaskNode['priority'];
      };
      if (
        typeof title === 'string' &&
        title.trim() &&
        boardEditor(host)?.addTask(phaseId, { title: title.trim(), description, type, priority })
      ) {
        await afterBoardEdit(host);
      }
      break;
    }
    case 'goal.retryTask':
    case 'goal.runTask': {
      const { taskId } = (msg.payload ?? {}) as { taskId: string };
      if (boardEditor(host)?.requeueTask(taskId)) await afterBoardEdit(host);
      break;
    }
    case 'goal.save': {
      if (host.graph) {
        await host.persistence.save(host.graph);
        host.broadcast({ type: 'goal.saved', payload: { graphId: host.graph.id } });
      }
      break;
    }
    case 'goal.list': {
      const graphs = await host.store.list();
      host.broadcast({ type: 'goal.list', payload: { graphs } });
      break;
    }
    case 'goal.load':
      await handleLoad(host, msg);
      break;
  }
}

/**
 * The orchestrator that edits the board: the live run's, or — for a stopped,
 * loaded or restart-reopened Goal, which keeps its board without one — a
 * detached editor over the same graph. Every board edit goes through here;
 * gating move/add/assign on the live orchestrator dropped them silently.
 */
function boardEditor(host: GoalWsHandlerInternals): PhaseOrchestrator | null {
  if (host.orchestrator) return host.orchestrator;
  return host.graph
    ? new PhaseOrchestrator({ graph: host.graph, ctx: { executeTask: async () => {} } })
    : null;
}

async function afterBoardEdit(host: GoalWsHandlerInternals): Promise<void> {
  // Requeuing, adding or moving in pending work reopens a finished board
  // (phase pending, completedAt and the terminal run state cleared). Kept as
  // `completed`, the host hid Resume and `/goal resume` skipped it, so the
  // reopened work could never run.
  if (host.graph && (host.runStatus === 'completed' || host.runStatus === 'failed')) {
    const status = summarizeGoal(host.graph).status;
    host.runStatus = status === 'pending' || status === 'planning' ? 'stopped' : status;
  }
  await host.afterBoardMutation();
}

async function handleLoad(host: GoalWsHandlerInternals, msg: GoalWSMessage): Promise<void> {
  if (
    host.startInFlight ||
    host.runPromise ||
    host.runStatus === 'running' ||
    host.runStatus === 'paused'
  ) {
    host.broadcast({
      type: 'goal.error',
      payload: { message: 'Stop the active Goal run before loading another board.' },
    });
    return;
  }
  let graphId = msg.payload?.graphId as string | undefined;
  if (!graphId) {
    const query = typeof msg.payload?.query === 'string' ? msg.payload.query.trim() : '';
    const graphs = await host.store.list();
    graphId = query
      ? graphs.find((entry) => entry.title.toLowerCase().includes(query.toLowerCase()))?.id
      : graphs[0]?.id;
    if (!graphId) {
      host.broadcast({
        type: 'goal.error',
        payload: { message: query ? `No saved Goal matches "${query}".` : 'No saved Goals.' },
      });
      return;
    }
  }
  if (graphId) {
    const graph = await host.store.load(graphId);
    if (graph) {
      host.orchestrator = null;
      host.graph = graph;
      // Same verdict as the multi-Goal router: finished phases are progress,
      // not completion. Reading "all phases done" (or a phase-less, planning-
      // failed graph) as completed hid Resume for a run stopped before its
      // final verification and showed a failed plan as done.
      const status = summarizeGoal(graph).status;
      host.runStatus = status === 'pending' || status === 'planning' ? 'stopped' : status;
      host.broadcast({ type: 'goal.state', payload: host.buildState() });
      if (msg.payload?.resume === true) await host.handleResumeGraph(graph.id);
    } else {
      host.broadcast({
        type: 'goal.error',
        payload: { message: `Graph not found: ${graphId}` },
      });
    }
  }
}

async function handleTaskStatusChange(
  host: GoalWsHandlerInternals,
  taskId: string,
  status: string,
): Promise<void> {
  if (!host.graph) return;
  const allowed = ['pending', 'blocked', 'failed', 'review', 'completed'] as const;
  const target = allowed.find((value) => value === status);
  if (!target) {
    host.broadcast({
      type: 'goal.error',
      payload: { message: `Invalid task status: ${status}` },
    });
    return;
  }

  if (!boardEditor(host)?.changeTaskStatus(taskId, target)) {
    host.broadcast({
      type: 'goal.error',
      payload: { controlOnly: true, message: 'Task not found or owned by a worker.' },
    });
    return;
  }
  await afterBoardEdit(host);
}
