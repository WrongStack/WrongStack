import { describe, expect, it } from 'vitest';
import { resetKanbanStore, useKanbanStore } from '../src/kanban/kanban-store.js';

describe('kanban-store column-array handleResult guard (F3164)', () => {
  it('does not wipe board columns on empty or non-column kanban.task.ready replies while preserving kanban.column.* updates', () => {
    resetKanbanStore();
    const store = useKanbanStore.getState();
    store.setActiveBoardId('b1');
    store.handleResult('kanban.get', {
      success: true,
      data: {
        id: 'b1',
        title: 'Sprint',
        columns: [
          { id: 'backlog', title: 'Backlog', order: 0 },
          { id: 'done', title: 'Done', order: 1 },
        ],
        tasks: [],
        createdAt: '2026-01-01T00:00:00Z',
        updatedAt: '2026-01-01T00:00:00Z',
      },
    });

    useKanbanStore.getState().handleResult('kanban.task.ready', { success: true, data: [] });
    expect(useKanbanStore.getState().activeBoard?.columns).toHaveLength(2);

    useKanbanStore.getState().handleResult('kanban.task.ready', {
      success: true,
      data: [{ id: 'task-1', boardId: 'b1' }],
    });
    expect(useKanbanStore.getState().activeBoard?.columns).toHaveLength(2);

    useKanbanStore.getState().handleResult('kanban.column.add', {
      success: true,
      data: [
        { id: 'backlog', title: 'Backlog', order: 0 },
        { id: 'doing', title: 'Doing', order: 1 },
        { id: 'done', title: 'Done', order: 2 },
      ],
    });
    expect(useKanbanStore.getState().activeBoard?.columns).toHaveLength(3);
  });
});
