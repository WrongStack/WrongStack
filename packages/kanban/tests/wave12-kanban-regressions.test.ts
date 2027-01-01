import { describe, expect, it } from 'vitest';
import { validateManagedTaskTransition } from '../src/manager/lifecycle/task-transition.js';
import { classifyTaskForQueue } from '../src/manager/task-classifier.js';
import { createTaskObject } from '../src/manager/task-factory.js';
import { BoundedProcessOutput } from '../src/verification/command-security.js';
import {
  SystemOneVerifierPlugin,
  setKanbanCriterionJudge,
} from '../src/verification/plugins/system-one.js';

describe('Wave 12C kanban regressions (F1175-F1179)', () => {
  it('F1175: BoundedProcessOutput sanitizes NaN, negative, and fractional maxBytes', () => {
    const a = new BoundedProcessOutput(Number.NaN);
    a.append('hello');
    expect(a.toString()).toBe('hello');
    const b = new BoundedProcessOutput(-5);
    b.append('');
    expect(b.toString()).toBe('');
    const c = new BoundedProcessOutput(2.5);
    c.append('hello');
    expect(c.retainedBytes).toBe(2);
  });

  it('F1176: validateManagedTaskTransition uses exact child ID lookup and does not throw on ambiguous prefix', () => {
    const parent = {
      id: 'parent-1',
      title: 'Parent',
      columnId: 'review',
      order: 0,
      priority: 'medium',
      status: 'review',
      childTaskIds: ['t-'],
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
    };
    const board = {
      id: 'b1',
      name: 'Board',
      lifecycle: {
        mode: 'managed',
        columns: {
          backlog: 'backlog',
          todo: 'todo',
          running: 'running',
          review: 'review',
          done: 'done',
        },
      },
      columns: [
        { id: 'backlog', name: 'Backlog', order: 0 },
        { id: 'todo', name: 'Todo', order: 1 },
        { id: 'running', name: 'Running', order: 2 },
        { id: 'review', name: 'Review', order: 3 },
        { id: 'done', name: 'Done', order: 4 },
      ],
      tasks: [
        parent,
        {
          id: 't-1',
          title: 'T1',
          columnId: 'done',
          order: 0,
          priority: 'medium',
          status: 'completed',
          createdAt: '',
          updatedAt: '',
        },
        {
          id: 't-2',
          title: 'T2',
          columnId: 'done',
          order: 1,
          priority: 'medium',
          status: 'completed',
          createdAt: '',
          updatedAt: '',
        },
      ],
    };
    const issues = validateManagedTaskTransition(
      board as never,
      parent as never,
      { to: 'done', actor: 'alice', comment: 'ok', action: 'accepted' } as never,
    );
    expect(issues.some((i) => i.code === 'parent-child-incomplete')).toBe(true);
  });

  it('F1177: createTaskObject ignores NaN existing orders and NaN input.order', () => {
    const board = {
      id: 'b1',
      name: 'Board',
      columns: [{ id: 'backlog', name: 'Backlog', order: 0 }],
      tasks: [
        {
          id: 't1',
          title: 'T1',
          columnId: 'backlog',
          order: Number.NaN,
          priority: 'medium',
          status: 'todo',
        },
      ],
    };
    expect(
      Number.isFinite(
        createTaskObject(board as never, { title: 'Next', columnId: 'backlog' }).order,
      ),
    ).toBe(true);
    expect(
      Number.isFinite(
        createTaskObject(board as never, { title: 'Next', columnId: 'backlog', order: Number.NaN })
          .order,
      ),
    ).toBe(true);
  });

  it('F1178: classifyTaskForQueue keeps heartbeat warning when now is invalid or heartbeatIntervalMs is NaN', () => {
    const board = {
      id: 'b1',
      name: 'Board',
      columns: [{ id: 'in_progress', name: 'In Progress', order: 0 }],
      tasks: [],
    };
    const task = {
      id: 't1',
      title: 'Running',
      columnId: 'in_progress',
      order: 0,
      priority: 'medium',
      status: 'in_progress',
      assignment: {
        status: 'running',
        leaseId: 'l1',
        leaseExpiresAt: new Date(Date.now() + 5_000).toISOString(),
      },
    };
    expect(
      classifyTaskForQueue(board as never, task as never, {
        now: 'not-a-date',
        heartbeatIntervalMs: 60_000,
      }).reasons.some((r) => r.includes('heartbeat')),
    ).toBe(true);
    expect(
      classifyTaskForQueue(board as never, task as never, {
        now: new Date().toISOString(),
        heartbeatIntervalMs: Number.NaN,
      }).reasons.some((r) => r.includes('heartbeat')),
    ).toBe(true);
  });

  it('F1179: SystemOneVerifierPlugin rejects invalid passAt and degrades to skipped when gitDiffForFiles throws', async () => {
    setKanbanCriterionJudge(() => async () => ({ probability: 0 }));
    try {
      const check = { id: 'c1', description: 'works', type: 'agent' };
      const baseCtx = {
        diffSince: async () => [{ path: 'src/a.ts' }],
        gitStatus: async () => ({ files: [] }),
        gitDiffForFiles: async () => '+diff',
      };
      const res1 = await new SystemOneVerifierPlugin({ passAt: -0.1 }).verify(
        check as never,
        baseCtx as never,
      );
      expect(res1.status).toBe('failed');
      const res2 = await new SystemOneVerifierPlugin().verify(
        check as never,
        {
          ...baseCtx,
          gitDiffForFiles: async () => {
            throw new Error('diff failed');
          },
        } as never,
      );
      expect(res2.status).toBe('skipped');
    } finally {
      setKanbanCriterionJudge(undefined);
    }
  });
});
