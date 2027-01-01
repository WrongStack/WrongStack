// SDD run lifecycle — post-run, durable-state operations.
//
// While a run is live, the in-process `SddRunControl` (registered in
// `SddRunRegistry`) owns stop / cleanup / rollback. Once a run finishes the
// registry is cleared and its `WorktreeManager` is gone, so these helpers
// re-derive everything from durable state: a fresh `WorktreeManager` for git
// surgery and the persisted board snapshot for base branch + merged commits.
//
// Used by the CLI/WebUI when there is no active run (e.g. `/sdd rollback` after
// the run already settled, or `/sdd destroy` to wipe the project).

import * as fsp from 'node:fs/promises';
import { hostname } from 'node:os';
import * as path from 'node:path';
import type { TaskGraph } from '@wrongstack/contracts/types';
import { computeTaskProgress } from '@wrongstack/contracts/types/task-graph';
import { TaskTracker } from '@wrongstack/core/tasking';
import { toErrorMessage } from '@wrongstack/core/utils';
import {
  deleteKanbanWorkflowState,
  enqueueKanbanWorkflowCommand,
  kanbanWorkflowId,
  listBoards,
  listKanbanWorkflowStates,
  readKanbanWorkflowState,
  removeBoard,
  writeKanbanWorkflowState,
} from '@wrongstack/kanban';
import { WorktreeManager } from '@wrongstack/worktree';
import { buildBoardTasks, type SddBoardSnapshot, settledStatus } from './board-types.js';
import { isRunOrphaned } from './run-owner.js';
import { SddBoardStore } from './sdd-board-store.js';
import { TaskGraphStore } from './task-graph-store.js';
import { decideReviewedTask, type SddReviewDecision } from './task-review.js';

type SddStateTransport = 'kanban' | 'legacy-file';

async function listSddSnapshots(
  projectRoot: string,
  boardsDir: string,
  transport: SddStateTransport | undefined,
): Promise<SddBoardSnapshot[]> {
  const legacyStore = new SddBoardStore({ baseDir: boardsDir });
  if (transport === 'kanban') {
    const states = await listKanbanWorkflowStates(projectRoot, 'sdd:');
    const snapshots = states
      .map((state) => state.value)
      .filter(isSddBoardSnapshot)
      .sort((a, b) => b.updatedAt - a.updatedAt);
    if (snapshots.length > 0) return snapshots;

    // One-time compatibility migration for runs persisted before workflow state.
    const legacy = await loadLegacySnapshots(legacyStore);
    for (const snapshot of legacy) {
      try {
        await writeKanbanWorkflowState(
          projectRoot,
          kanbanWorkflowId('sdd', snapshot.runId),
          snapshot,
        );
      } catch {
        // Best-effort migration: a failed write leaves the snapshot in legacy
        // store; it will be retried on the next call. Do not let one bad
        // snapshot abort the migration of all remaining ones.
      }
    }
    return legacy;
  }
  return loadLegacySnapshots(legacyStore);
}

async function loadSddSnapshot(
  projectRoot: string,
  boardsDir: string,
  runId: string,
  transport: SddStateTransport | undefined,
): Promise<SddBoardSnapshot | null> {
  const legacyStore = new SddBoardStore({ baseDir: boardsDir });
  if (transport !== 'kanban') return legacyStore.load(runId);
  const state = await readKanbanWorkflowState(projectRoot, kanbanWorkflowId('sdd', runId));
  if (isSddBoardSnapshot(state?.value)) return state.value;
  let legacy;
  try {
    legacy = await legacyStore.load(runId);
  } catch {
    // Legacy store unavailable — return null rather than propagating the
    // exception so callers that check kanban first are not broken by a
    // corrupted legacy file.
    return null;
  }
  if (legacy) {
    await writeKanbanWorkflowState(projectRoot, kanbanWorkflowId('sdd', runId), legacy);
  }
  return legacy;
}

async function loadLegacySnapshots(store: SddBoardStore): Promise<SddBoardSnapshot[]> {
  const snapshots: SddBoardSnapshot[] = [];
  for (const entry of await store.list()) {
    const snapshot = await store.load(entry.runId);
    if (snapshot) snapshots.push(snapshot);
  }
  return snapshots.sort((a, b) => b.updatedAt - a.updatedAt);
}

