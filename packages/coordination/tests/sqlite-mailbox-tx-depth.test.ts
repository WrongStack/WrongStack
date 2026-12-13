import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { describe, expect, it } from 'vitest';
import { SqliteMailbox } from '../src/sqlite-mailbox.js';

describe('SqliteMailbox transactionDepth recovery (F3123)', () => {
  it('does not leak transactionDepth when BEGIN IMMEDIATE fails with SQLITE_BUSY', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'coord-f3123-'));
    const mb = new SqliteMailbox(dir);
    try {
      const internalDb = (mb as unknown as { db: { exec: (sql: string) => void } }).db;
      internalDb.exec('PRAGMA busy_timeout = 0');

      const locker = new DatabaseSync(mb.databasePath);
      locker.exec('BEGIN EXCLUSIVE');
      try {
        await expect(mb.softDelete('nonexistent', 'test')).rejects.toThrow(/locked|busy/i);
      } finally {
        locker.exec('COMMIT');
        locker.close();
      }

      const executed: string[] = [];
      const origExec = internalDb.exec.bind(internalDb);
      internalDb.exec = (sql: string) => {
        executed.push(sql);
        return origExec(sql);
      };
      try {
        await expect(mb.softDelete('nonexistent', 'test')).resolves.toBeNull();
      } finally {
        internalDb.exec = origExec;
      }

      expect(executed).toEqual(['BEGIN IMMEDIATE', 'COMMIT']);
    } finally {
      await mb.close();
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});
