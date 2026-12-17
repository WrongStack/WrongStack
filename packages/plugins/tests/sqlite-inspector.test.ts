import { existsSync } from 'node:fs';
import { mkdtemp, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import type { PluginAPI, Tool } from '@wrongstack/contracts/types';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { singleStatementProblem } from '../src/sqlite-inspector/child-script.js';
import sqliteInspectorPlugin from '../src/sqlite-inspector/index.js';

let root: string;
let outside: string;
let api: PluginAPI;
const tools = new Map<string, Tool>();

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'wrongstack-sqlite-inspector-'));
  outside = await mkdtemp(join(tmpdir(), 'wrongstack-sqlite-outside-'));
  const db = new DatabaseSync(join(root, 'app.db'));
  db.exec(`
    CREATE TABLE users(id INTEGER PRIMARY KEY, email TEXT NOT NULL UNIQUE, note TEXT, avatar BLOB);
    CREATE TABLE orders(id INTEGER PRIMARY KEY, user_id INTEGER REFERENCES users(id) ON DELETE CASCADE, total INTEGER);
    CREATE INDEX orders_user ON orders(user_id);
    CREATE VIEW big_orders AS SELECT * FROM orders WHERE total > 100;
    INSERT INTO users VALUES (1,'a@example.test','first',x'00ff10'),(2,'b@example.test',NULL,NULL),(3,'c@example.test','third',NULL);
    INSERT INTO orders VALUES (1,1,50),(2,1,150),(3,2,9007199254740993);
  `);
  db.close();
  const secret = new DatabaseSync(join(outside, 'secret.db'));
  secret.exec("CREATE TABLE secret(value TEXT); INSERT INTO secret VALUES ('do-not-read')");
  secret.close();
  tools.clear();
  api = {
    config: { extensions: {} },
    log: { info() {}, warn() {}, error() {} },
    tools: {
      register(tool: Tool) {
        tools.set(tool.name, tool);
      },
    },
  } as unknown as PluginAPI;
  sqliteInspectorPlugin.setup(api);
});

afterEach(async () => {
  await sqliteInspectorPlugin.teardown?.(api);
  await rm(root, { recursive: true, force: true });
  await rm(outside, { recursive: true, force: true });
});

function call(name: string, input: unknown, signal = new AbortController().signal) {
  const tool = tools.get(name);
  if (!tool) throw new Error(`Missing ${name}`);
  return tool.execute(input, { projectRoot: root, cwd: root } as never, { signal }) as Promise<
    Record<string, unknown>
  >;
}

const query = (sql: string, extra: Record<string, unknown> = {}) =>
  call('sqlite_query', { database: 'app.db', sql, ...extra });

