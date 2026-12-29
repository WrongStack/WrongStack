import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it, vi } from 'vitest';
import { SqliteKanbanStorage } from '../src/server/sqlite-storage.js';
import { createBoardObject, listBoardSummaries } from '../src/storage.js';
import { installKanbanStorageBackend } from '../src/storage-backend.js';

it('only decodes the changed board after a local write, even at the same revision', async () => {
  const root = await mkdtemp(join(tmpdir(), 'kanban-summary-'));
  const store = await SqliteKanbanStorage.open(root);
  try {
    const boards = Array.from({ length: 32 }, (_, i) => createBoardObject({ title: `board-${i}` }));
    for (const board of boards) await store.writeBoard(board);
    await store.listBoardSummaries();
    const changed = boards[0];
    expect.assert(changed);
    await store.writeBoard({ ...changed, title: 'renamed' });
    const parse = vi.spyOn(JSON, 'parse');
    try {
      const summaries = await store.listBoardSummaries();
      expect(summaries).toHaveLength(boards.length);
      expect(summaries.find((item) => item.id === changed.id)?.title).toBe('renamed');
      const payloads = parse.mock.calls.filter(([text]) =>
        boards.some(({ id }) => text.includes(id)),
      );
      expect(payloads.length).toBe(1);
    } finally {
      parse.mockRestore();
    }
  } finally {
    store.close();
    await rm(root, { recursive: true, force: true });
  }
});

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
      expect((await listBoardSummaries(root))[0]?.title).toBe('original');
      await store.writeMetadata('poll-marker', '1');
      expect(await store.readMetadata('poll-marker')).toBe('1');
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
    const newer = createBoardObject({ title: 'newer' });
    newer.updatedAt = '2099-01-01T00:00:00.000Z';
    await store.writeBoard(newer);
    expect((await listBoardSummaries(root)).map((item) => item.title)).toEqual([
      'newer',
      'external',
    ]);
    await store.deleteBoard(newer.id);
    await store.deleteBoard(board.id);
    expect(await listBoardSummaries(root)).toEqual([]);
  } finally {
    release();
    store.close();
    await rm(root, { recursive: true, force: true });
  }
});