function isSddBoardSnapshot(value: unknown): value is SddBoardSnapshot {
  if (!value || typeof value !== 'object') return false;
  const snapshot = value as Partial<SddBoardSnapshot>;
  return (
    typeof snapshot.runId === 'string' &&
    typeof snapshot.updatedAt === 'number' &&
    typeof snapshot.status === 'string' &&
    Array.isArray(snapshot.tasks)
  );
}

/** Force-remove every git worktree + branch a previous run left behind. */
export async function cleanupSddWorktrees(projectRoot: string): Promise<{ removed: number }> {
  const wt = new WorktreeManager({ projectRoot });
  return wt.cleanupAllManaged();
}

/**
 * Detect and clean up stale worktrees from a crashed previous run.
 * No-op when the project is clean. Called on SDD/Director boot to
 * prevent orphaned worktrees from conflicting with the next run's
 * `allocate()`.
 *
 * P2 #B6 (sprint2 audit).
 */
export async function cleanupStaleWorktrees(
  projectRoot: string,
): Promise<{ removed: number; detected: number }> {
  const wt = new WorktreeManager({ projectRoot });
  return wt.cleanupStale();
}

export interface CleanupStaleSddOptions {
  projectRoot: string;
  /** Board snapshot dir (`wpaths.projectSddBoards`) — read for the liveness guard. */
  boardsDir: string;
  /** Durable snapshot owner. Legacy remains the default for API compatibility. */
  stateTransport?: SddStateTransport | undefined;
  /** A `running` board updated within this window is treated as live → skip. Default 120_000 (2 min). */
  runningLiveMs?: number | undefined;
  /** A `paused` board updated within this window is treated as live → skip. Default 1_800_000 (30 min). */
  pausedLiveMs?: number | undefined;
  /** Injectable clock for tests. */
  now?: (() => number) | undefined;
}

export interface CleanupStaleSddResult {
  /** True when a sweep ran (orphans were found and removed). */
  swept: boolean;
  removed: number;
  detected: number;
  /** Set when the sweep was skipped because a run appears live. */
  skippedReason?: string | undefined;
}

/**
 * Liveness-guarded stale-worktree sweep for boot + run-start. Worktrees live
 * under `<projectRoot>/.wrongstack/worktrees` and a sweep force-removes ALL of
 * them — so it must NEVER run under a genuinely live run (possibly in another
 * process). The guard reads every `running` or `paused` board. A run of this
 * machine is live exactly as long as its process is, however long it is silent.
 * Without that proof (no owner on record, or another machine) a board updated
 * within `runningLiveMs` / `pausedLiveMs` is treated as live. A crashed run
 * leaves its board frozen as `running` and is correctly swept. Any other status
 * (completed / failed / stopped / deadlocked / idle) is always sweepable.
 * Never throws — best-effort cleanup.
 */
export async function cleanupStaleSddWorktrees(
  opts: CleanupStaleSddOptions,
): Promise<CleanupStaleSddResult> {
  const skippedReason = await sddRunLiveReason(opts);
  if (skippedReason) return { swept: false, removed: 0, detected: 0, skippedReason };
  try {
    const wt = new WorktreeManager({ projectRoot: opts.projectRoot });
    const { removed, detected } = await wt.cleanupStale();
    return { swept: detected > 0, removed, detected };
  } catch {
    return { swept: false, removed: 0, detected: 0 };
  }
}

/**
 * Why managed worktrees must not be touched right now — a run in ANY process
 * appears live or paused per its board — or `undefined` when they may
 * be. Fails closed when the board state cannot be read. Shared by the bulk
 * stale sweep and per-worktree remove/merge so both honour the same guard.
 */
export async function sddRunLiveReason(
  opts: Pick<
    CleanupStaleSddOptions,
    'projectRoot' | 'boardsDir' | 'stateTransport' | 'runningLiveMs' | 'pausedLiveMs' | 'now'
  >,
): Promise<string | undefined> {
  const now = opts.now?.() ?? Date.now();
  let boards: SddBoardSnapshot[];
  try {
    boards = await listSddSnapshots(opts.projectRoot, opts.boardsDir, opts.stateTransport);
  } catch {
    // A failed authoritative-state read cannot prove that no run is live.
    // Fail closed instead of force-removing another process's worktrees.
    return 'SDD workflow state is unavailable';
  }
  for (const board of boards) {
    if (!isLive(board)) continue;
    const paused = board.status === 'paused';
    const window = paused ? (opts.pausedLiveMs ?? 1_800_000) : (opts.runningLiveMs ?? 120_000);
    if (board.owner?.host !== hostname() && now - board.updatedAt >= window) continue;
    return paused ? 'a run is paused' : 'a run appears live (running)';
  }
  return undefined;
}

