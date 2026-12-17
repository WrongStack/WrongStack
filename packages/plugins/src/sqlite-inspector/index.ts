/**
 * sqlite-inspector plugin — read-only schema discovery and bounded queries on a
 * SQLite database inside the project.
 *
 * Tools registered:
 * - sqlite_schema — tables and views with columns, indexes and foreign keys
 * - sqlite_query  — one parameterized read-only statement, bounded by rows,
 *                   bytes per cell, total bytes and time
 *
 * Safety comes from the child program (`child-script.ts`): the database is
 * opened read-only without extensions, an authorizer denies ATTACH, VACUUM
 * INTO, writes, temp objects, load_extension and every pragma that is not on a
 * read-only list, and the statement runs in a child process that the timeout or
 * the run's cancellation kills. Errors are thrown, never returned as data.
 *
 * Only SQLite. PostgreSQL and MySQL need driver dependencies and connection
 * profiles stored through the secret vault; neither is part of this plugin.
 */

import { mkdtemp, open, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';
import { scriptSpawnArgs } from '@wrongstack/core/utils';
import {
  type Data,
  described,
  integer,
  parseJsonReport,
  projectPath,
  run,
  stringField,
  type WorkflowContext,
  workflowPlugin,
} from '../workflow-runtime/index.js';
import { buildChildScript, type SqliteChildInput, singleStatementProblem } from './child-script.js';

const SQLITE_HEADER = 'SQLite format 3\0';
const MAX_SQL_CHARS = 20_000;
const MAX_PARAMS = 100;
const MAX_PARAM_CHARS = 10_000;
const DEFAULT_TIMEOUT_MS = 10_000;
const MAX_TIMEOUT_MS = 60_000;

const databaseField = described(
  stringField,
  'Project-relative path of the SQLite database file. It is opened read-only.',
);
const timeoutField = {
  type: 'integer',
  minimum: 100,
  maximum: MAX_TIMEOUT_MS,
  description: `Milliseconds before the query process is killed (default ${DEFAULT_TIMEOUT_MS}).`,
} as const;

async function databaseFile(root: string, value: unknown): Promise<string> {
  const file = projectPath(root, value);
  const info = await stat(file).catch(() => null);
  if (!info?.isFile()) throw new Error(`No database file at ${String(value)}`);
  const handle = await open(file, 'r');
  try {
    const header = Buffer.alloc(16);
    const { bytesRead } = await handle.read(header, 0, 16, 0);
    // An empty file is a valid, empty SQLite database.
    if (bytesRead > 0 && header.toString('latin1', 0, bytesRead) !== SQLITE_HEADER)
      throw new Error(`${String(value)} is not a SQLite database`);
  } finally {
    await handle.close();
  }
  return file;
}

function queryParams(value: unknown): Array<string | number | null> {
  if (value === undefined) return [];
  if (!Array.isArray(value) || value.length > MAX_PARAMS)
    throw new Error(`params must be an array of at most ${MAX_PARAMS} values`);
  return value.map((item, index) => {
    if (item === null) return null;
    if (typeof item === 'boolean') return item ? 1 : 0;
    if (typeof item === 'number' && Number.isFinite(item)) return item;
    if (typeof item === 'string' && item.length <= MAX_PARAM_CHARS) return item;
    throw new Error(
      `params[${index}] must be a string of up to ${MAX_PARAM_CHARS} characters, a finite number, a boolean or null`,
    );
  });
}

async function runChild(
  input: SqliteChildInput,
  timeoutMs: number,
  context: WorkflowContext,
): Promise<Data> {
  // The program goes to a private temp file rather than `-e`: a command line
  // is capped at 32,767 characters on Windows, which long SQL or params would
  // exceed, and inside the standalone binary `process.execPath` is WrongStack
  // itself, which runs a script file only through `scriptSpawnArgs`.
  const dir = await mkdtemp(join(tmpdir(), 'wstack-sqlite-'));
  let execution: Awaited<ReturnType<typeof run>>;
  try {
    const script = join(dir, 'inspect.cjs');
    await writeFile(script, buildChildScript(input), { mode: 0o600, flag: 'wx' });
    execution = await run(
      { program: process.execPath, args: scriptSpawnArgs(script, []), timeoutMs },
      context,
    );
  } finally {
    await rm(dir, { recursive: true, force: true }).catch(() => undefined);
  }
  context.signal.throwIfAborted();
  if (execution.timedOut)
    throw new Error(`SQLite ${input.mode} did not finish within ${timeoutMs} ms and was stopped`);
  const report = parseJsonReport(execution.stdout);
  if (!report) {
    const detail = execution.stderr.trim().split(/\r?\n/).slice(-3).join(' ').slice(0, 500);
    throw new Error(
      `SQLite ${input.mode} process exited without a result${detail ? `: ${detail}` : ''}`,
    );
  }
  if (report.ok !== true) throw new Error(`SQLite ${input.mode} failed: ${String(report.error)}`);
  const { ok: _ok, ...result } = report;
  return result;
}

export default workflowPlugin({
  name: 'sqlite-inspector',
  description:
    'Read-only schema discovery and bounded, parameterized queries on SQLite databases inside the project',
  tools: [
    {
      name: 'sqlite_schema',
      description:
        'List the tables and views of a project SQLite database with their columns, indexes and foreign keys. Read-only.',
      properties: {
        database: databaseField,
        timeoutMs: timeoutField,
      },
      required: ['database'],
      async run(input, context) {
        const file = await databaseFile(context.root, input.database);
        const result = await runChild(
          {
            mode: 'schema',
            file,
            maxRows: 0,
            maxCellChars: 2_000,
            maxBytes: 200_000,
            maxObjects: 500,
            maxColumns: 200,
          },
          integer(input.timeoutMs, DEFAULT_TIMEOUT_MS, 100, MAX_TIMEOUT_MS),
          context,
        );
        return {
          database: relative(context.root, file).replaceAll('\\', '/'),
          ...result,
        };
      },
    },
    {
      name: 'sqlite_query',
      description:
        'Run one read-only SQL statement (SELECT, WITH, EXPLAIN or a read-only pragma) on a project SQLite database. Bind values with ? and params. ATTACH, writes and extensions are refused; results are capped.',
      properties: {
        database: databaseField,
        sql: {
          type: 'string',
          minLength: 1,
          maxLength: MAX_SQL_CHARS,
          description: 'Exactly one statement. Use ? placeholders for values.',
        },
        params: {
          type: 'array',
          maxItems: MAX_PARAMS,
          items: {
            anyOf: [
              { type: 'string', maxLength: MAX_PARAM_CHARS },
              { type: 'number' },
              { type: 'boolean' },
              { type: 'null' },
            ],
          },
          description: 'Values for the ? placeholders, in order.',
        },
        maxRows: {
          type: 'integer',
          minimum: 1,
          maximum: 1_000,
          description: 'Most rows to return (default 100).',
        },
        timeoutMs: timeoutField,
      },
      required: ['database', 'sql'],
      async run(input, context) {
        const sql = typeof input.sql === 'string' ? input.sql : '';
        if (!sql.trim()) throw new Error('sql must be a non-empty string');
        const problem = singleStatementProblem(sql);
        if (problem) throw new Error(`sql rejected: ${problem}`);
        const file = await databaseFile(context.root, input.database);
        const result = await runChild(
          {
            mode: 'query',
            file,
            sql,
            params: queryParams(input.params),
            maxRows: integer(input.maxRows, 100, 1, 1_000),
            maxCellChars: 1_000,
            maxBytes: 200_000,
            maxObjects: 0,
            maxColumns: 0,
          },
          integer(input.timeoutMs, DEFAULT_TIMEOUT_MS, 100, MAX_TIMEOUT_MS),
          context,
        );
        return {
          database: relative(context.root, file).replaceAll('\\', '/'),
          ...result,
        };
      },
    },
  ],
});
