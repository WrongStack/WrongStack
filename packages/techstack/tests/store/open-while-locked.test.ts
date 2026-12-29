import { spawn } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { TechStackStore } from '../../src/store/sqlite.js';

let dir: string;
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'techstack-locked-'));
});
afterEach(async () => rm(dir, { recursive: true, force: true, maxRetries: 5 }));

// The CLI and the WebUI open one database. The holder keeps its lock for 400 ms after "held".
const holder = `
const file = process.argv[1];
const open = async () => process.versions.bun
  ? new (await import('bun:sqlite')).Database(file)
  : new (await import('node:sqlite')).DatabaseSync(file);
open().then((db) => {
  db.exec('CREATE TABLE IF NOT EXISTS t (a)');
  db.exec('BEGIN EXCLUSIVE');
  process.stdout.write('held');
  setTimeout(() => { db.exec('COMMIT'); db.close(); }, 400);
});`;

it('waits for another process instead of failing', { timeout: 20000 }, async () => {
  const dbPath = join(dir, 'techstack.db');
  const child = spawn(process.execPath, ['-e', holder, dbPath], {
    stdio: ['ignore', 'pipe', 'inherit'],
    windowsHide: true,
  });
  const exited = new Promise((resolve) => child.on('exit', resolve));
  await new Promise<void>((resolve, reject) => {
    child.stdout.once('data', () => resolve());
    child.once('error', reject);
    child.once('exit', () => reject(new Error('the lock holder ended early')));
  });
  const store = new TechStackStore({ projectSlug: 'x', dbPath });
  try {
    expect(store.listJobs('p')).toEqual([]);
  } finally {
    store.close();
    await exited;
  }
});
