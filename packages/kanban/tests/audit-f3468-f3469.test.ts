import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import { describe, expect, it } from 'vitest';
import { kanbanRecordAdapter } from '../src/server/record-adapter.js';
import { SqliteKanbanStorage } from '../src/server/sqlite-storage.js';

describe('Round 8 kanban audit regressions (F3468, F3469)', () => {
  it('rejects invalid board ids in SqliteKanbanStorage.writeBoard (F3468)', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'ws-f3468-test-'));
    try {
      const storage = await SqliteKanbanStorage.open(dir);
      try {
        const now = new Date().toISOString();
        await expect(
          storage.writeBoard({
            id: '../bad',
            title: 'X',
            columns: [],
            tasks: [],
            createdAt: now,
            updatedAt: now,
            version: 1,
          } as never),
        ).rejects.toThrow(/invalid/i);
        expect(await storage.listBoardIds()).not.toContain('../bad');
      } finally {
        storage.close();
      }
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('deletes kanban_events when applying a board tombstone (F3469)', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'ws-f3469-test-'));
    try {
      const storage = await SqliteKanbanStorage.open(dir);
      try {
        const now = new Date().toISOString();
        await storage.writeBoard({
          id: 'board-1',
          title: 'B',
          kind: 'project',
          columns: [],
          tasks: [],
          createdAt: now,
          updatedAt: now,
          version: 1,
          revision: 1,
        } as never);
        await storage.appendEvent('board-1', {
          id: 'ev-1',
          boardId: 'board-1',
          type: 'board.created',
          at: now,
          actor: { kind: 'system' },
        } as never);

        const db = (storage as unknown as { db: DatabaseSync }).db;
        const adapter = kanbanRecordAdapter({ db, writeBoardRow: () => {} } as never);
        adapter.apply('board-1', { heads: [], conflict: false, value: null }, 'merge');

        const boards = (
          db.prepare('SELECT COUNT(*) AS n FROM kanban_boards WHERE id=?').get('board-1') as {
            n: number;
          }
        ).n;
        const events = (
          db.prepare('SELECT COUNT(*) AS n FROM kanban_events WHERE board_id=?').get('board-1') as {
            n: number;
          }
        ).n;
        expect(boards).toBe(0);
        expect(events).toBe(0);
      } finally {
        storage.close();
      }
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
