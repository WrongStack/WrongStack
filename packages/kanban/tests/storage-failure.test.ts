import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { expect, it, vi } from 'vitest';
import { errorFromThrown } from '../src/server/project-server-validation.js';
import { describeStorageFailure } from '../src/server/storage-failure.js';

const sqliteError = (message: string, code: string) => Object.assign(new Error(message), { code });

// The log said only "out of memory": not which process, nor how large it was.
it('adds the state of the daemon and its database to a resource failure', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'kanban-failure-'));
  try {
    const db = path.join(dir, 'k.sqlite');
    await fs.writeFile(db, Buffer.alloc(2 * 1_048_576));
    await fs.writeFile(`${db}-wal`, Buffer.alloc(3 * 1_048_576));
    const sent = errorFromThrown(
      describeStorageFailure(sqliteError('out of memory', 'SQLITE_NOMEM'), 'getBoard', db),
    );
    expect(sent.code).toBe('SQLITE_NOMEM');
    expect(sent.message).toMatch(
      /^out of memory \(getBoard in kanban daemon pid \d+, up \d+ min, rss \d+ MB/,
    );
    expect(sent.message).toContain('database 2 MB, wal 3 MB');
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});

it('describes a disk error whose database cannot be read', () => {
  const described = describeStorageFailure(
    sqliteError('disk I/O error', 'SQLITE_IOERR_READ'),
    'listBoards',
    path.join(os.tmpdir(), 'missing', 'k.sqlite'),
  ) as Error;
  expect(described.message).toContain('database none, wal none, SQLITE_IOERR_READ');
});

it('leaves every other error as it is', () => {
  const other = sqliteError('UNIQUE constraint failed', 'SQLITE_CONSTRAINT');
  expect(describeStorageFailure(other, 'getBoard', 'x')).toBe(other);
  expect(describeStorageFailure('text', 'getBoard', 'x')).toBe('text');
});

it('keeps the original error when its details cannot be collected', () => {
  const original = sqliteError('out of memory', 'SQLITE_NOMEM');
  const usage = vi.spyOn(process, 'memoryUsage').mockImplementation(() => {
    throw new RangeError('Out of memory');
  });
  try {
    expect(describeStorageFailure(original, 'getBoard', 'x')).toBe(original);
  } finally {
    usage.mockRestore();
  }
});
