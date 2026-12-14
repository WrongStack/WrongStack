import type { KanbanBoard } from '@wrongstack/kanban';
import { beforeEach, describe, expect, it } from 'vitest';
import { resetKanbanStore, useKanbanStore } from '../src/kanban/kanban-store';

const now = '2026-01-01T00:00:00.000Z';
function board(id: string): KanbanBoard {
  return {
    id,
    title: id,
    version: 1,
    revision: 1,
    createdAt: now,
    updatedAt: now,
    columns: [{ id: 'todo', title: 'To do', order: 0 }],
    tasks: [],
  };
}

const state = useKanbanStore.getState;
const ok = (type: string, data: unknown) => state().handleResult(type, { success: true, data });
const missing = () =>
  state().handleResult('kanban.get', { success: false, error: 'Board not found: A' });
const remove = () => ok('kanban.delete', { removed: true, boardId: 'A' });

describe('Kanban board deletion across reconnects and late replies', () => {
  beforeEach(() => {
    resetKanbanStore();
    ok('kanban.create', board('B'));
    ok('kanban.create', board('A'));
  });

  it('clears the missing selection and its verification state even if the list refreshed first', () => {
    useKanbanStore.setState({ verificationActivity: { 'A:t': { startedAt: 1 } } });
    ok(
      'kanban.list',
      state().boards.filter((entry) => entry.id === 'B'),
    );
    missing();
    expect(state()).toMatchObject({
      activeBoardId: null,
      activeBoard: null,
      verificationActivity: {},
      boards: [{ id: 'B' }],
      boardTotal: 1,
      loading: false,
    });
  });

  it('removes a missing board without clearing a newer selection or decrementing twice', () => {
    state().setActiveBoardId('B');
    ok('kanban.get', board('B'));
    missing();
    expect(state().boards.map((entry) => entry.id)).toEqual(['B']);
    remove();
    remove();
    expect(state()).toMatchObject({ activeBoardId: 'B', activeBoard: { id: 'B' }, boardTotal: 1 });
  });

  it.each(['full', 'paged'])(
    'keeps A deleted after switching to B and refreshing a %s list',
    (kind) => {
      const stale = state().boards;
      state().sendKanban('kanban.get', { boardId: 'A' });
      state().setActiveBoardId('B');
      ok('kanban.get', board('B'));
      const items = stale.filter((entry) => entry.id === 'B');
      const total = kind === 'full' ? 1 : 12;
      ok('kanban.list', kind === 'full' ? items : { items, total });
      missing();
      const afterMiss = state();
      ok('kanban.get', board('A'));
      ok('kanban.get', { board: board('A') });
      expect(state()).toMatchObject({
        boards: [{ id: 'B' }],
        activeBoardId: 'B',
        activeBoard: { id: 'B' },
        boardTotal: total,
      });
      expect(afterMiss).toMatchObject({ loading: false, error: null, boardTotal: total });
      ok('kanban.list', stale);
      expect(state().boards.map((entry) => entry.id)).toEqual(['B']);
    },
  );

  it('settles a repeated missing reply without removing another board or counting twice', () => {
    remove();
    state().setActiveBoardId('B');
    ok('kanban.get', board('B'));
    state().sendKanban('kanban.get', { boardId: 'A' });
    expect(state().loading).toBe(true);
    missing();
    expect(state()).toMatchObject({
      loading: false,
      error: null,
      activeBoard: { id: 'B' },
      boardTotal: 1,
      orphanedBoardTotal: 1,
    });
  });

  it('does not settle a newer B request or erase its error on late A replies', () => {
    remove();
    state().setActiveBoardId('B');
    state().sendKanban('kanban.get', { boardId: 'B' });
    missing();
    expect(state().loading).toBe(true);
    ok('kanban.get', board('A'));
    expect(state().loading).toBe(true);
    state().handleResult('kanban.get', { success: false, error: 'B unavailable' });
    missing();
    expect(state()).toMatchObject({ loading: false, error: 'B unavailable', activeBoardId: 'B' });
  });

  it.each(['direct', 'broadcast'])('rejects a late %s snapshot after deletion', (kind) => {
    remove();
    ok('kanban.get', kind === 'direct' ? board('A') : { board: board('A') });
    expect(state()).toMatchObject({ boards: [{ id: 'B' }], activeBoard: null, boardTotal: 1 });
  });

  it('keeps stale full and paginated lists from reintroducing a deleted board', () => {
    const items = state().boards;
    remove();
    for (const data of [items, { items, total: 2, activeTotal: 0, orphanedTotal: 2 }]) {
      ok('kanban.list', data);
      expect(state()).toMatchObject({
        boards: [{ id: 'B' }],
        boardTotal: 1,
        orphanedBoardTotal: 1,
      });
    }
  });

  it('does not infer deletion from a different page, a transient error or a failed delete', () => {
    ok('kanban.list', { items: [], total: 2 });
    state().handleResult('kanban.get', { success: false, error: 'Connection closed' });
    expect(state().error).toBe('Connection closed');
    ok('kanban.delete', { boardId: 'A', removed: false });
    ok('kanban.get', { ...board('A'), title: 'Refreshed' });
    expect(state().activeBoard?.title).toBe('Refreshed');
  });

  it('allows a new creation and resets deletion history when the project changes', () => {
    remove();
    ok('kanban.create', board('A'));
    expect(state().activeBoard?.id).toBe('A');
    remove();
    resetKanbanStore();
    state().setActiveBoardId('A');
    ok('kanban.get', board('A'));
    expect(state().activeBoard?.id).toBe('A');
  });
});
