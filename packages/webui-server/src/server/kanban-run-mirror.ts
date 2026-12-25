/**
 * KanbanRunMirror — projects live Goal / SDD runs into `@wrongstack/kanban`
 * boards so the kanban view becomes the unified LIVE surface for both engines.
 *
 * It is fed two ways by any host with the shared EventBus and live handlers:
 *   - SDD: subscribe to `sdd.board.snapshot` on the shared bus.
 *   - Goal: a callback tap on `GoalWebSocketHandler` (that orchestrator
 *     does NOT emit PhaseEventMap on the bus), delivering its `buildState()`.
 *
 * Each run maps to ONE kanban board. Linkage lives in board TAGS (not
 * generatedBy, which `syncBoardFromTaskGraph` overwrites):
 *   ['sdd', 'run:<runId>', 'graph:<graphId>']  or  ['goal', 'graph:<graphId>']
 *
 * Reconcile per tick is a two-pass, both idempotent:
 *   1. `syncBoardFromTaskGraph` — structure + status→column + deps + origin-keyed
 *      create/update/archive.
 *   2. targeted, diff-guarded `updateTaskAssignment` overlay for the LIVE subset
 *      only (running/completed/failed/cancelled/assigned tasks) so the inspector's
 *      AgentRunPanel lights up with the real worker + model — without fabricating
 *      phantom assignments or a per-tick event storm.
 */

import type { EventBus } from '@wrongstack/contracts/kernel';
import type { SerializedTaskGraph, TaskEdge, TaskNode } from '@wrongstack/contracts/types';
import { deserializeTaskGraph } from '@wrongstack/core/tasking';
import {
  attachVerificationReport,
  buildVerificationReport,
  createBoard,
  getBoard,
  type KanbanAgentRunStatus,
  type KanbanBoard,
  type KanbanTask,
  type KanbanVerificationCheckResult,
  listBoards,
  syncBoardFromTaskGraph,
  updateTaskAssignment,
} from '@wrongstack/kanban';
import { systemSessionId } from '@wrongstack/primitives';
import type { SddBoardSnapshot, SddBoardTask } from '@wrongstack/sdd';
import { kanbanBoardMessage, kanbanListMessage } from './kanban-broadcast.js';
import { errMessage } from './ws-utils.js';

type Engine = 'sdd' | 'goal';

interface WSServerMessage {
  type: string;
  payload: unknown;
}

export interface KanbanRunMirrorDeps {
  projectRoot: string;
  events?: EventBus | undefined;
  broadcast: (msg: WSServerMessage) => void;
  log?: ((msg: string) => void) | undefined;
}

/** Loose shape of the Goal `buildState()` projection we consume. */
interface GoalState {
  sourceBoardId?: string | undefined;
  title?: string;
  goal?: string;
  phases?: Array<{
    id: string;
    name?: string;
    tasks?: Array<{
      id: string;
      title: string;
      description?: string;
      status: TaskNode['status'];
      priority: TaskNode['priority'];
      type: TaskNode['type'];
      assignee?: string;
      startedAt?: number;
      completedAt?: number;
    }>;
  }>;
}

export interface KanbanRunMirror {
  /** Goal tap — the handler's `onBoardState(graphId, state)` callback. */
  onGoalState(graphId: string, state: Record<string, unknown>): void;
  /** Bind a runId to a specific board (used by launch-from-board, phase 4). */
  bind(engine: Engine, key: string, boardId: string): void;
  /**
   * One-shot: the NEXT Goal run whose graphId we haven't seen binds to this
   * board instead of creating a new one. Used by launch-from-board — the graphId
   * is only known after the async build, so we can't `bind()` up front.
   */
  bindGoalNext(boardId: string): void;
  /**
   * Resolve once every debounced and in-flight projection has been written.
   * Observers must await this instead of sleeping past the debounce window.
   */
  flush(): Promise<void>;
  dispose(): void;
}

const DEBOUNCE_MS = 300;

