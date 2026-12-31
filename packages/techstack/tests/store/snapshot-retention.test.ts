import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { TechStackStore } from '../../src/store/sqlite.js';
import type { Snapshot, TechStackJob } from '../../src/types.js';

let dir: string;
let store: TechStackStore;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'techstack-retention-'));
  store = new TechStackStore({ projectSlug: 'p', dbPath: join(dir, 'db.sqlite') });
});
afterEach(() => {
  store.close();
  rmSync(dir, { recursive: true, force: true });
});
const snapshot = (id: string, minute: number, projectId = 'p'): Snapshot => ({
  id,
  projectId,
  targetRoot: '/r',
  fingerprint: 'f',
  createdAt: new Date(Date.UTC(2026, 0, 1, 0, minute)).toISOString(),
  workspaces: [],
  dependencies: [],
  findings: [],
  coverage: 'full',
  adapterVersion: '1',
});
const ids = (projectId = 'p') => store.listSnapshots(projectId, 1000).map((row) => row.id);

it('keeps the newest 100 snapshots of a project and leaves other projects alone', () => {
  store.saveSnapshot(snapshot('other', 0, 'q'));
  for (let i = 0; i < 100; i++) store.saveSnapshot(snapshot(`s${i}`, i));
  expect(ids()).toHaveLength(100);
  store.saveSnapshot(snapshot('s100', 100));
  expect(ids()).toHaveLength(100);
  expect(ids()[0]).toBe('s100');
  expect(ids().at(-1)).toBe('s1');
  expect(ids('q')).toEqual(['other']);
});

it('keeps a snapshot whose report still has to be delivered', () => {
  const job = { id: 'j', projectId: 'p', targetRoot: '/r', sessionId: 'chat' } as TechStackJob;
  store.finishAnalysis(
    snapshot('waiting', 0),
    {
      ...job,
      kind: 'analyze',
      status: 'completed',
      fingerprint: 'f',
      requestedBy: 't',
      createdAt: '2026-01-01T00:00:00Z',
      progress: { phase: 'completed', completed: 1, total: 1 },
    },
    true,
  );
  for (let i = 1; i <= 101; i++) store.saveSnapshot(snapshot(`s${i}`, i));
  expect(store.getSnapshotById('waiting')?.id).toBe('waiting');
  store.deliverOutbox('j');
  store.saveSnapshot(snapshot('later', 200));
  expect(store.getSnapshotById('waiting')).toBeUndefined();
  expect(ids()).toHaveLength(100);
});

it('deleteSnapshotsBefore preserves snapshots referenced by pending or claimed outbox rows', () => {
  store.saveSnapshot(snapshot('old-free', 0));
  store.saveSnapshot(snapshot('old-pending', 0));
  store.saveSnapshot(snapshot('old-claimed', 0));
  store.createOutbox('d-pending', 'old-pending', 'chat');
  store.createOutbox('d-claimed', 'old-claimed', 'chat');
  store.claimOutbox('d-claimed', 'chat');

  const deleted = store.deleteSnapshotsBefore(
    'p',
    new Date(Date.UTC(2026, 0, 1, 1, 0)).toISOString(),
  );
  expect(deleted).toBe(1);
  expect(store.getSnapshotById('old-free')).toBeUndefined();
  expect(store.getSnapshotById('old-pending')?.id).toBe('old-pending');
  expect(store.getSnapshotById('old-claimed')?.id).toBe('old-claimed');
});

it('protects a late report before applying retention (F4221)', () => {
  for (let i = 1; i <= 100; i++) store.saveSnapshot(snapshot(`s${i}`, i));
  const late = snapshot('late', 0);
  store.finishAnalysis(
    late,
    {
      id: 'j',
      projectId: 'p',
      targetRoot: '/r',
      sessionId: 'chat',
      kind: 'analyze',
      status: 'completed',
      fingerprint: 'f',
      requestedBy: 't',
      createdAt: late.createdAt,
    },
    true,
  );
  expect(store.getSnapshotById('late')).toEqual(late);
  expect(store.getSnapshot('p')?.id).toBe('s100');
  store.deliverOutbox('j');
  store.saveSnapshot(snapshot('next', 101));
  expect(store.getSnapshotById('late')).toBeUndefined();
});

it('keeps retryable failed reports through both kinds of pruning (F4222)', () => {
  store.saveSnapshot(snapshot('retry', 0));
  store.createOutbox('d', 'retry', 'chat');
  const later = new Date('9999-01-01');
  for (let attempt = 1; attempt <= 3; attempt++) {
    expect(store.claimOutbox('d', 'chat')).toBe(true);
    store.failOutbox('d', attempt);
    if (attempt === 1) {
      for (let i = 1; i <= 100; i++) store.saveSnapshot(snapshot(`s${i}`, i));
      expect(store.getSnapshotById('retry')).toBeDefined();
    }
    store.deleteSnapshotsBefore('p', snapshot('limit', 1).createdAt);
    expect(!!store.getSnapshotById('retry')).toBe(attempt < 3);
    store.recoverDeliveries('chat', later);
  }
});
