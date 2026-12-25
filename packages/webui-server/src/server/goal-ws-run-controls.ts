import type { Logger } from '@wrongstack/contracts/types';
import { toErrorMessage } from '@wrongstack/core/utils';
import {
  claimedGoalGraph,
  GoalRunLeaseBusyError,
  type GoalRunPersistence,
  type PhaseGraph,
  type PhaseOrchestrator,
  type PhaseStore,
  prepareGoalGraphForResume,
  prepareGoalWorkspace,
  releaseGoalWorkspaceHold,
} from '@wrongstack/goal';
import { WorktreeManager } from '@wrongstack/worktree';
import { isGitWorkTree } from './git-process.js';
import { moveGoalRun } from './goal-run-state-sync.js';
import { commitsSince } from './goal-ws-run-controls-contracts.js';
export interface GoalWsRunControlsHost {
  readonly goalId?: string | undefined;
  readonly logger: Logger;
  startInFlight: boolean;
  orchestrator: PhaseOrchestrator | null;
  stopping: boolean;
  runPromise: Promise<void> | null;
  setupPromise?: Promise<void> | null | undefined;
  broadcast(msg: { type: string; payload: unknown }): void;
  runStatus: 'idle' | 'running' | 'paused' | 'completed' | 'failed' | 'stopped';
  releaseRunLease: (() => Promise<void>) | null;
  store: PhaseStore;
  startRun(payload?: Record<string, unknown>, resumeGraph?: PhaseGraph): Promise<void>;
  releaseActiveRunLease(): Promise<void>;
  graph: PhaseGraph | null;
  projectRoot: string | undefined;
  broadcastState(activePhaseId?: string): void;
  abort: AbortController | null;
  assessAbort: AbortController | null;
  stopBroadcast(): void;
  persistence: GoalRunPersistence;
  handleStop(): Promise<void>;
  worktrees: WorktreeManager | null;
  runBase: { branch: string; sha: string } | null;
  usedNicknames: Set<string>;
  buildState(activePhaseId?: string): Record<string, unknown>;
}

/**
 * The run gives up its isolated checkout's hold (placed by
 * prepareGoalWorkspace) together with its lease, so sweeps protect the
 * checkout exactly as long as the run owns it.
 */
function withWorkspaceHold(goalId: string, release: () => Promise<void>): () => Promise<void> {
  return async () => {
    await releaseGoalWorkspaceHold(goalId).catch(() => undefined);
    await release();
  };
}

export async function handleStart(
  host: GoalWsRunControlsHost,
  payload?: Record<string, unknown>,
): Promise<void> {
  if (
    host.startInFlight ||
    host.runPromise ||
    host.runStatus === 'running' ||
    host.runStatus === 'paused'
  ) {
    host.broadcast({
      type: 'goal.error',
      payload: { message: 'A Goal run is already in progress. Stop it before starting another.' },
    });
    return;
  }
  host.startInFlight = true;
  // Cleared here, before the first await, not in startRun: a stop that lands
  // while the lease is being acquired must still be seen by startRun.
  host.stopping = false;
  host.runStatus = 'running';
  let releaseRunLease: (() => Promise<void>) | undefined;
  // Snapshot before the try: an early throw (e.g. GoalRunLeaseBusyError from
  // the acquire below) must not persist the PREVIOUS run's graph as failed.
  const priorGraph = host.graph;
  try {
    const ownerId = `webui:${process.pid}:${host.goalId ?? crypto.randomUUID()}`;
    releaseRunLease = host.goalId
      ? withWorkspaceHold(host.goalId, await host.store.acquireGoalRunLease(host.goalId, ownerId))
      : await host.store.acquireRunLease(ownerId);
    if (!host.stopping) {
      host.releaseRunLease = releaseRunLease;
      releaseRunLease = undefined;
    }
    await host.startRun(payload);
  } catch (err) {
    const outcome = host.stopping ? 'stopped' : 'failed';
    host.runStatus = outcome;
    // Only persist when this start actually replaced the graph; a graph left
    // over from a previous completed/stopped run must keep its durable state.
    if (host.graph && host.graph !== priorGraph) {
      moveGoalRun(host, host.graph, outcome);
      host.graph.runError = host.stopping ? undefined : toErrorMessage(err);
      await host.persistence.save(host.graph).catch(() => undefined);
    }
    host.broadcast({
      type: 'goal.error',
      payload: {
        message:
          err instanceof GoalRunLeaseBusyError
            ? err.message
            : `Goal start failed: ${toErrorMessage(err)}`,
      },
    });
  } finally {
    host.startInFlight = false;
    // A stop that completed while the lease was being acquired never saw this
    // lease (it was not yet handed to the host), so release it here.
    await releaseRunLease?.();
    if (!host.orchestrator && !host.stopping) await host.releaseActiveRunLease();
  }
}