export function createKanbanRunMirror(deps: KanbanRunMirrorDeps): KanbanRunMirror {
  const { projectRoot, events, broadcast } = deps;
  const log = deps.log ?? (() => {});

  // engine:key → boardId (key = runId for sdd, graphId for goal).
  const boards = new Map<string, string>();
  // One-shot board id for the next launched Goal run (graphId unknown yet).
  let pendingGoalBoardId: string | undefined;
  // engine:key → content stamp of the last projected state (skip-if-unchanged).
  const stamps = new Map<string, string>();
  const pending = new Map<string, () => Promise<void>>();
  const timers = new Map<string, ReturnType<typeof setTimeout>>();
  // Projections currently running — awaited by `flush()`.
  const inFlight = new Set<Promise<void>>();
  const activeByKey = new Map<string, Promise<void>>();
  let disposed = false;

  const mapKey = (engine: Engine, key: string) => `${engine}:${key}`;

  // Run the debounced projection for `k` now, tracking it so `flush()` can await it.
  function fire(k: string): void {
    const fn = pending.get(k);
    pending.delete(k);
    if (!fn || disposed) return;
    const p = (activeByKey.get(k) ?? Promise.resolve())
      .then(() => (disposed ? undefined : fn()))
      .catch((err) => log(`[KanbanRunMirror] ${k}: ${errMsg(err)}`))
      .finally(() => {
        inFlight.delete(p);
        if (activeByKey.get(k) === p) activeByKey.delete(k);
      });
    activeByKey.set(k, p);
    inFlight.add(p);
  }

  // Trailing debounce keyed by engine:key — latest projection wins.
  function schedule(engine: Engine, key: string, run: () => Promise<void>): void {
    if (disposed) return;
    const k = mapKey(engine, key);
    pending.set(k, run);
    if (timers.has(k)) return;
    timers.set(
      k,
      setTimeout(() => {
        timers.delete(k);
        fire(k);
      }, DEBOUNCE_MS),
    );
  }

  /**
   * Settle every debounced + in-flight projection. Projections are disk writes,
   * so callers that need to observe the boards (tests, shutdown) must await this
   * rather than sleep past DEBOUNCE_MS — a slow machine loses that race.
   */
  async function flush(): Promise<void> {
    // Bounded: a projection never re-schedules itself, so this settles in one or
    // two passes; the cap only guards against a future self-feeding tick.
    for (let i = 0; i < 100; i++) {
      for (const [k, t] of [...timers]) {
        clearTimeout(t);
        timers.delete(k);
        fire(k);
      }
      for (const k of [...pending.keys()]) fire(k);
      if (inFlight.size === 0) return;
      await Promise.all([...inFlight]);
    }
  }

  async function resolveBoardId(
    engine: Engine,
    key: string,
    title: string,
    tags: string[],
    matchTags?: string[],
  ): Promise<string> {
    const k = mapKey(engine, key);
    const existing = boards.get(k);
    if (existing) return existing;
    // Reclaim a board written on a previous mirror lifetime (restart-during-run):
    // scan disk for one carrying every distinguishing tag before minting a new
    // one. Matters more now that Goal fans out to one board PER PHASE — a
    // restart would otherwise duplicate every phase board.
    if (matchTags?.length) {
      const found = (await listBoards(projectRoot)).find((b) =>
        matchTags.every((t) => b.tags?.includes(t)),
      );
      if (found) {
        boards.set(k, found.id);
        return found.id;
      }
    }
    // Mirror boards reflect an external run whose engine already verifies
    // completions (SDD verify-before-merge / goal gates) — the kanban
    // completion gate must not re-park mirrored terminal writes in review.
    const board = await createBoard(projectRoot, {
      title,
      tags,
      completionGate: { enforcement: 'off' },
    });
    boards.set(k, board.id);
    return board.id;
  }

  // Reconcile one graph (a whole SDD run, or one Goal phase) into the board.
  async function syncGraph(
    boardId: string,
    graph: SerializedTaskGraph,
    engine: Engine,
    tags: string[],
    phaseId?: string,
  ): Promise<KanbanBoard | null> {
    const result = await syncBoardFromTaskGraph(projectRoot, boardId, deserializeTaskGraph(graph), {
      sourceSystem: engine,
      archiveMissingTasks: true,
      includeCompletedTasks: true,
      tags,
      ...(phaseId ? { phaseId } : {}),
    });
    return result?.board ?? null;
  }

  // Diff-guarded assignment overlay for the live subset. Returns the final board.
  async function overlayAssignments(
    boardId: string,
    live: Array<{ taskId: string; phaseId?: string; assignment: DesiredAssignment }>,
    fallbackBoard: KanbanBoard | null,
  ): Promise<KanbanBoard | null> {
    if (live.length === 0) return fallbackBoard;
    let board = fallbackBoard ?? (await getBoard(projectRoot, boardId));
    if (!board) return null;
    const byOrigin = new Map<string, KanbanTask>();
    for (const t of board.tasks) {
      if (t.origin?.taskId) byOrigin.set(originKey(t.origin.taskId, t.origin.phaseId), t);
    }
    for (const item of live) {
      const task = byOrigin.get(originKey(item.taskId, item.phaseId));
      if (!task) continue;
      if (assignmentUnchanged(task.assignment, item.assignment)) continue;
      const updated = await updateTaskAssignment(
        projectRoot,
        boardId,
        task.id,
        item.assignment,
        // The mirror projects a live run onto the board on its own schedule;
        // no tab asked for this write, so it is attributed to the daemon.
        { sessionId: systemSessionId('kanban-run-mirror'), actor: 'kanban-run-mirror' },
      );
      if (updated) board = updated;
    }
    return board;
  }

  async function publish(board: KanbanBoard | null): Promise<void> {
    if (disposed) return;
    const summaries = await listBoards(projectRoot);
    if (disposed) return;
    if (board) {
      broadcast(kanbanBoardMessage(board));
    }
    broadcast(kanbanListMessage(summaries));
  }

  // ── SDD ────────────────────────────────────────────────────────────────
  // Topological dependency columns (waves) map to ONE kanban board PER column
  // when there is more than one — same multi-board pattern as Goal phases.
  // A single-column / flat graph keeps one board (backward compatible).
  // All boards share `run:<runId>` so the UI groups them; control is run-level.
  async function projectSdd(runId: string, snapshot: SddBoardSnapshot): Promise<void> {
    if (disposed) return;
    const k = mapKey('sdd', runId);
    const stamp = sddStamp(snapshot);
    if (stamps.get(k) === stamp) return;

    const runTitle = snapshot.title || `SDD ${runId}`;
    const columns = snapshot.columns ?? [];

    if (columns.length > 1) {
      const shortToTask = new Map(snapshot.tasks.map((t) => [t.shortId, t]));
      for (let i = 0; i < columns.length; i++) {
        if (disposed) return;
        const col = columns[i];
        if (!col) continue;
        const phaseId = `wave-${i}`;
        const colTasks = col.taskIds
          .map((sid) => shortToTask.get(sid))
          .filter((t): t is SddBoardTask => Boolean(t));
        if (colTasks.length === 0) continue;
        const tags = [
          'sdd',
          `run:${runId}`,
          `graph:${snapshot.graphId}`,
          `phase:${phaseId}`,
          `wave:${i}`,
        ];
        const title = `${runTitle} — ${col.label || `Wave ${i + 1}`}`;
        const boardId = await resolveBoardId('sdd', `${runId}:${phaseId}`, title, tags, [
          `run:${runId}`,
          `phase:${phaseId}`,
        ]);
        if (disposed) return;
        const slice: SddBoardSnapshot = {
          ...snapshot,
          title,
          tasks: colTasks,
          // Keep a single column so buildTaskGraphFromSddSnapshot stays faithful
          // without inventing cross-wave edges that live on other boards.
          columns: [col],
        };
        await projectSddSlice(boardId, runId, slice, tags);
      }
      if (!disposed) stamps.set(k, stamp);
      return;
    }

    // Flat / single-wave: one board for the whole run.
    const tags = ['sdd', `run:${runId}`, `graph:${snapshot.graphId}`];
    const boardId = await resolveBoardId('sdd', runId, runTitle, tags, [`run:${runId}`]);
    if (disposed) return;
    await projectSddSlice(boardId, runId, snapshot, tags);
    if (!disposed) stamps.set(k, stamp);
  }

  /** Sync structure + live assignment + verification for one SDD board slice. */
  async function projectSddSlice(
    boardId: string,
    runId: string,
    snapshot: SddBoardSnapshot,
    tags: string[],
  ): Promise<void> {
    if (disposed) return;
    const graph = buildTaskGraphFromSddSnapshot(snapshot);
    const board = await syncGraph(boardId, graph, 'sdd', tags);
    if (disposed) return;

    const live: Array<{ taskId: string; assignment: DesiredAssignment }> = [];
    for (const t of snapshot.tasks) {
      const a = desiredAssignmentFromSdd(t);
      if (a) live.push({ taskId: t.id, assignment: a });
    }
    let final = await overlayAssignments(boardId, live, board);
    if (disposed) return;
    // The worker of a task in review is done, but the task is not: writing the
    // assignment moved the card to completed, so give it the run's status back.
    if (final !== board && snapshot.tasks.some((t) => t.displayStatus === 'review')) {
      final = await syncGraph(boardId, graph, 'sdd', tags);
      if (disposed) return;
    }

    // Verification flows into the mirrored board: translate the run engine's
    // completion-gate outcome into a minimal KanbanVerificationReport so the
    // WebUI's verification surfaces light up for SDD-mirrored tasks instead of
    // showing "unverified". attachVerificationReport is idempotent and never
    // touches task status (sync owns it). Kanban-local fields on mirrored
    // tasks are otherwise NEVER written by sync ticks.
    const withReports = final ?? (await getBoard(projectRoot, boardId));
    if (disposed) return;
    if (withReports) {
      const byOrigin = new Map<string, KanbanTask>();
      for (const kt of withReports.tasks) {
        if (kt.origin?.taskId) byOrigin.set(kt.origin.taskId, kt);
      }
      for (const t of snapshot.tasks) {
        if (disposed) return;
        if (!t.verificationState) continue;
        const kt = byOrigin.get(t.id);
        if (!kt) continue;
        const verdict = t.verificationState === 'passed' ? 'passed' : 'failed';
        const checks: KanbanVerificationCheckResult[] = [
          {
            checkId: `sdd-gate-${t.id}`,
            description:
              t.verificationCommand && !t.verificationCommandSkipped
                ? `SDD completion gate: ${t.verificationCommand}`
                : 'SDD completion gate (command / acceptance-criteria verification)',
            type: 'command',
            status: verdict,
            evidence: {
              source: 'sdd-run',
              runId,
              ...(t.verificationDetail ? { detail: t.verificationDetail } : {}),
              ...(t.completedAt !== undefined ? { completedAt: t.completedAt } : {}),
              attempt: t.retries,
            },
            ...(verdict === 'failed' && t.verificationDetail
              ? { error: t.verificationDetail }
              : {}),
          },
        ];
        if (
          kt.verificationReport?.taskTitle === kt.title &&
          JSON.stringify(kt.verificationReport.checks) === JSON.stringify(checks)
        )
          continue;
        const attached = await attachVerificationReport(
          projectRoot,
          boardId,
          kt.id,
          buildVerificationReport({
            taskId: kt.id,
            taskTitle: kt.title,
            boardId,
            checks,
          }),
        );
        if (attached) final = attached;
      }
    }
    await publish(final);
  }

  // ── Goal ──────────────────────────────────────────────────────────
  // Phased work spreads across ONE board PER PHASE — never a single crowded
  // board. All phase boards share a `run:<graphId>` tag (so the frontend groups
  // them under one run) and each carries its own `phase:<phaseId>` tag + a
  // "<run> — <phase>" title. Control (pause/resume/stop, per-task retry/reassign)
  // is run-level, so it works identically from any phase board.
  async function projectGoal(graphId: string, state: GoalState): Promise<void> {
    if (disposed) return;
    const k = mapKey('goal', graphId);
    const stamp = goalStamp(state);
    if (stamps.get(k) === stamp) return;

    const runTitle = state.title || `Goal ${graphId}`;
    const phases = state.phases ?? [];

    for (let i = 0; i < phases.length; i++) {
      if (disposed) return;
      const phase = phases[i];
      if (!phase) continue;
      const phaseKey = `${graphId}:${phase.id}`;
      const phaseName = phase.name || `Phase ${i + 1}`;
      const tags = ['goal', `run:${graphId}`, `graph:${graphId}`, `phase:${phase.id}`];
      const title = `${runTitle} — ${phaseName}`;
      // A board-launched run's one-shot binding attaches to the FIRST phase.
      if (i === 0 && state.sourceBoardId) boards.set(mapKey('goal', phaseKey), state.sourceBoardId);
      else if (i === 0 && !boards.has(mapKey('goal', phaseKey)) && pendingGoalBoardId) {
        boards.set(mapKey('goal', phaseKey), pendingGoalBoardId);
        pendingGoalBoardId = undefined;
      }
      const boardId = await resolveBoardId('goal', phaseKey, title, tags, [
        `graph:${graphId}`,
        `phase:${phase.id}`,
      ]);
      if (disposed) return;
      const graph = buildTaskGraphFromGoalPhase(graphId, title, phase);
      const board = await syncGraph(boardId, graph, 'goal', tags, phase.id);
      if (disposed) return;

      const live: Array<{ taskId: string; phaseId: string; assignment: DesiredAssignment }> = [];
      for (const t of phase.tasks ?? []) {
        const a = desiredAssignmentFromGoal(t);
        if (a) live.push({ taskId: t.id, phaseId: phase.id, assignment: a });
      }
      const final = await overlayAssignments(boardId, live, board);
      if (disposed) return;
      await publish(final);
    }
    if (!disposed) stamps.set(k, stamp);
  }

  // ── Wiring ───────────────────────────────────────────────────────────────
  let unsub: (() => void) | undefined;
  if (events) {
    const handler = (e: { runId: string; snapshot: SddBoardSnapshot }) => {
      if (disposed || !e?.runId || !e.snapshot) return;
      schedule('sdd', e.runId, () => projectSdd(e.runId, e.snapshot));
    };
    unsub = events.on('sdd.board.snapshot', handler as (p: unknown) => void);
  }

  return {
    onGoalState(graphId, state) {
      if (disposed || !graphId) return;
      schedule('goal', graphId, () => projectGoal(graphId, state as GoalState));
    },
    bind(engine, key, boardId) {
      boards.set(mapKey(engine, key), boardId);
    },
    bindGoalNext(boardId) {
      pendingGoalBoardId = boardId;
    },
    flush,
    dispose() {
      disposed = true;
      unsub?.();
      for (const t of timers.values()) clearTimeout(t);
      timers.clear();
      pending.clear();
    },
  };
}

