/**
 * Decisions only a person can give: Done on a card whose worker is still
 * assigned, and a waived goal metric. They are recorded only for a write whose
 * context has `origin: 'person'`. `actor` cannot carry that: it is free text,
 * and an agent may choose it.
 */
import type {
  KanbanAgentAssignment,
  KanbanBoard,
  KanbanEventContext,
  KanbanGoalMetric,
  KanbanTask,
} from '../types.js';

/**
 * Whether a person marked this card done. The mark names the completion it was
 * given for, and a board drops a mark that no longer matches when it is read
 * (`withoutStaleMark`), so it never speaks for a later Done.
 */
export function isDoneByPerson(task: KanbanTask): boolean {
  return (
    task.status === 'completed' &&
    task.completedAt !== undefined &&
    task.doneByPersonAt === task.completedAt
  );
}

export function withoutStaleMark(task: KanbanTask): KanbanTask {
  if (task.doneByPersonAt === undefined || isDoneByPerson(task)) return task;
  const { doneByPersonAt: _stale, ...rest } = task;
  return rest;
}

/**
 * Record a person's Done and close the worker's assignment. What stays is the
 * ownerless routing record a retry leaves too, so a reopened card can be
 * claimed. Managed boards accept work through their lifecycle and are not marked.
 *
 * Returns the assignment that was closed, for the event.
 */
export function recordPersonDone(
  board: KanbanBoard,
  task: KanbanTask,
  wasDone: boolean,
  context: KanbanEventContext,
): KanbanAgentAssignment | undefined {
  if (context.origin !== 'person' || board.lifecycle?.mode === 'managed') return undefined;
  if (wasDone || task.status !== 'completed' || task.completedAt === undefined) return undefined;
  task.doneByPersonAt = task.completedAt;
  const assignment = task.assignment;
  if (assignment?.status !== 'queued' && assignment?.status !== 'running') return undefined;
  const closed = { ...assignment };
  assignment.status = 'assigned';
  delete assignment.agentId;
  delete assignment.subagentId;
  delete assignment.runTaskId;
  delete assignment.leaseId;
  delete assignment.heartbeatAt;
  delete assignment.leaseExpiresAt;
  return closed;
}

export function isWaivedByPerson(metric: KanbanGoalMetric): boolean {
  return metric.status === 'waived' && metric.waivedBy === 'person';
}

function isSameGoal(a: KanbanGoalMetric, b: KanbanGoalMetric): boolean {
  return (
    a.name === b.name && a.target === b.target && a.direction === b.direction && a.unit === b.unit
  );
}

/**
 * Settle who waived `metric` after an edit. A person waives by changing the
 * status to `waived`; saving a metric an agent already waived adopts nothing.
 * An agent that sets the status or changes the goal withdraws the waiver.
 */
export function settleMetricWaiver(
  before: KanbanGoalMetric,
  metric: KanbanGoalMetric,
  statusWritten: boolean,
  context: KanbanEventContext,
): void {
  const byPerson = context.origin === 'person';
  const kept =
    isWaivedByPerson(before) && (byPerson || (!statusWritten && isSameGoal(before, metric)));
  const given = byPerson && before.status !== 'waived';
  if (metric.status === 'waived' && (kept || given)) metric.waivedBy = 'person';
  else delete metric.waivedBy;
}

/** Metrics written as a whole list: a waiver counts only where the card already had it. */
export function withKnownWaivers(
  metrics: readonly KanbanGoalMetric[],
  previous: readonly KanbanGoalMetric[] = [],
): KanbanGoalMetric[] {
  return metrics.map((metric) => {
    const { waivedBy: _waivedBy, ...rest } = metric;
    const known = previous.find((entry) => entry.id === metric.id);
    return known && isWaivedByPerson(known) && rest.status === 'waived' && isSameGoal(known, rest)
      ? { ...rest, waivedBy: 'person' }
      : rest;
  });
}