export async function handleResumeGraph(
  host: GoalWsRunControlsHost,
  graphId: string,
  budget?: unknown,
): Promise<void> {
  if (
    host.startInFlight ||
    host.runStatus === 'running' ||
    host.runStatus === 'paused' ||
    (host.stopping && host.runPromise)
  ) {
    host.broadcast({
      type: 'goal.error',
      payload: { message: 'Stop the active Goal run before resuming a saved board.' },
    });
    return;
  }
  host.startInFlight = true;
  host.stopping = false;
  let releaseRunLease: (() => Promise<void>) | undefined;
  try {
    const ownerId = `webui-resume:${process.pid}:${graphId}`;
    const saved = host.graph?.id === graphId ? host.graph : await host.store.load(graphId);
    let graph = saved;
    // Validate before acquiring any lease: a missing graph must not briefly
    // hold the legacy run lease or surface as a lease-busy error.
    if (!graph) throw new Error(`Saved Goal not found: ${graphId}`);
    releaseRunLease = graph.workspace
      ? withWorkspaceHold(graphId, await host.store.acquireGoalRunLease(graphId, ownerId))
      : await host.store.acquireRunLease(ownerId);
    if (host.stopping) return;
    await host.persistence.drain?.();
    graph = await claimedGoalGraph(host.store, graph);
    const runRoot =
      graph.workspace && host.projectRoot
        ? await prepareGoalWorkspace(host.projectRoot, graph)
        : host.projectRoot;
    const worktrees =
      graph.worktrees !== false && runRoot && (await isGitWorkTree(runRoot))
        ? new WorktreeManager({ projectRoot: runRoot })
        : undefined;
    await prepareGoalGraphForResume(graph, worktrees);
    // A stop that landed during the setup awaits above already ran
    // handleStop while host.releaseRunLease was still null, so nothing was
    // released there. Handing the lease over now would strand it (startRun
    // bails on its own stopping guard and the finally below is gated on
    // !host.stopping). Return with the lease still local so the finally
    // releases it — mirror of handleStart's guarded handoff.
    if (host.stopping) return;
    host.graph = graph;
    host.orchestrator = null;
    host.runStatus = 'running';
    host.releaseRunLease = releaseRunLease;
    releaseRunLease = undefined;
    await host.startRun(budget === undefined ? undefined : { budget }, graph);
    if (!host.stopping && host.orchestrator) {
      host.broadcast({ type: 'goal.resumed', payload: { graphId: graph.id } });
      host.broadcastState();
    }
  } catch (err) {
    host.runStatus = host.graph ? 'stopped' : 'idle';
    host.abort = null;
    host.broadcast({
      type: 'goal.error',
      payload: {
        message:
          err instanceof GoalRunLeaseBusyError
            ? err.message
            : `Goal resume failed: ${toErrorMessage(err)}`,
      },
    });
    await host.releaseActiveRunLease();
  } finally {
    host.startInFlight = false;
    await releaseRunLease?.();
    // startRun returned without launching (stopped mid-setup): the lease
    // handed to this.releaseRunLease above is not the run's to keep.
    if (!host.orchestrator && !host.stopping) await host.releaseActiveRunLease();
  }
}

