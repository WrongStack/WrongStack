import { describe, expect, it } from 'vitest';
import { buildKanbanWorkbench } from '../src/manager/workbench.js';

describe('Round 10 kanban audit regressions (F3471)', () => {
  it('does not flag failed tasks without an assignment as failed_retryable', () => {
    const now = new Date().toISOString();
    const failedResult = {
      board: { id: 'b1', title: 'B', kind: 'project' },
      task: {
        id: 't1',
        title: 'Fail',
        status: 'failed',
        columnId: 'todo',
        priority: 'medium',
        labels: [],
        notes: [],
        createdAt: now,
        updatedAt: now,
      },
    };
    const wb = buildKanbanWorkbench({
      generatedAt: now,
      projectRoot: '/repo',
      boards: [],
      ready: [],
      active: [],
      queued: [],
      running: [],
      review: [],
      blocked: [],
      completed: [],
      staleLeases: [],
      failed: [failedResult],
    } as never);
    expect(wb.alerts.some((a) => a.kind === 'failed_retryable')).toBe(false);
  });
});
