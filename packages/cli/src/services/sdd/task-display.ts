import type { TaskNode } from '@wrongstack/contracts/types';

export function taskStatusIcon(status: TaskNode['status']): string {
  return status === 'completed'
    ? '✅'
    : status === 'in_progress'
      ? '🔄'
      : status === 'failed'
        ? '❌'
        : status === 'blocked'
          ? '🚫'
          : status === 'review'
            ? '👁'
            : '⏳';
}

export function sortTasksForSddDisplay(nodes: readonly TaskNode[]): TaskNode[] {
  const order: Record<string, number> = {
    in_progress: 0,
    pending: 1,
    review: 2,
    blocked: 3,
    failed: 4,
    completed: 5,
  };
  return [...nodes].sort((a, b) => (order[a.status] ?? 6) - (order[b.status] ?? 6));
}
