import { toErrorMessage } from '@wrongstack/core/utils';
import { summarizeGoal } from '@wrongstack/goal';
import type { WebSocket } from 'ws';
import { sendGoalFrame } from './goal-ws-handler-broadcast.js';
import type { GoalWSMessage, GoalWsHandlerInternals } from './goal-ws-handler-internals.js';

/** Serializes concurrent cold-load initialization per `(host.goals, goalId)`. */
const pendingGoalInits = new WeakMap<object, Map<string, Promise<void>>>();

function getPendingMap(goals: object): Map<string, Promise<void>> {
  let map = pendingGoalInits.get(goals);
  if (!map) {
    map = new Map();
    pendingGoalInits.set(goals, map);
  }
  return map;
}

/**
 * Multi-Goal routing for the root (catalog) `GoalWebSocketHandler`: resolves
 * the Goal a message targets (explicit `goalId` or the socket's selection),
 * lazily creates/loads its per-Goal handler, enforces the ownership and
 * concurrency guards, and forwards the message. Returns `true` when the
 * message was routed (or rejected) here, `false` when the root handler
 * should dispatch it itself.
 */
export async function routeToSelectedGoal(
  host: GoalWsHandlerInternals,
  ws: WebSocket,
  msg: GoalWSMessage,
  createGoal: (goalId: string) => GoalWsHandlerInternals,
): Promise<boolean> {
  for (const key of ['goalId', 'graphId'] as const) {
    const value = msg.payload?.[key];
    if (value !== undefined && (typeof value !== 'string' || !value.trim()))
      throw new Error('Invalid Goal id.');
  }
  const requestedId = typeof msg.payload?.goalId === 'string' ? msg.payload.goalId : undefined;
  const graphId = typeof msg.payload?.graphId === 'string' ? msg.payload.graphId : undefined;
  if (requestedId && graphId && requestedId !== graphId) throw new Error('Conflicting Goal ids.');
  let selectedId = requestedId ?? graphId;
  if (msg.type === 'goal.load' && !selectedId) {
    const query = typeof msg.payload?.query === 'string' ? msg.payload.query.trim() : '';
    const entries = await host.store.list();
    selectedId = (
      entries.find((g) => g.id === query) ??
      entries.find((g) => g.title.toLowerCase().includes(query.toLowerCase()))
    )?.id;
    if (!selectedId) {
      host.broadcast({
        type: 'goal.error',
        payload: { message: query ? 'No saved Goal matches ' + query + '.' : 'No saved Goals.' },
      });
      return true;
    }
  }
  selectedId ??= msg.type === 'goal.start' ? undefined : host.selections.get(ws);
  if (msg.type === 'goal.load' && selectedId)
    msg = { ...msg, payload: { ...msg.payload, graphId: selectedId } };
  if (!selectedId || msg.type === 'goal.assess') return false;
  if (!/^[a-zA-Z0-9_-]{1,200}$/.test(selectedId)) throw new Error('Invalid Goal id.');
  const targetId = selectedId;
  const pendingMap = getPendingMap(host.goals);
  while (pendingMap.has(targetId)) {
    await pendingMap.get(targetId)?.catch(() => undefined);
  }
  let goal = host.goals.get(targetId);
  let requestGeneration = goal?.stopGeneration ?? 0;
  if (!goal) {
    if (host.goals.size >= 64) {
      const unused = [...host.goals].find(([, entry]) => !entry.startInFlight && !entry.runPromise);
      if (unused) {
        unused[1].dispose();
        host.goals.delete(unused[0]);
      }
    }
    if (msg.type === 'goal.start' && !host.taskAgentFactory)
      throw new Error('Concurrent Goals require isolated worker agents.');
    const live = [...host.goals.values()].filter(
      (entry) => entry.startInFlight || entry.runPromise || !entry.graph,
    );
    if (msg.type === 'goal.start' && live.length >= 8)
      throw new Error(
        'Eight Goals are already active in this server. Stop one before starting another.',
      );
    goal = createGoal(selectedId);
    host.goals.set(selectedId, goal);
    requestGeneration = goal.stopGeneration;
    let releaseInit!: () => void;
    const initDone = new Promise<void>((resolve) => {
      releaseInit = resolve;
    });
    pendingMap.set(targetId, initDone);
    try {
      if (msg.type !== 'goal.start') {
        // An unloadable id must not stay registered: a graph-less entry counts
        // as a live Goal in the concurrency guard above.
        const graph = await host.store.load(selectedId).catch((err: unknown) => {
          host.goals.delete(targetId);
          goal?.dispose();
          throw err;
        });
        if (!graph) {
          host.goals.delete(targetId);
          goal.dispose();
          if (msg.type === 'goal.load') {
            host.broadcast({
              type: 'goal.error',
              payload: { message: 'Graph not found: ' + targetId },
            });
            return true;
          }
          throw new Error('Goal not found: ' + targetId);
        }
        goal.graph = graph;
        const status = summarizeGoal(graph).status;
        goal.runStatus = status === 'planning' || status === 'pending' ? 'stopped' : status;
      } else if (
        await host.store.load(selectedId).catch((err: unknown) => {
          host.goals.delete(targetId);
          goal?.dispose();
          throw err;
        })
      ) {
        host.goals.delete(targetId);
        goal.dispose();
        throw new Error('This Goal id already exists. Resume it or start a new id.');
      }
    } finally {
      if (pendingMap.get(targetId) === initDone) pendingMap.delete(targetId);
      releaseInit();
    }
  }
  if (msg.type === 'goal.start' && goal.stopGeneration !== requestGeneration) {
    goal.broadcast({ type: 'goal.stopped', payload: {} });
    return true;
  }
  const previous = host.selections.get(ws);
  if (previous && previous !== selectedId) {
    const old = host.goals.get(previous);
    if (old)
      for (const client of old.clients)
        if (client.ws === ws) {
          client.cleanup();
          old.clients.delete(client);
        }
  }
  host.selections.set(ws, selectedId);
  const requester = [...host.clients].find((client) => client.ws === ws);
  if (msg.type === 'goal.load' && requester)
    sendGoalFrame(selectedId, requester, {
      type: 'goal.state',
      payload: { ...goal.buildState(), selected: true },
    });
  goal.addClient(ws);
  if (msg.type === 'goal.start' && goal.graph) {
    goal.broadcast({
      type: 'goal.error',
      payload: {
        message: 'This Goal already exists. Resume it or start a new id.',
        controlOnly: true,
      },
    });
    return true;
  }
  if (
    goal.graph &&
    !goal.releaseRunLease &&
    ['goal.status', 'goal.selectPhase'].includes(msg.type)
  ) {
    const latest = await host.store.load(selectedId);
    if (latest) goal.graph = latest;
    const owner = await host.store.goalRunOwner(goal.graph);
    goal.readOnly = Boolean(owner);
    const status = summarizeGoal(goal.graph, owner).status;
    goal.runStatus = status === 'pending' || status === 'planning' ? 'stopped' : status;
  }
  if (
    goal.graph &&
    !goal.releaseRunLease &&
    !['goal.status', 'goal.list', 'goal.selectPhase'].includes(msg.type)
  ) {
    const owner = await host.store.goalRunOwner(goal.graph);
    if (owner) {
      goal.broadcast({
        type: 'goal.error',
        payload: {
          message: `This Goal is owned by ${owner}. Control it in its owning terminal.`,
          controlOnly: true,
        },
      });
      return true;
    }
  }
  // Resolve load+resume into one admission, without a second asynchronous load in dispatch.
  if (msg.type === 'goal.load' && msg.payload?.resume === true)
    msg = { ...msg, type: 'goal.resume' };
  const starting = msg.type === 'goal.resume';
  if (starting && !goal.runPromise && !goal.startInFlight) {
    const live = [...host.goals.values()].filter(
      (entry) => entry.startInFlight || entry.runPromise || !entry.graph,
    );
    if (live.length >= 8) throw new Error('Eight Goals are already active in this server.');
    if (!host.taskAgentFactory && live.length)
      throw new Error('Concurrent Goals require isolated worker agents.');
  }
  const edit = [
    'goal.save',
    'goal.taskStatus',
    'goal.addTask',
    'goal.assignTask',
    'goal.moveTask',
    'goal.retryTask',
    'goal.runTask',
  ].includes(msg.type);
  if (edit && goal.graph && !goal.releaseRunLease) {
    const owner = 'edit:' + process.pid + ':' + targetId;
    const release = goal.graph.workspace
      ? await host.store.acquireGoalRunLease(targetId, owner)
      : await host.store.acquireRunLease(owner);
    try {
      const fresh = await host.store.load(targetId);
      if (!fresh || fresh.revision !== goal.graph.revision)
        throw new Error('Goal revision conflict: reload before editing.');
      goal.graph = fresh;
      goal.orchestrator = null;
      await goal.handleMessage(ws, msg);
      await goal.persistence.drain();
    } finally {
      await release();
    }
  } else await goal.handleMessage(ws, msg);
  // A Goal left without a board — a start that never built one (lease busy,
  // stopped while acquiring it) or a goal.clear / successful goal.revert —
  // would stay registered as a graph-less entry, which the guard above counts
  // as a live Goal: eight of them refused every further Goal until restart.
  if (
    !goal.graph &&
    !goal.startInFlight &&
    !goal.runPromise &&
    host.goals.get(selectedId) === goal
  ) {
    host.goals.delete(targetId);
    goal.dispose();
  }
  await host.broadcastCatalog();
  return true;
}