export interface RollbackFromDiskOptions {
  projectRoot: string;
  /** Directory holding persisted board snapshots (`wpaths.projectSddBoards`). */
  boardsDir: string;
  /** Specific run to roll back. Omit → the most recently updated board. */
  runId?: string | undefined;
  /** Durable snapshot owner. Legacy remains the default for API compatibility. */
  stateTransport?: SddStateTransport | undefined;
}

/**
 * Roll back a finished run's merged commits by reading its persisted board
 * snapshot (base branch + commit SHAs) and reverting each. History-preserving;
 * refuses on a dirty tree or revert conflict (surfaced in `reason`). Returns
 * `ok:false` with a reason when there is no board, no base branch, or nothing to
 * revert.
 */
export async function rollbackSddRunFromDisk(
  opts: RollbackFromDiskOptions,
): Promise<{ ok: boolean; reverted: number; reason?: string }> {
  const snapshots = await listSddSnapshots(opts.projectRoot, opts.boardsDir, opts.stateTransport);
  const runId = opts.runId ?? snapshots[0]?.runId;
  if (!runId) return { ok: false, reverted: 0, reason: 'no SDD board found to roll back' };

  const snap =
    snapshots.find((snapshot) => snapshot.runId === runId) ??
    (await loadSddSnapshot(opts.projectRoot, opts.boardsDir, runId, opts.stateTransport));
  if (!snap) return { ok: false, reverted: 0, reason: `board "${runId}" not found` };
  if (!snap.baseBranch) {
    return {
      ok: false,
      reverted: 0,
      reason: 'this run did not record a base branch (no worktree run)',
    };
  }
  const shas = (snap.mergedCommits ?? []).map((c) => c.sha);
  if (shas.length === 0) {
    return { ok: false, reverted: 0, reason: 'no merged commits recorded for this run' };
  }

  const wt = new WorktreeManager({ projectRoot: opts.projectRoot });
  return wt.revertCommits(snap.baseBranch, shas);
}

export interface DestroySddProjectOptions {
  projectRoot: string;
  /** Resolved wstack paths to delete. */
  paths: {
    projectSpecs: string;
    projectTaskGraphs: string;
    projectSddSession: string;
    projectSddBoards: string;
  };
  /**
   * Also revert this run's already-merged squash commits (history-preserving
   * `git revert`) BEFORE deleting the board that records them. Off by default —
   * a plain destroy wipes worktrees + artifacts but leaves merged commits on the
   * base branch (un-merged worktree work is destroyed regardless, since its
   * branch is force-removed). When on and the working tree is dirty, the revert
   * is refused and surfaced in `revertReason` (the destroy still proceeds).
   */
  revertMerged?: boolean | undefined;
  /** Which run's merged commits to revert. Omit → the most recently updated board. */
  runId?: string | undefined;
  /** Durable snapshot owner. Legacy remains the default for API compatibility. */
  stateTransport?: SddStateTransport | undefined;
}

export interface DestroySddProjectResult {
  worktreesRemoved: number;
  /** Human labels of the artifacts that were deleted. */
  deleted: string[];
  /** Number of merged commits reverted (only when `revertMerged` was set). */
  reverted: number;
  /** Whether the optional merged-commit revert succeeded (undefined → not requested). */
  revertOk?: boolean | undefined;
  /** Why the revert did not fully apply (dirty tree, conflict, nothing to revert). */
  revertReason?: string | undefined;
}

/**
 * Destroy an SDD project: optionally revert its merged commits, then clean every
 * worktree + branch, then delete the on-disk artifacts (specs, task-graphs,
 * session, boards). The revert is opt-in (`revertMerged`) and runs FIRST — it
 * reads the board snapshot that the artifact deletion removes. Best-effort: a
 * missing path is simply skipped. The caller is responsible for stopping any
 * active run first.
 */