// ── Pure normalizers (exported for unit tests) ───────────────────────────────

/** Build a serialized TaskGraph from an SDD board snapshot (faithful; runtime in metadata). */
export function buildTaskGraphFromSddSnapshot(snapshot: SddBoardSnapshot): SerializedTaskGraph {
  const shortToId = new Map(snapshot.tasks.map((t) => [t.shortId, t.id]));
  const nodes: TaskNode[] = snapshot.tasks.map((t, i) => ({
    id: t.id,
    title: t.title,
    description: t.description ?? '',
    type: t.type,
    priority: t.priority,
    status: t.status,
    ...(t.agentName ? { assignee: t.agentName } : {}),
    createdAt: i,
    updatedAt: i,
    ...(t.startedAt !== undefined ? { startedAt: t.startedAt } : {}),
    ...(t.completedAt !== undefined ? { completedAt: t.completedAt } : {}),
    metadata: {
      model: t.model,
      provider: t.provider,
      fallbackModels: t.fallbackModels,
      worktreeBranch: t.worktreeBranch,
      retries: t.retries,
      cancelled: t.displayStatus === 'cancelled',
      verificationCommand: t.verificationCommand,
      verificationState: t.verificationState,
      verificationDetail: t.verificationDetail,
    },
  }));
  const edges: TaskEdge[] = [];
  for (const t of snapshot.tasks) {
    for (const dep of t.deps) {
      const from = shortToId.get(dep);
      if (from) edges.push({ id: `${from}->${t.id}`, from, to: t.id, type: 'depends_on' });
    }
  }
  return wrapGraph(
    snapshot.graphId,
    snapshot.specId ?? snapshot.graphId,
    snapshot.title,
    nodes,
    edges,
  );
}

