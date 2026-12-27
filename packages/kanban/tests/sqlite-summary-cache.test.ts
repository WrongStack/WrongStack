import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it, vi } from 'vitest';
import { SqliteKanbanStorage } from '../src/server/sqlite-storage.js';
import { createBoardObject, listBoardSummaries } from '../src/storage.js';
import { installKanbanStorageBackend } from '../src/storage-backend.js';

it('reuses unchanged summaries without decoding task payloads and sees local and external writes', async () => {
  const root = await mkdtemp(join(tmpdir(), 'kanban-summary-'));
  const store = await SqliteKanbanStorage.open(root);
  const release = installKanbanStorageBackend(root, store);
  try {
    const board = createBoardObject({ title: 'original' });
    await store.writeBoard(board);
    const first = await listBoardSummaries(root);
    expect(first[0]?.title).toBe('original');
    expect.assert(first[0]);
    first[0].title = 'caller mutation';
    const parse = vi.spyOn(JSON, 'parse');
    try {
      const again = await listBoardSummaries(root);
      expect(again[0]?.title).toBe('original');
      expect(parse.mock.calls.filter(([text]) => text.includes(board.id))).toHaveLength(0);
    } finally {
      parse.mockRestore();
    }
    await store.writeBoard({ ...board, title: 'same revision' });
    expect((await listBoardSummaries(root))[0]?.title).toBe('same revision');
    const other = await SqliteKanbanStorage.open(root);
    try {
      await other.writeBoard({ ...board, title: 'external' });
      expect((await listBoardSummaries(root))[0]?.title).toBe('external');
    } finally {
      other.close();
    }
    await store.deleteBoard(board.id);
    expect(await listBoardSummaries(root)).toEqual([]);
  } finally {
    release();
    store.close();
    await rm(root, { recursive: true, force: true });
  }
});
