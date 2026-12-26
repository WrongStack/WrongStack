import {
  type DispatchLogEntry,
  type DispatchOutcomeStatus,
  recordDispatch,
  recordDispatchOutcome,
} from '@wrongstack/agent-catalog';
import type { EventBus } from '@wrongstack/contracts/kernel';

/**
 * The slice of the Director the recorder reads. Structural on purpose: the
 * real Director satisfies it, and tests can supply a typed fake without a
 * double assertion.
 */
export interface DispatchOutcomeDirectorPort {
  usage: {
    snapshot(): {
      perSubagent: Record<
        string,
        | { cost?: number | undefined; provider?: string | undefined; model?: string | undefined }
        | undefined
      >;
    };
  };
  resolvedModelFor(
    subagentId: string,
  ): { provider?: string | undefined; model?: string | undefined } | undefined;
}

/**
 * Workers remembered for outcome joining. A routed worker's tasks finish well
 * within this many later spawns; the cap only keeps a session that spawns for
 * days from growing the map without bound.
 */
const MAX_TRACKED_WORKERS = 1_000;

/**
 * Routing telemetry with outcomes: every routed spawn is recorded as before,
 * and each task its worker finishes adds an outcome line (status, this task's
 * spend, the model it actually ran on) that `/fleet routing` joins back.
 *
 * Only workers that went through `onSpawnRouted` are followed — the leader's
 * own `delegate` / `spawn_subagent` calls. Companions, auto-review and other
 * host-spawned workers never had a routing decision to grade.
 */
export function createDispatchOutcomeRecorder(opts: {
  events: EventBus;
  director: () => DispatchOutcomeDirectorPort | undefined;
  projectRoot: string;
}): { onSpawnRouted(entry: DispatchLogEntry): void; dispose(): void } {
  // subagentId → role, the spend already attributed to earlier tasks (so a
  // reused worker's outcome carries its own task's cost, not the running sum),
  // and the last status graded per task. One task can reach this listener more
  // than once: the runner emits on its own completion and the host lifecycle
  // bridge emits again from the Director's `task.completed`; a terminate can
  // fire both within milliseconds. Identical repeats are dropped (one stopped
  // task once wrote three outcome lines). A DIFFERENT status for the same task
  // is a correction, not a repeat: the runner emits `success` before its
  // empty-response / unrecovered-tool guards run, and the Director finalizes
  // the same task `failed` afterwards — the correction must reach the log, and
  // `summarizeDispatchLog` keeps the last line per (subagentId, taskId).
  const tracked = new Map<
    string,
    {
      role: string;
      costSeen: number;
      lastGraded?: string | undefined;
      gradedTasks: Map<
        string,
        { status: DispatchOutcomeStatus; costBefore: number; costUsd: number | undefined }
      >;
    }
  >();

  const off = opts.events.on('subagent.task_completed', (e) => {
    const worker = tracked.get(e.subagentId);
    if (!worker) return;
    const taskId = typeof e.taskId === 'string' && e.taskId.length > 0 ? e.taskId : undefined;
    const gradedTasks = worker.gradedTasks;
    const priorGrade = taskId !== undefined ? gradedTasks.get(taskId) : undefined;
    if (priorGrade && priorGrade.status === e.status) return;
    const director = opts.director();
    const usage = director?.usage.snapshot().perSubagent[e.subagentId];
    const resolved = director?.resolvedModelFor(e.subagentId);
    const cost = usage?.cost;
    const finiteCost = typeof cost === 'number' && Number.isFinite(cost) ? cost : undefined;
    // A correction keeps the task's own spend. While it is the worker's latest
    // task, that is everything since its start; afterwards the total belongs to
    // later tasks too, so the amount recorded first stands.
    const isLatest = !priorGrade || worker.lastGraded === taskId;
    const baseCost = priorGrade ? priorGrade.costBefore : worker.costSeen;
    const taskCost = !isLatest
      ? priorGrade?.costUsd
      : finiteCost !== undefined
        ? Math.max(0, finiteCost - baseCost)
        : undefined;
    if (isLatest && finiteCost !== undefined) worker.costSeen = finiteCost;
    if (isLatest) worker.lastGraded = taskId;
    if (taskId !== undefined) {
      gradedTasks.set(taskId, { status: e.status, costBefore: baseCost, costUsd: taskCost });
    }
    recordDispatchOutcome(
      {
        at: new Date().toISOString(),
        subagentId: e.subagentId,
        ...(taskId !== undefined ? { taskId } : {}),
        role: worker.role,
        status: e.status,
        durationMs: e.durationMs,
        costUsd: taskCost,
        provider: resolved?.provider ?? usage?.provider,
        model: resolved?.model ?? usage?.model,
      },
      opts.projectRoot,
    );
  });

  return {
    onSpawnRouted(entry) {
      recordDispatch(entry, opts.projectRoot);
      if (!entry.subagentId) return;
      tracked.set(entry.subagentId, { role: entry.role, costSeen: 0, gradedTasks: new Map() });
      if (tracked.size > MAX_TRACKED_WORKERS) {
        const oldest = tracked.keys().next().value;
        if (oldest !== undefined) tracked.delete(oldest);
      }
    },
    dispose: off,
  };
}