describe('sqlite-inspector', () => {
  it('registers both tools as read-only, auto-approved tools', () => {
    for (const name of ['sqlite_schema', 'sqlite_query']) {
      const tool = tools.get(name);
      expect(tool?.mutating).toBe(false);
      expect(tool?.permission).toBe('auto');
    }
  });

  it('describes tables, views, columns, indexes and foreign keys', async () => {
    const schema = await call('sqlite_schema', { database: 'app.db' });
    const tables = schema.tables as Array<Record<string, unknown>>;
    const orders = tables.find((t) => t.name === 'orders') as Record<string, unknown>;
    expect(orders.type).toBe('table');
    expect((orders.columns as Array<{ name: string }>).map((c) => c.name)).toEqual([
      'id',
      'user_id',
      'total',
    ]);
    expect(orders.foreignKeys).toEqual([
      { table: 'users', from: 'user_id', to: 'id', onUpdate: 'NO ACTION', onDelete: 'CASCADE' },
    ]);
    expect(orders.indexes).toEqual([
      { name: 'orders_user', unique: false, origin: 'c', partial: false },
    ]);
    expect(tables.find((t) => t.name === 'big_orders')?.type).toBe('view');
    const users = tables.find((t) => t.name === 'users') as Record<string, unknown>;
    expect((users.columns as Array<Record<string, unknown>>)[1]).toMatchObject({
      name: 'email',
      type: 'TEXT',
      notNull: true,
    });
    expect(schema.database).toBe('app.db');
    expect(schema.truncated).toBe(false);
  });

  it('runs a parameterized query and keeps large integers and blobs readable', async () => {
    const byUser = await query('SELECT id, total FROM orders WHERE user_id = ? ORDER BY id', {
      params: [1],
    });
    expect(byUser).toMatchObject({
      columns: ['id', 'total'],
      rows: [
        { id: 1, total: 50 },
        { id: 2, total: 150 },
      ],
      rowCount: 2,
      truncated: false,
    });
    const big = await query('SELECT total FROM orders WHERE id = 3');
    expect(big.rows).toEqual([{ total: '9007199254740993' }]);
    const blob = await query('SELECT avatar FROM users WHERE id = 1');
    expect(blob.rows).toEqual([{ avatar: { blobBytes: 3, hexPrefix: '00ff10' } }]);
  });

  it('allows reads that need recursive CTEs, EXPLAIN and table pragmas', async () => {
    expect(
      (
        await query(
          'WITH RECURSIVE c(x) AS (SELECT 1 UNION ALL SELECT x + 1 FROM c WHERE x < 3) SELECT x FROM c',
        )
      ).rowCount,
    ).toBe(3);
    expect((await query('EXPLAIN QUERY PLAN SELECT * FROM orders')).rowCount).toBeGreaterThan(0);
    expect((await query('PRAGMA table_info(users)')).rowCount).toBe(4);
    expect((await query('PRAGMA user_version')).rows).toEqual([{ user_version: 0 }]);
  });

  it('refuses ATTACH, so files outside the project cannot be read', async () => {
    const path = join(outside, 'secret.db').replaceAll('\\', '/');
    await expect(query(`ATTACH '${path}' AS o`)).rejects.toThrow(/not authorized/);
    await expect(query(`SELECT * FROM o.secret`)).rejects.toThrow(/no such table/);
  });

  it('refuses VACUUM INTO, writes, temp objects, writing pragmas and extensions', async () => {
    const copy = join(root, 'copy.db');
    await expect(query(`VACUUM INTO '${copy.replaceAll('\\', '/')}'`)).rejects.toThrow(
      /SQLite query failed/,
    );
    expect(existsSync(copy)).toBe(false);
    for (const sql of [
      "INSERT INTO users(email) VALUES ('x@example.test')",
      'DELETE FROM orders',
      'CREATE TEMP TABLE t(a)',
      'PRAGMA user_version = 5',
      'PRAGMA journal_mode = DELETE',
      "SELECT load_extension('x')",
    ]) {
      await expect(query(sql), sql).rejects.toThrow(/SQLite query failed/);
    }
    expect((await query('SELECT count(*) AS n FROM users')).rows).toEqual([{ n: 3 }]);
  });

  it('rejects more than one statement instead of silently running the first', async () => {
    await expect(query('SELECT 1; DELETE FROM users')).rejects.toThrow(
      /only one SQL statement is allowed/,
    );
    expect((await query("SELECT ';' AS s; -- trailing comment\n")).rows).toEqual([{ s: ';' }]);
    expect(singleStatementProblem("SELECT \"a;b\", [c;d], `e;f`, 'it''s;' /* ; */")).toBeNull();
    expect(singleStatementProblem("SELECT 'open")).toMatch(/unterminated/);
    expect(singleStatementProblem('SELECT 1 /* open')).toMatch(/unterminated/);
  });

  it('caps rows, cell length and total bytes', async () => {
    const rows = await query(
      'WITH RECURSIVE c(x) AS (SELECT 1 UNION ALL SELECT x + 1 FROM c WHERE x < 50) SELECT x FROM c',
      { maxRows: 10 },
    );
    expect(rows).toMatchObject({ rowCount: 10, truncated: true, truncatedBy: 'maxRows' });
    const wide = await query("SELECT printf('%.5000c', 'x') AS s");
    const cell = (wide.rows as Array<{ s: string }>)[0]!.s;
    expect(cell.length).toBeLessThan(1_100);
    expect(cell).toMatch(/\[4000 more chars\]$/);
    const heavy = await query(
      "WITH RECURSIVE c(x) AS (SELECT 1 UNION ALL SELECT x + 1 FROM c WHERE x < 1000) SELECT printf('%.900c', 'y') AS s FROM c",
      { maxRows: 1_000 },
    );
    expect(heavy).toMatchObject({ truncated: true, truncatedBy: 'maxBytes' });
    expect(JSON.stringify(heavy.rows).length).toBeLessThanOrEqual(200_000 + 1_000);
  });

  it('kills a statement that never finishes', async () => {
    const started = Date.now();
    await expect(
      query(
        'WITH RECURSIVE c(x) AS (SELECT 1 UNION ALL SELECT x + 1 FROM c) SELECT max(x) FROM c',
        {
          timeoutMs: 1_000,
        },
      ),
    ).rejects.toThrow(/did not finish within 1000 ms/);
    expect(Date.now() - started).toBeLessThan(15_000);
  }, 30_000);

  it('stops a running statement when the run is cancelled', async () => {
    const controller = new AbortController();
    const pending = call(
      'sqlite_query',
      {
        database: 'app.db',
        sql: 'WITH RECURSIVE c(x) AS (SELECT 1 UNION ALL SELECT x + 1 FROM c) SELECT max(x) FROM c',
        timeoutMs: 60_000,
      },
      controller.signal,
    );
    setTimeout(() => controller.abort(), 300);
    const started = Date.now();
    await expect(pending).rejects.toThrow();
    expect(Date.now() - started).toBeLessThan(15_000);
  }, 30_000);

  it('only opens SQLite files inside the project', async () => {
    await expect(
      call('sqlite_query', { database: join(outside, 'secret.db'), sql: 'SELECT 1' }),
    ).rejects.toThrow(/inside the project/);
    await expect(
      call('sqlite_query', { database: '../secret.db', sql: 'SELECT 1' }),
    ).rejects.toThrow(/inside the project/);
    await writeFile(join(root, 'notes.txt'), 'plain text, definitely not a database');
    await expect(call('sqlite_schema', { database: 'notes.txt' })).rejects.toThrow(
      /not a SQLite database/,
    );
    await expect(call('sqlite_schema', { database: 'missing.db' })).rejects.toThrow(
      /No database file/,
    );
  });

  it('validates params', async () => {
    await expect(query('SELECT ?', { params: [{ nested: true }] })).rejects.toThrow();
    expect(
      (await query('SELECT ? AS a, ? AS b, ? AS c', { params: [true, null, 'x'] })).rows,
    ).toEqual([{ a: 1, b: null, c: 'x' }]);
  });

  it('accepts inputs longer than a Windows command line', async () => {
    // 36,000 characters of params: passed through `-e`, this failed with
    // ENAMETOOLONG before the program moved to a temp file.
    const params = ['a', 'b', 'c', 'd'].map((ch) => ch.repeat(9_000));
    const result = await query('SELECT length(?) + length(?) + length(?) + length(?) AS n', {
      params,
    });
    expect(result.rows).toEqual([{ n: 36_000 }]);
  });

  it('reads a WAL database without leaving files behind', async () => {
    const wal = new DatabaseSync(join(root, 'wal.db'));
    wal.exec("PRAGMA journal_mode=WAL; CREATE TABLE k(v TEXT); INSERT INTO k VALUES ('w')");
    wal.close();
    const before = (await readdir(root)).sort();
    expect(
      (await call('sqlite_query', { database: 'wal.db', sql: 'SELECT v FROM k' })).rows,
    ).toEqual([{ v: 'w' }]);
    expect((await call('sqlite_schema', { database: 'wal.db' })).tables).toHaveLength(1);
    expect((await readdir(root)).sort()).toEqual(before);
  });

  it('sees rows a live WAL writer has not checkpointed yet', async () => {
    const writer = new DatabaseSync(join(root, 'live.db'));
    try {
      writer.exec("PRAGMA journal_mode=WAL; CREATE TABLE k(v TEXT); INSERT INTO k VALUES ('one')");
      writer.exec("INSERT INTO k VALUES ('two')");
      expect(existsSync(join(root, 'live.db-wal'))).toBe(true);
      expect(
        (await call('sqlite_query', { database: 'live.db', sql: 'SELECT v FROM k ORDER BY v' }))
          .rows,
      ).toEqual([{ v: 'one' }, { v: 'two' }]);
    } finally {
      writer.close();
    }
  });

  it('bounds a hostile schema by columns per table and total size', async () => {
    const wide = new DatabaseSync(join(root, 'wide.db'));
    const columns = Array.from({ length: 300 }, (_, i) => `c${i} TEXT`).join(', ');
    wide.exec(`CREATE TABLE a_wide(${columns})`);
    const comment = 'x'.repeat(1_900);
    for (let i = 0; i < 400; i++)
      wide.exec(`CREATE TABLE t${i}(a TEXT /* ${comment} */, b TEXT, c TEXT)`);
    wide.close();
    const schema = await call('sqlite_schema', { database: 'wide.db' });
    const tables = schema.tables as Array<Record<string, unknown>>;
    const wideTable = tables.find((t) => t.name === 'a_wide') as Record<string, unknown>;
    expect(wideTable.columns).toHaveLength(200);
    expect(wideTable.columnCount).toBe(300);
    expect(schema.truncated).toBe(true);
    expect(tables.length).toBeLessThan(401);
    expect(JSON.stringify(schema).length).toBeLessThan(250_000);
  });
});
