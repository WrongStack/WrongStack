import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { applySchema } from '../../src/store/schema.js';
import { TechStackStore } from '../../src/store/sqlite.js';
import type { TechStackJob, TechStackJobStatus } from '../../src/types.js';

type Db = {
  exec(sql: string): void;
  prepare(sql: string): { run(...args: unknown[]): void };
};
const dbOf = (of: TechStackStore) => (of as unknown as { db: Db }).db;

let dir: string;
let store: TechStackStore;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'techstack-jobs-'));
  store = new TechStackStore({ projectSlug: 'p', dbPath: join(dir, 'db.sqlite') });
});
afterEach(() => {
  store.close();
  rmSync(dir, { recursive: true, force: true });
});
const save = (status: TechStackJobStatus, createdAt = new Date().toISOString()) => {
  const job: TechStackJob = {
    id: 'j',
    projectId: 'p',
    targetRoot: '/r',
    kind: 'analyze',
    status,
    fingerprint: '',
    requestedBy: 'webui',
    createdAt,
  };
  store.saveJob(job);
};
const ownedBy = (pid: number | null) => dbOf(store).prepare('UPDATE jobs SET pid = ?').run(pid);
const ended = () => spawnSync(process.execPath, ['--version']).pid;
const DAY = 24 * 60 * 60 * 1000;

it('reports a job as failed when the process that ran it is gone', () => {
  save('queued');
  store.updateJobStatus('j', 'enriching', { phase: 'enriching', completed: 1, total: 9 });
  expect(store.getJob('j')?.status).toBe('enriching');
  ownedBy(ended());
  expect(store.getJob('j')).toMatchObject({ status: 'failed', error: expect.any(String) });
  expect(store.listJobs('p')[0]?.status).toBe('failed');
});

it('leaves a job of another running process, and a finished one, as they are', () => {
  save('researching');
  ownedBy(process.ppid);
  expect(store.getJob('j')?.status).toBe('researching');
  save('completed');
  ownedBy(ended());
  expect(store.getJob('j')).toMatchObject({ status: 'completed', error: undefined });
});

it('gives up on a job of unknown origin only after a day', () => {
  save('enriching', new Date(Date.now() - DAY / 2).toISOString());
  ownedBy(null);
  expect(store.getJob('j')?.status).toBe('enriching');
  save('enriching', new Date(Date.now() - 2 * DAY).toISOString());
  ownedBy(null);
  expect(store.getJob('j')?.status).toBe('failed');
});

it('adds the owner to a database of the previous version', () => {
  save('completed');
  dbOf(store).exec(
    'ALTER TABLE jobs DROP COLUMN pid; UPDATE techstack_schema_version SET version=2',
  );
  store.close();
  store = new TechStackStore({ projectSlug: 'p', dbPath: join(dir, 'db.sqlite') });
  expect(store.getJob('j')?.status).toBe('completed');
  save('queued');
  expect(store.getJob('j')?.status).toBe('queued');
});

it('accepts that another process added the column first', () => {
  const db = dbOf(store);
  db.exec('UPDATE techstack_schema_version SET version=2');
  // Both processes looked before either of them added it.
  const late = {
    exec: (sql: string) => db.exec(sql),
    prepare: (sql: string) =>
      sql.startsWith('PRAGMA table_info') ? { all: () => [] } : db.prepare(sql),
  };
  expect(() => applySchema(late as never)).not.toThrow();
  const broken = { ...late, exec: (sql: string) => db.exec(sql.replace('INTEGER', 'INTEGER (')) };
  db.exec('UPDATE techstack_schema_version SET version=2');
  expect(() => applySchema(broken as never)).toThrow();
});