type GoalPhase = NonNullable<GoalState['phases']>[number];

/** Build a serialized TaskGraph for one Goal phase (graph.id = RUN graphId; phase scoped via sync phaseId). */
export function buildTaskGraphFromGoalPhase(
  graphId: string,
  title: string,
  phase: GoalPhase,
): SerializedTaskGraph {
  const tasks = phase.tasks ?? [];
  const nodes: TaskNode[] = tasks.map((t, i) => ({
    id: t.id,
    title: t.title,
    description: t.description ?? '',
    type: t.type,
    priority: t.priority,
    status: t.status,
    ...(t.assignee ? { assignee: t.assignee } : {}),
    createdAt: i,
    updatedAt: i,
    ...(t.startedAt !== undefined ? { startedAt: t.startedAt } : {}),
    ...(t.completedAt !== undefined ? { completedAt: t.completedAt } : {}),
    tags: phase.name ? [phase.name] : [],
  }));
  return wrapGraph(graphId, graphId, title, nodes, []);
}

function wrapGraph(
  id: string,
  specId: string,
  title: string,
  nodes: TaskNode[],
  edges: TaskEdge[],
): SerializedTaskGraph {
  const hasIncoming = new Set(edges.map((e) => e.to));
  const rootNodes = nodes.filter((n) => !hasIncoming.has(n.id)).map((n) => n.id);
  return {
    id,
    specId,
    title,
    nodes,
    edges,
    rootNodes: rootNodes.length ? rootNodes : nodes[0] ? [nodes[0].id] : [],
    createdAt: 0,
    updatedAt: 0,
  };
}

