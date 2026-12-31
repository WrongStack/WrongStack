/**
 * A task that waits for a person. The gate sends a task here when nothing could
 * judge it: the work is kept and the tasks behind it go on, but only a person
 * can call it done. There is deliberately no agent tool for either decision.
 */
import type { TaskNode } from '@wrongstack/contracts/types';
import type { TaskTracker } from '@wrongstack/core/tasking';

export type SddReviewDecision = 'accept' | 'send_back';

/** Longest note a person can send back with a task. */
export const MAX_REVIEW_NOTE = 4_000;

/** Apply a person's decision. False when the task is not waiting for one. */
export function decideReviewedTask(
  tracker: TaskTracker,
  taskId: string,
  decision: SddReviewDecision,
  note?: string | undefined,
): boolean {
  if (tracker.getNode(taskId)?.status !== 'review') return false;
  if (decision === 'accept') {
    tracker.patchMetadata(taskId, { reviewReason: undefined, reviewNote: undefined });
    tracker.updateNodeStatus(taskId, 'completed', 'accepted by the user');
    return true;
  }
  tracker.patchMetadata(taskId, {
    reviewReason: undefined,
    reviewNote:
      note
        ?.trim()
        .slice(0, MAX_REVIEW_NOTE)
        .replace(/[\uD800-\uDBFF]$/, '') || undefined,
    // The next attempt is judged afresh and has its full retry budget.
    verificationState: undefined,
    verificationDetail: undefined,
    verificationCommandSkipped: undefined,
    retries: 0,
  });
  tracker.updateNodeStatus(taskId, 'pending', 'sent back by the user');
  return true;
}

/** Commits of earlier attempts that are already on the base branch. */
export function mergedAttempts(task: Pick<TaskNode, 'metadata'>): string[] {
  const shas = task.metadata?.['mergedShas'];
  return Array.isArray(shas) ? shas.filter((sha): sha is string => typeof sha === 'string') : [];
}

/** What a worker must know about a task a person sent back. */
export function reworkDirective(task: Pick<TaskNode, 'metadata'>): string[] {
  const note = task.metadata?.['reviewNote'];
  const merged = mergedAttempts(task);
  if (typeof note !== 'string' && merged.length === 0) return [];
  return [
    '',
    '── EARLIER ATTEMPT ──',
    ...(merged.length > 0
      ? [
          `An earlier attempt is already merged (${merged.map((sha) => sha.slice(0, 12)).join(', ')}). Your folder contains it: correct it, do not start over.`,
        ]
      : []),
    ...(typeof note === 'string' ? ['The user reviewed it and sent it back:', note] : []),
  ];
}