export async function handleStop(host: GoalWsRunControlsHost): Promise<void> {
  // A start that is still acquiring its lease leaves host.releaseRunLease
  // null; the stopped runState must still persist for that in-flight start.
  const wasStarting = host.startInFlight;
  // A run that already finished keeps its verdict: the lifecycle table refuses
  // completed/failed -> stopped for the graph, so flipping only the host
  // status made the board read "stopped" (and offer Resume) for a finished
  // Goal — e.g. after a late /goal stop or a Revert, which stops first.
  const finished = !wasStarting && (host.runStatus === 'completed' || host.runStatus === 'failed');
  host.stopping = true;
  host.abort?.abort();
  host.assessAbort?.abort();
  host.assessAbort = null;
  const orchestrator = host.orchestrator;
  const runPromise = host.runPromise;
  const setupPromise = host.setupPromise;
  orchestrator?.stop();
  host.orchestrator = null;
  if (!finished) host.runStatus = 'stopped';
  host.stopBroadcast();
  await setupPromise?.catch(() => undefined);
  await runPromise?.catch(() => undefined);
  // A run that completed but still holds its lease (final save in flight)
  // stays completed: the lifecycle table refuses completed -> stopped.
  if (host.graph && (host.releaseRunLease || wasStarting)) {
    moveGoalRun(host, host.graph, 'stopped');
    await host.persistence.save(host.graph).catch(() => undefined);
  }
  if (host.runPromise === runPromise) host.runPromise = null;
  host.abort = null;
  await host.releaseActiveRunLease();
  // Like a refused pause: answer a finished run with its authoritative state.
  if (finished) host.broadcastState();
  else host.broadcast({ type: 'goal.stopped', payload: { title: host.graph?.title } });
}

export async function handleClear(host: GoalWsRunControlsHost): Promise<void> {
  await host.handleStop();
  // Clearing a board must never sweep another Goal's retained phase checkouts.
  host.orchestrator = null;
  host.graph = null;
  host.runStatus = 'idle';
  host.runBase = null;
  host.usedNicknames.clear();
  host.broadcast({ type: 'goal.cleared', payload: {} });
  // Empty state → board/wizard falls back to the goal-entry screen.
  host.broadcast({ type: 'goal.state', payload: host.buildState() });
}

export async function handleRevert(host: GoalWsRunControlsHost): Promise<void> {
  await host.handleStop();
  const baseline = host.graph?.runBase ?? host.runBase;
  if (!baseline || !host.projectRoot) {
    host.broadcast({
      type: 'goal.reverted',
      payload: { ok: false, reverted: 0, reason: 'no git baseline was captured for this run' },
    });
    return;
  }
  const graph = host.graph;
  let release: (() => Promise<void>) | undefined;
  try {
    if (!graph?.integrationCommits?.length)
      throw new Error('No recorded Goal integration commits. Review the branch manually.');
    const owner = 'revert:' + process.pid + ':' + graph.id;
    release = graph.workspace
      ? withWorkspaceHold(graph.id, await host.store.acquireGoalRunLease(graph.id, owner))
      : await host.store.acquireRunLease(owner);
    await host.persistence.drain();
    const current = await claimedGoalGraph(host.store, graph);
    if (current.delivery?.kind === 'merged')
      throw new Error(
        `This Goal was merged into "${current.delivery.base}". Revert ${current.delivery.sha ?? 'its commit'} there.`,
      );
    if (
      current.runBase?.sha !== baseline.sha ||
      current.runBase.branch !== baseline.branch ||
      !current.integrationCommits?.length ||
      (current.workspace && current.workspace.branch !== baseline.branch)
    )
      throw new Error('Goal changed. Reload before reverting.');
    const root = current.workspace
      ? await prepareGoalWorkspace(host.projectRoot, current)
      : host.projectRoot;
    const manager = new WorktreeManager({ projectRoot: root });
    const history = await commitsSince(root, baseline.sha, baseline.branch);
    const owned = new Set(current.integrationCommits);
    const shas = history.filter((sha) => owned.has(sha));
    if (shas.length !== owned.size)
      throw new Error('Recorded commits no longer match Goal history.');
    const result = await manager.revertCommits(baseline.branch, shas);
    if (result.reverted) {
      graph.integrationCommits = shas.slice(0, shas.length - result.reverted);
      graph.finalVerification = undefined;
      graph.completedAt = undefined;
      if (graph.runState === 'completed') moveGoalRun(host, graph, undefined);
      if (graph.runState === undefined) moveGoalRun(host, graph, 'stopped');
      graph.updatedAt = Date.now();
      graph.runError = 'Integration reverted. Review the branch before continuing.';
      await host.persistence.save(graph);
    }
    host.broadcast({ type: 'goal.reverted', payload: result });
    if (result.ok) {
      host.orchestrator = null;
      host.graph = null;
      host.runStatus = 'idle';
      host.runBase = null;
      host.broadcast({ type: 'goal.cleared', payload: {} });
      host.broadcast({ type: 'goal.state', payload: host.buildState() });
    }
  } catch (error) {
    host.broadcast({
      type: 'goal.reverted',
      payload: { ok: false, reverted: 0, reason: toErrorMessage(error) },
    });
  } finally {
    await release?.();
  }
}
