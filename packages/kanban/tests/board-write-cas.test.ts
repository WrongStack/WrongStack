/**
 * Whole-board writes and deletes accept an expected revision (F4, kanban
 * architecture report 2026-12-01). The SQLite owner is the production path —
 * clients reach it through `storageWriteBoard` / `storageDeleteBoard` — and the
 * in-process file codec must agree with it so tests exercise the same contract.
 */
import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { StaleWriteError } from '../src/manager/lifecycle-error.js';
import { SqliteKanbanStorage } from '../src/server/sqlite-storage.js';
import { createBoardObject, deleteBoard, readBoard, writeBoard } from '../src/storage.js';
import { removeProjectFixtureDirectory } from './helpers/remove-fixture-directory.js';

let root: string;

beforeEach(async () => {
  root = await fs.mkdtemp(path.join(os.tmpdir(), 'kanban-write-cas-'));
});
afterEach(async () => {
  await removeProjectFixtureDirectory(root, { maxRetries: 5, retryDelay: 25 });
});

function boardAt(revision: number) {
  const board = createBoardObject({ title: 'CAS' });
  board.revision = revision;
  return board;
}

describe('SQLite owner — delete with an expected revision', () => {
  let storage: SqliteKanbanStorage;
  beforeEach(async () => {
    storage = await SqliteKanbanStorage.open(root);
  });
  afterEach(() => storage.close());

  it('refuses to delete a board that moved past the expected revision', async () => {
    const board = boardAt(4);
    await storage.writeBoard(board);
    await expect(storage.deleteBoard(board.id, 3)).rejects.toBeInstanceOf(StaleWriteError);
    expect(await storage.readBoard(board.id)).not.toBeNull();
  });

  it('deletes when the revision still matches, and reports a missing board as false', async () => {
    const board = boardAt(4);
    await storage.writeBoard(board);
    expect(await storage.deleteBoard(board.id, 4)).toBe(true);
    expect(await storage.deleteBoard(board.id, 4)).toBe(false);
  });

  it('keeps the unconditional delete for callers that pass no revision', async () => {
    const board = boardAt(4);
    await storage.writeBoard(board);
    expect(await storage.deleteBoard(board.id)).toBe(true);
  });
});

describe('file codec — write/delete with an expected revision', () => {
  it('rejects a stale write and keeps the newer board', async () => {
    const board = boardAt(4);
    await writeBoard(root, board);
    await expect(writeBoard(root, { ...board, title: 'stale' }, 3)).rejects.toBeInstanceOf(
      StaleWriteError,
    );
    expect((await readBoard(root, board.id))?.title).toBe('CAS');
    await writeBoard(root, { ...board, title: 'fresh' }, 4);
    expect((await readBoard(root, board.id))?.title).toBe('fresh');
  });

  it('rejects a stale delete, deletes on a match, and returns false once gone', async () => {
    const board = boardAt(4);
    await writeBoard(root, board);
    await expect(deleteBoard(root, board.id, 3)).rejects.toBeInstanceOf(StaleWriteError);
    expect(await deleteBoard(root, board.id, 4)).toBe(true);
    expect(await deleteBoard(root, board.id, 4)).toBe(false);
  });
});