// ── Assignment overlay helpers ───────────────────────────────────────────────

type DesiredAssignment = Partial<KanbanTask['assignment']> & { status: KanbanAgentRunStatus };

function desiredAssignmentFromSdd(t: SddBoardTask): DesiredAssignment | null {
  const status = runStatusFromDisplay(t.displayStatus);
  const isLive = Boolean(t.agentName) || status !== null;
  if (!isLive) return null;
  return {
    ...(t.agentName ? { name: t.agentName } : {}),
    ...(t.provider ? { provider: t.provider } : {}),
    ...(t.model ? { model: t.model } : {}),
    ...(t.fallbackModels?.length ? { fallbackModels: t.fallbackModels } : {}),
    ...(t.retries ? { attempt: t.retries } : {}),
    ...(t.startedAt !== undefined ? { dispatchedAt: new Date(t.startedAt).toISOString() } : {}),
    ...(t.completedAt !== undefined ? { completedAt: new Date(t.completedAt).toISOString() } : {}),
    // Surface the run engine's completion-gate outcome on the assignment.
    ...(t.verificationState === 'failed' && t.verificationDetail
      ? { error: t.verificationDetail }
      : {}),
    // Always set: an absent field would keep the text of an earlier state.
    lastResult:
      t.displayStatus === 'review'
        ? (t.reviewReason ?? '')
        : t.verificationState === 'passed'
          ? 'verification passed'
          : '',
    status: status ?? 'assigned',
  };
}