export async function destroySddProject(
  opts: DestroySddProjectOptions,
): Promise<DestroySddProjectResult> {
  // 1. Optional merged-commit revert — must read the board before we delete it.
  let reverted = 0;
  let revertOk: boolean | undefined;
  let revertReason: string | undefined;
  if (opts.revertMerged) {
    const r = await rollbackSddRunFromDisk({
      projectRoot: opts.projectRoot,
      boardsDir: opts.paths.projectSddBoards,
      runId: opts.runId,
      stateTransport: opts.stateTransport,
    }).catch((err) => ({ ok: false, reverted: 0, reason: toErrorMessage(err) }));
    reverted = r.reverted;
    revertOk = r.ok;
    revertReason = r.reason;
  }

  // 2. Force-remove every worktree + branch (incl. un-merged work).
  const { removed } = await cleanupSddWorktrees(opts.projectRoot).catch(() => ({ removed: 0 }));

  // 3. Delete the on-disk artifacts.
  const deleted: string[] = [];
  const rmDir = async (dir: string, label: string) => {
    try {
      await fsp.rm(dir, { recursive: true, force: true });
      deleted.push(label);
    } catch {
      // already gone
    }
  };
  const rmFile = async (file: string, label: string) => {
    try {
      await fsp.unlink(file);
      deleted.push(label);
    } catch {
      // already gone
    }
  };

  await rmFile(opts.paths.projectSddSession, 'session');
  // Legacy WebUI wizard path (pre-unification) — keep destroy thorough.
  await rmFile(
    path.join(path.dirname(opts.paths.projectSddSession), 'sdd-wizard-session.json'),
    'wizard-session',
  );
  await rmDir(opts.paths.projectSpecs, 'specs');
  await rmDir(opts.paths.projectTaskGraphs, 'task-graphs');
  await rmDir(opts.paths.projectSddBoards, 'boards');

  if (opts.stateTransport === 'kanban') {
    // The listing is one page (the server defaults to 100): a project with
    // more runs kept every state past it. Page until no unseen state is left;
    // each id is tried once, so a delete that does not stick cannot spin.
    let removedStates = 0;
    const attempted = new Set<string>();
    for (;;) {
      const states = await listKanbanWorkflowStates(opts.projectRoot, 'sdd:', 1000).catch(() => []);
      const fresh = states.filter((state) => !attempted.has(state.workflowId));
      if (fresh.length === 0) break;
      for (const state of fresh) {
        attempted.add(state.workflowId);
        if (
          await deleteKanbanWorkflowState(opts.projectRoot, state.workflowId).catch(() => false)
        ) {
          removedStates++;
        }
      }
    }
    if (removedStates > 0) deleted.push(`workflow-states(${removedStates})`);
  }

  // 4. Drop KanbanRunMirror boards tagged `sdd` so the Kanban view does not
  // keep stale run cards after the project is wiped.
  try {
    const mirrors = (await listBoards(opts.projectRoot)).filter((b) => b.tags?.includes('sdd'));
    let mirrorsRemoved = 0;
    for (const b of mirrors) {
      if (await removeBoard(opts.projectRoot, b.id)) mirrorsRemoved++;
    }
    if (mirrorsRemoved > 0) deleted.push(`kanban-mirrors(${mirrorsRemoved})`);
  } catch {
    // Kanban store missing / unreadable — destroy still succeeded on SDD artifacts.
  }

  return { worktreesRemoved: removed, deleted, reverted, revertOk, revertReason };
}

/** Lifecycle operation kinds shared by every surface (WebUI / TUI / CLI). */
export type SddLifecycleOp = 'cleanup_worktrees' | 'rollback' | 'destroy';

export interface SddLifecycleOptions {
  projectRoot: string;
  /** Resolved wstack paths (required for `destroy`; boards dir is enough for `rollback`). */
  paths: {
    projectSpecs: string;
    projectTaskGraphs: string;
    projectSddSession: string;
    projectSddBoards: string;
  };
  /** Target a specific run (rollback / destroy). Omit → most recently updated board. */
  runId?: string | undefined;
  /** `destroy` only: also revert merged commits before wiping. */
  revertMerged?: boolean | undefined;
  /** Durable snapshot owner. Legacy remains the default for API compatibility. */
  stateTransport?: SddStateTransport | undefined;
}