/**
 * How often an unchanged catalog is re-sent by the root timer. The timer polls every two
 * seconds so a Goal started elsewhere shows up quickly, but broadcasting an identical catalog
 * each time sent every client a `goal.list` every two seconds, and the desktop host journals
 * every frame it receives: an idle project accumulated tens of thousands of them, all of
 * which a reopened conversation had to read again.
 */
export const UNCHANGED_CATALOG_REBROADCAST_MS = 5 * 60_000;
const lastCatalog = new WeakMap<object, { key: string; at: number }>();

/**
 * Broadcast the saved-graph list plus live Goal summaries to every client. With
 * `onlyIfChanged` (the periodic timer) an identical catalog is not re-sent until
 * {@link UNCHANGED_CATALOG_REBROADCAST_MS} has passed; an explicit `goal.list` always answers.
 */
export async function broadcastGoalCatalog(
  host: GoalWsHandlerInternals,
  options: { onlyIfChanged?: boolean } = {},
): Promise<void> {
  if (host.disposed || host.catalogInFlight) return;
  host.catalogInFlight = true;
  try {
    const goals = await host.store.listGoals();
    if (host.disposed) return;
    for (const [id, handler] of host.goals) {
      if (!handler.graph || (!handler.runPromise && !handler.startInFlight)) continue;
      const summary = summarizeGoal(
        handler.graph,
        handler.runPromise || handler.startInFlight ? `webui:${process.pid}:${id}` : null,
      );
      const index = goals.findIndex((entry) => entry.id === id);
      if (index >= 0) goals[index] = summary;
      else goals.unshift(summary);
    }
    const payload = {
      graphs: goals.map(({ id, title, updatedAt, status }) => ({ id, title, updatedAt, status })),
      goals,
    };
    const key = JSON.stringify(payload);
    const now = Date.now();
    const last = lastCatalog.get(host);
    if (
      options.onlyIfChanged &&
      last?.key === key &&
      now - last.at < UNCHANGED_CATALOG_REBROADCAST_MS
    )
      return;
    lastCatalog.set(host, { key, at: now });
    host.broadcast({ type: 'goal.list', payload });
  } catch (err) {
    host.logger.warn(`[Goal] Catalog refresh failed: ${toErrorMessage(err)}`);
  } finally {
    host.catalogInFlight = false;
  }
}
