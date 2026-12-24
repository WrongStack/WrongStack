import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { SqliteSageStore } from '../src/sqlite-store.js';

const TEXT = 'Payments webhooks are verified with the shared signing secret';
let root: string;
let store: SqliteSageStore;

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'sage-relearn-'));
  store = new SqliteSageStore({ projectRoot: root });
});

afterEach(async () => {
  await store.close();
  fs.rmSync(root, { recursive: true, force: true });
});

const activeCopies = async () =>
  (await store.listSage(['active'])).filter((memory) => memory.text === TEXT);

async function deletedMemory() {
  const memory = await store.rememberSage({ text: TEXT, kind: 'fact', scope: 'project' });
  await store.deleteSage(memory.id, 'test', { force: true });
  return memory;
}

// Restoring the tombstone next to the newer copy left the same fact active
// twice; backfill already refuses that (`duplicate_active`).
it('returns the active copy when the deleted fact was learned again', async () => {
  const old = await deletedMemory();
  const relearned = await store.rememberSage({ text: TEXT, kind: 'fact', scope: 'project' });

  const recovered = await store.recoverSage(old.id);

  expect(recovered.id).toBe(relearned.id);
  expect(await activeCopies()).toHaveLength(1);
  expect((await store.getSage(old.id))?.status).toBe('deleted');
});

it('still restores a deleted fact that has no active copy', async () => {
  const old = await deletedMemory();
  expect((await store.recoverSage(old.id)).id).toBe(old.id);
  expect(await activeCopies()).toHaveLength(1);
});

it('restores a fact whose only active copy belongs to another scope', async () => {
  const old = await deletedMemory();
  await store.rememberSage({
    text: TEXT,
    kind: 'fact',
    scope: 'session',
    ownerSessionId: 'other-session',
  });
  expect((await store.recoverSage(old.id)).id).toBe(old.id);
});