/** Uniform result for any lifecycle op — drives identical UI wording everywhere. */
export interface SddLifecycleResult {
  op: SddLifecycleOp;
  ok: boolean;
  /** Worktrees removed (cleanup_worktrees / destroy). */
  removed?: number | undefined;
  /** Merged commits reverted (rollback / destroy with revertMerged). */
  reverted?: number | undefined;
  /** Artifact labels deleted (destroy). */
  deleted?: string[] | undefined;
  /** Failure / partial reason, surfaced verbatim in the UI. */
  reason?: string | undefined;
}

/**
 * Apply a post-run SDD lifecycle operation from durable state and return a uniform result.
 * The single entry point shared by the WebUI board handler, the TUI overlay, and
 * the CLI `/sdd` host so every surface reports the same thing. The caller must
 * ensure no run is active (these operate on git + on-disk state, not the live
 * run) — `cleanup`/`destroy` force-remove worktrees, `rollback` refuses on a
 * dirty tree. Never throws.
 */
export async function applySddLifecycle(
  op: SddLifecycleOp,
  opts: SddLifecycleOptions,
): Promise<SddLifecycleResult> {
  try {
    if (op === 'cleanup_worktrees') {
      const { removed } = await cleanupSddWorktrees(opts.projectRoot);
      return { op, ok: true, removed };
    }
    if (op === 'rollback') {
      const r = await rollbackSddRunFromDisk({
        projectRoot: opts.projectRoot,
        boardsDir: opts.paths.projectSddBoards,
        runId: opts.runId,
        stateTransport: opts.stateTransport,
      });
      return { op, ok: r.ok, reverted: r.reverted, reason: r.reason };
    }
    // destroy
    const r = await destroySddProject({
      projectRoot: opts.projectRoot,
      paths: opts.paths,
      revertMerged: opts.revertMerged,
      runId: opts.runId,
      stateTransport: opts.stateTransport,
    });
    return {
      op,
      // The wipe itself is best-effort and always "ok"; a requested-but-refused
      // revert is surfaced via reason without failing the destroy.
      ok: true,
      removed: r.worktreesRemoved,
      reverted: r.reverted,
      deleted: r.deleted,
      reason: r.revertOk === false ? r.revertReason : undefined,
    };
  } catch (err) {
    return { op, ok: false, reason: toErrorMessage(err) };
  }
}

export interface SddReviewOptions {
  projectRoot: string;
  paths: { projectTaskGraphs: string; projectSddBoards: string };
  runId?: string | undefined;
  taskId: string;
  decision: SddReviewDecision;
  /** With `send_back`: what the next attempt has to do differently. */
  note?: string | undefined;
  stateTransport?: SddStateTransport | undefined;
}

export interface SddReviewResult {
  ok: boolean;
  taskId: string;
  decision: SddReviewDecision;
  reason?: string | undefined;
  /** Nothing was changed: the run is active and must get the decision through its queue. */
  live?: boolean | undefined;
  /** Nothing works on the task until the graph is started again. */
  needsRun?: boolean | undefined;
  /** The board after the decision; already stored. */
  snapshot?: SddBoardSnapshot | undefined;
}

/**
 * A person's answer to a task in review of a run that ENDED. Nothing drains the
 * run's command queue any more, so the stored graph and board are changed here.
 * A live run must get the command through its queue instead: it holds the graph
 * in memory and would overwrite this. That also holds for a newer live run of
 * the same graph ("run again"), so its queue gets the decision. Never throws.
 */