function desiredAssignmentFromGoal(t: {
  status: TaskNode['status'];
  assignee?: string;
  startedAt?: number;
  completedAt?: number;
}): DesiredAssignment | null {
  const status = runStatusFromCore(t.status);
  const isLive = Boolean(t.assignee) || status !== null;
  if (!isLive) return null;
  return {
    ...(t.assignee ? { name: t.assignee } : {}),
    ...(t.startedAt !== undefined ? { dispatchedAt: new Date(t.startedAt).toISOString() } : {}),
    ...(t.completedAt !== undefined ? { completedAt: new Date(t.completedAt).toISOString() } : {}),
    status: status ?? 'assigned',
  };
}

function runStatusFromDisplay(d: SddBoardTask['displayStatus']): KanbanAgentRunStatus | null {
  if (d === 'in_progress') return 'running';
  if (d === 'completed' || d === 'review') return 'completed';
  if (d === 'failed') return 'failed';
  if (d === 'cancelled') return 'cancelled';
  return null;
}

function runStatusFromCore(s: TaskNode['status']): KanbanAgentRunStatus | null {
  if (s === 'in_progress') return 'running';
  if (s === 'completed') return 'completed';
  if (s === 'failed') return 'failed';
  return null;
}

/** Compare only the scalar fields the mirror sets — skip a no-op updateTaskAssignment call. */
function assignmentUnchanged(
  current: KanbanTask['assignment'] | undefined,
  desired: DesiredAssignment,
): boolean {
  if (!current) return false;
  const cur = current as unknown as Record<string, unknown>;
  const des = desired as unknown as Record<string, unknown>;
  for (const k of [
    'name',
    'provider',
    'model',
    'status',
    'attempt',
    'dispatchedAt',
    'completedAt',
    'error',
    'lastResult',
  ]) {
    // The board stamps its own time on a completed run that reports none.
    if (k === 'completedAt' && des['status'] === 'completed' && !des[k]) continue;
    if ((cur[k] || undefined) !== (des[k] || undefined)) return false;
  }
  const cf = current.fallbackModels ?? [];
  const df = desired.fallbackModels ?? [];
  return cf.length === df.length && cf.every((v, i) => v === df[i]);
}

// ── stamps / misc ────────────────────────────────────────────────────────────

function sddStamp(s: SddBoardSnapshot): string {
  return JSON.stringify([
    buildTaskGraphFromSddSnapshot(s),
    s.columns ?? [],
    s.tasks.map((task) => [task.id, desiredAssignmentFromSdd(task)]),
  ]);
}

function goalStamp(state: GoalState): string {
  return JSON.stringify([state.title, state.phases ?? []]);
}

function originKey(taskId: string, phaseId?: string): string {
  return phaseId ? `${phaseId}:${taskId}` : taskId;
}

function errMsg(err: unknown): string {
  return errMessage(err);
}
