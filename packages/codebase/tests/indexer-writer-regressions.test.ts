import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { describe, expect, it } from 'vitest';
import { commitBatchResults } from '../src/indexer-batch-commit.js';
import type { BatchFileRead } from '../src/indexer-batch-read.js';
import type { IndexRunState } from '../src/indexer-run-state.js';
import { IndexStore } from '../src/writer.js';
import {
  beginIndexWrite,
  commitIndexWrite,
  type IndexTransactionHost,
  rollbackIndexWrite,
  runAtomicUpdate,
  runIndexWrite,
} from '../src/writer-transactions.js';

function makeRunState(): IndexRunState {
  return {
    clearedAll: false,
    errors: [],
    langStats: {},
    filesIndexed: 0,
    filesParsed: 0,
    filesSkipped: 0,
    filesEmpty: 0,
    filesFailed: 0,
    symbolsIndexed: 0,
    existingMeta: new Map(),
    rewritten: new Set(),
    added: new Set(),
    deleted: new Set(),
    rewrittenHashes: new Map(),
    failed: new Set(),
    deferredRefNames: undefined,
  };
}

function makeSettled(file: string): PromiseSettledResult<BatchFileRead> {
  return {
    status: 'fulfilled',
    value: {
      file,
      lang: 'ts',
      stat: { mtimeMs: 1000, size: 42 } as unknown as fs.Stats,
      contentHash: `hash-${file}`,
      parsed: {
        symbols: [
          {
            name: 'foo',
            kind: 'fn',
            file,
            line: 1,
            col: 0,
            endLine: 3,
            signature: 'function foo()',
            exported: true,
            lang: 'ts',
          },
        ],
        refs: [{ fromFile: file, toName: 'bar', line: 2, callType: 'call' }],
      },
      timedOut: false,
      reused: false,
    },
  };
}

describe('codebase indexer and writer regressions', () => {
  it('does not double-count or mark failed fallback files as rewritten (F3101)', () => {
    const run = makeRunState();
    const fakeStore = {
      commitBatch() {
        throw new Error('forced batch failure');
      },
      deleteRefsForFile() {},
      deleteSymbolsForFile() {},
      insertSymbols(syms: Array<Record<string, unknown>>) {
        return syms.map((s, idx) => ({ ...s, id: idx + 1 }));
      },
      insertRefsBatch() {},
      resolveRefsForNames() {},
      upsertFile() {
        throw new Error('forced upsert failure');
      },
      search() {
        return [];
      },
    } as unknown as IndexStore;

    commitBatchResults(fakeStore, run, [makeSettled('bad.ts')], ['bad.ts']);

    expect(run.filesIndexed).toBe(0);
    expect(run.filesParsed).toBe(0);
    expect(run.filesFailed).toBe(1);
    expect(run.failed.has('bad.ts')).toBe(true);
    expect(run.rewritten.has('bad.ts')).toBe(false);
    expect(run.added.has('bad.ts')).toBe(false);
    expect(run.rewrittenHashes.has('bad.ts')).toBe(false);
  });

  it('rolls back nested runAtomicUpdate writes via savepoint on error (F3102)', async () => {
    const db = new DatabaseSync(':memory:');
    db.exec('CREATE TABLE t (v TEXT)');
    const host: IndexTransactionHost = {
      atomicIndexUpdateActive: false,
      writeSavepointSequence: 0,
      db,
      runWithRetry: (fn) => fn(),
      invalidateBm25() {},
      beginWriteTransaction() {
        return beginIndexWrite(host);
      },
      commitWriteTransaction(sp) {
        commitIndexWrite(host, sp);
      },
      rollbackWriteTransaction(sp) {
        rollbackIndexWrite(host, sp);
      },
    };

    try {
      await runAtomicUpdate(host, async () => {
        runIndexWrite(host, () => {
          db.exec("INSERT INTO t VALUES ('outer')");
        });
        await expect(
          runAtomicUpdate(host, async () => {
            runIndexWrite(host, () => {
              db.exec("INSERT INTO t VALUES ('inner')");
            });
            throw new Error('inner failed');
          }),
        ).rejects.toThrow('inner failed');
      });

      const rows = (db.prepare('SELECT v FROM t ORDER BY v').all() as Array<{ v: string }>).map(
        (r) => r.v,
      );
      expect(rows).toEqual(['outer']);
    } finally {
      db.close();
    }
  });

  it('closes the SQLite handle when IndexStore initialization throws (F3103)', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'codebase-ctor-leak-'));
    const dbPath = path.join(dir, 'index.db');
    try {
      fs.writeFileSync(dbPath, 'not a sqlite db');
      expect(() => new IndexStore(dir, { indexDir: dir })).toThrow();
      expect(() => fs.unlinkSync(dbPath)).not.toThrow();
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});
