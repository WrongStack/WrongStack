import { describe, expect, it } from 'vitest';
import { compareTasksForWork } from '../src/manager/_internal.js';
import {
  cloneContractGraphForBoard,
  evaluateContractGraph,
} from '../src/manager/contract-graph.js';
import type { KanbanTask } from '../src/types.js';

function makeTask(id: string, priority: string, extra: Record<string, unknown> = {}): KanbanTask {
  return {
    id,
    title: id,
    status: 'todo',
    columnId: 'todo',
    order: 0,
    priority,
    createdAt: '2026-01-01T00:00:00.000Z',
    ...extra,
  } as unknown as KanbanTask;
}

describe('Wave 4 Kanban regressions (F982, F983)', () => {
  it('F982: compareTasksForWork is reflexive and transitive across hierarchy roles', () => {
    const parent = makeTask('P', 'critical', { childTaskIds: ['C'] });
    const standalone = makeTask('S', 'medium');
    const child = makeTask('C', 'low', { parentTaskId: 'P' });
    const middle = makeTask('M', 'medium', { parentTaskId: 'P', childTaskIds: ['GC'] });

    expect(compareTasksForWork(middle, middle)).toBe(0);
    const w1 = [parent, standalone, child].sort(compareTasksForWork)[0];
    const w2 = [child, parent, standalone].sort(compareTasksForWork)[0];
    const w3 = [standalone, child, parent].sort(compareTasksForWork)[0];
    expect(w1?.id).toBe('C');
    expect(w2?.id).toBe('C');
    expect(w3?.id).toBe('C');
  });

  it('F983: cloneContractGraphForBoard does not enable strict enforcement on target when cloned graph is empty', () => {
    const source: Record<string, unknown> = {
      id: 'src',
      contractGraph: {
        version: 1,
        enforcement: 'strict',
        nodes: [],
        edges: [],
        updatedAt: '2026-01-01T00:00:00.000Z',
      },
    };
    const target: Record<string, unknown> = {
      id: 'dst',
      tasks: [{ id: 't1', title: 'Plain task', columnId: 'todo', order: 0 }],
    };
    cloneContractGraphForBoard(source as never, target as never, new Map());
    expect(target.contractGraph).toBeUndefined();
    const gate = evaluateContractGraph(target as never, 't1');
    expect(gate.allowed).toBe(true);
  });
});