export async function applySddReviewDecision(opts: SddReviewOptions): Promise<SddReviewResult> {
  const { taskId, decision } = opts;
  const refuse = (reason: string): SddReviewResult => ({ ok: false, taskId, decision, reason });
  try {
    const boardsDir = opts.paths.projectSddBoards;
    const board = opts.runId
      ? await loadSddSnapshot(opts.projectRoot, boardsDir, opts.runId, opts.stateTransport)
      : (await listSddSnapshots(opts.projectRoot, boardsDir, opts.stateTransport))[0];
    if (!board) return refuse('The board of this run was not found.');
    if (isLive(board)) return { ...refuse('The run is still active.'), live: true };
    const newer = (await listSddSnapshots(opts.projectRoot, boardsDir, opts.stateTransport)).find(
      (other) => other.graphId === board.graphId && other.owner && isLive(other),
    );
    if (newer) {
      await enqueueReview(opts, newer.runId);
      return { ok: true, taskId, decision };
    }
    const store = new TaskGraphStore({ baseDir: opts.paths.projectTaskGraphs });
    let saveError: unknown;
    const tracker = new TaskTracker({
      store,
      onPersistError: (error) => {
        saveError ??= error;
      },
    });
    const graph = await tracker.loadGraph(board.graphId);
    if (!graph) return refuse('The task graph of this run was not found.');
    tracker.setReviewUnblocks(true);
    if (!decideReviewedTask(tracker, taskId, decision, opts.note)) {
      return refuse('This task is no longer waiting for a review.');
    }
    await tracker.flushPersistence();
    if (saveError) return refuse(`The decision could not be saved: ${toErrorMessage(saveError)}`);
    const snapshot = await refreshSddBoard(opts, board, graph, {
      taskId,
      text: decision === 'accept' ? 'accepted by you' : 'sent back by you',
    });
    return { ok: true, taskId, decision, needsRun: decision === 'send_back', snapshot };
  } catch (error) {
    return refuse(toErrorMessage(error));
  }
}

async function enqueueReview(opts: SddReviewOptions, runId: string): Promise<void> {
  const type = opts.decision === 'accept' ? 'accept_task' : 'send_back_task';
  const payload = { taskId: opts.taskId, note: opts.note };
  if (opts.stateTransport === 'kanban') {
    await enqueueKanbanWorkflowCommand(opts.projectRoot, kanbanWorkflowId('sdd', runId), {
      type,
      payload,
    });
  } else {
    const store = new SddBoardStore({ baseDir: opts.paths.projectSddBoards });
    await store.appendControl(runId, { ts: Date.now(), type, payload });
  }
}

/** A crashed run leaves "running" behind; its board belongs to nobody any more. */
function isLive(board: SddBoardSnapshot): boolean {
  return (board.status === 'running' || board.status === 'paused') && !isRunOrphaned(board);
}

/** Store the board of an ended run again from its changed graph. */
export async function refreshSddBoard(
  opts: Pick<SddReviewOptions, 'projectRoot' | 'paths' | 'stateTransport'>,
  board: SddBoardSnapshot,
  graph: TaskGraph,
  event?: { taskId: string; text: string } | undefined,
): Promise<SddBoardSnapshot> {
  const progress = computeTaskProgress(graph);
  const { tasks, columns } = buildBoardTasks(graph);
  const task = tasks.find((candidate) => candidate.id === event?.taskId);
  const now = Date.now();
  const snapshot: SddBoardSnapshot = {
    ...board,
    tasks,
    columns,
    progress,
    // Open work and no run: "stopped", not the "completed" from before.
    status: settledStatus(progress, progress.failed > 0 ? 'failed' : 'stopped'),
    updatedAt: Math.max(now, board.updatedAt + 1),
    feed: [
      ...(event
        ? [
            {
              ts: now,
              kind: 'review' as const,
              taskId: event.taskId,
              ...(task ? { taskShortId: task.shortId } : {}),
              text: `${task ? `${task.shortId} ${task.title}` : 'task'} ${event.text}`,
            },
          ]
        : []),
      ...(board.feed ?? []),
    ].slice(0, 60),
  };
  if (opts.stateTransport === 'kanban') {
    await writeKanbanWorkflowState(
      opts.projectRoot,
      kanbanWorkflowId('sdd', board.runId),
      snapshot,
    );
  } else {
    await new SddBoardStore({ baseDir: opts.paths.projectSddBoards }).saveSnapshot(snapshot);
  }
  return snapshot;
}

/**
 * The terminal changed the graph itself (`/sdd done`, `/sdd return`): bring the
 * board of its last ended run up to date. A live board belongs to its run.
 */
export async function syncSddBoard(
  opts: Pick<SddReviewOptions, 'projectRoot' | 'paths' | 'stateTransport' | 'runId'>,
  graph: TaskGraph,
): Promise<SddBoardSnapshot | undefined> {
  if (!opts.runId) return undefined;
  const board = await loadSddSnapshot(
    opts.projectRoot,
    opts.paths.projectSddBoards,
    opts.runId,
    opts.stateTransport,
  );
  if (!board || board.graphId !== graph.id || isLive(board)) {
    return undefined;
  }
  return refreshSddBoard(opts, board, graph);
}
