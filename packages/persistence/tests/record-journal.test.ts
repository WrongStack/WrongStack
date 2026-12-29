import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { recordsEnabled, syncRecords, type RecordAdapter } from '../src/record-journal.js';
import { mergeVersions, type Portable, type RecordOp } from '../src/record-merge.js';
import { loadRuntimeDatabaseSync } from '../src/sqlite-runtime.js';

const Database = loadRuntimeDatabaseSync();
type Db = InstanceType<typeof Database>;
const projectId = 'proj_01JAAAAAAAAAAAAAAAAAAAAAAA';
const root = 'D:\\code\\fixture';
const ownScope = 'a'.repeat(64);
let db: Db;
let counter = 0;

// Depth validation belongs to the owning store; the journal only gates shape.
const adapter: RecordAdapter = {
  domain: 'sage',
  capture: '',
  project(id, raw) {
    return new Map(raw ? [[id, JSON.parse(raw) as Portable]] : []);
  },
  validate(id, value) {
    if ('text' in value && typeof value.text !== 'string')
      throw new Error(`Record ${id} carries a non-text field`);
  },
  apply(_id, merged) {
    if (!merged.conflict && merged.value && merged.value['text'] === 'quarantine') return 'review';
    return 'applied';
  },
};

const request = () => ({ scope: ownScope, projectId, replicaId: 'a'.repeat(32), root });
const opId = () => `02${String(counter++).padStart(24, '0')}`;
const put = (
  replicaId: string,
  entity: string,
  parents: string[],
  seq: number,
  payload: Portable | null,
): RecordOp => ({
  schema: 1,
  domain: 'sage',
  projectId,
  replicaId,
  entityId: entity,
  opId: opId(),
  seq,
  parents,
  kind: payload ? 'put' : 'delete',
  payload,
});

function entity(id: string): Portable | null {
  const row = db.prepare('SELECT merged FROM ps_heads WHERE entity=?').get(id) as
    | { merged: string }
    | undefined;
  return row ? (JSON.parse(row.merged) as Portable | null) : null;
}

function heads(id: string): string[] {
  const row = db.prepare('SELECT heads FROM ps_heads WHERE entity=?').get(id) as
    | { heads: string }
    | undefined;
  return row ? (JSON.parse(row.heads) as string[]) : [];
}

const capture = (n: number, id: string, after: Portable) =>
  db.prepare('INSERT INTO ps_changes VALUES(?,?,?,?)').run(n, id, null, JSON.stringify(after));
const confirmAll = () => {
  db.prepare('UPDATE ps_ops SET pending=0').run();
  db.exec('DELETE FROM ps_changes');
};

beforeEach(() => {
  db = new Database(':memory:');
  db.exec('BEGIN');
});

afterEach(() => {
  try {
    db.exec('ROLLBACK');
  } catch {
    /* already closed by a failed case */
  }
  db.close();
});

describe('project record journal', () => {
  it('captures local edits, merges independent fields, unions tags and locks conflicts', () => {
    const setup = syncRecords(db, root, { ...request(), incoming: [], initialize: true }, adapter);
    expect(setup.outgoing).toEqual([]);
    expect(setup.pending).toBe(0);
    expect(recordsEnabled(db)).toBe(true);

    capture(1, 'm1', { text: 'one', tags: ['x'] });
    const first = syncRecords(db, root, { ...request(), incoming: [] }, adapter);
    expect(first.outgoing.map((op) => op.entityId)).toEqual(['m1']);
    expect(entity('m1')).toEqual({ text: 'one', tags: ['x'] });
    confirmAll();

    capture(2, 'm1', { text: 'one', tags: ['x', 'y'] });
    const second = syncRecords(db, root, { ...request(), incoming: [] }, adapter);
    expect(second.reviews).toBe(0);
    expect(second.outgoing).toHaveLength(1);
    expect(entity('m1')).toEqual({ text: 'one', tags: ['x', 'y'] });
    confirmAll();

    // A foreign replica edited against the pre-update base: concurrent, so union.
    const foreignBase = first.outgoing[0]!.opId;
    const foreignTags = put('b'.repeat(32), 'm1', [foreignBase], 1, { text: 'one', tags: ['x', 'z'] });
    syncRecords(db, root, { ...request(), incoming: [foreignTags] }, adapter);
    expect(entity('m1')).toEqual({ text: 'one', tags: ['x', 'y', 'z'] });

    // Two replicas rewrite the same field against one base: conflict; the last
    // applied value survives until a resolution lands.
    const left = put('b'.repeat(32), 'm1', [foreignBase], 2, { text: 'two', tags: ['x', 'z'] });
    const right = put('c'.repeat(32), 'm1', [foreignBase], 1, { text: 'three', tags: ['x'] });
    const contested = syncRecords(db, root, { ...request(), incoming: [left, right] }, adapter);
    expect(contested.conflicts).toBe(1);
    expect(contested.reviews).toBe(0);
    expect(entity('m1')).not.toBeNull();

    // A resolution against the current heads retires the conflict as a tombstone.
    const settled = syncRecords(
      db,
      root,
      { ...request(), incoming: [], resolution: { entityId: 'm1', heads: heads('m1'), value: null } },
      adapter,
    );
    expect(settled.conflicts).toBe(0);
    expect(heads('m1')).toHaveLength(1);
    expect(entity('m1')).toBeNull();
  });

  it('preserves the local value when simultaneous column moves conflict', () => {
    syncRecords(db, root, { ...request(), incoming: [], initialize: true }, adapter);
    capture(1, 'k1', { column: 'todo' });
    syncRecords(db, root, { ...request(), incoming: [] }, adapter);
    confirmAll();
    const base = heads('k1');
    capture(2, 'k1', { column: 'done' });
    syncRecords(db, root, { ...request(), incoming: [] }, adapter);
    const remote = put('b'.repeat(32), 'k1', base, 1, { column: 'blocked' });
    const result = syncRecords(db, root, { ...request(), incoming: [remote] }, adapter);
    expect(result.conflicts).toBe(1);
    expect(entity('k1')).toEqual({ column: 'done' });
  });

  it('merges independent status and annotation fields without inventing a base', () => {
    syncRecords(db, root, { ...request(), incoming: [], initialize: true }, adapter);
    capture(1, 'k2', { status: 'ready', priority: 'medium', labels: ['a'] });
    syncRecords(db, root, { ...request(), incoming: [] }, adapter);
    confirmAll();
    const base = heads('k2');
    capture(2, 'k2', { status: 'ready', priority: 'medium', labels: ['a'], column: 'second' });
    syncRecords(db, root, { ...request(), incoming: [] }, adapter);
    const remote = put('b'.repeat(32), 'k2', base, 1, {
      status: 'ready',
      priority: 'medium',
      labels: ['a'],
      review: 'yes',
    });
    const result = syncRecords(db, root, { ...request(), incoming: [remote] }, adapter);
    expect(result.conflicts).toBe(0);
    expect(entity('k2')).toEqual({
      status: 'ready',
      priority: 'medium',
      labels: ['a'],
      column: 'second',
      review: 'yes',
    });
  });

  it('replays delivered ops idempotently, quarantines forks and parks missing parents', () => {
    syncRecords(db, root, { ...request(), incoming: [], initialize: true }, adapter);
    capture(1, 'm2', { text: 'first' });
    const local = syncRecords(db, root, { ...request(), incoming: [] }, adapter);
    confirmAll();
    const op = local.outgoing[0]!;
    const repeated = syncRecords(db, root, { ...request(), incoming: [op] }, adapter);
    expect(repeated.pending).toBe(0);

    // Same opId with different content is a forked publication.
    expect(() =>
      syncRecords(db, root, { ...request(), incoming: [{ ...op, seq: 2, payload: { text: 'later' } }] }, adapter),
    ).toThrow(/forked/i);

    // An op whose parent has not arrived yet waits instead of failing the cycle.
    const orphan = put('b'.repeat(32), 'm3', [`03${'A'.repeat(24)}`], 1, { text: 'waiting' });
    const parked = syncRecords(db, root, { ...request(), incoming: [orphan] }, adapter);
    expect(parked.waiting).toBe(1);
    const parent = { ...put('c'.repeat(32), 'm3', [], 1, { text: 'parent' }), opId: `03${'A'.repeat(24)}` };
    const promoted = syncRecords(db, root, { ...request(), incoming: [parent] }, adapter);
    expect(promoted.waiting).toBe(0);
    expect(entity('m3')).toEqual({ text: 'waiting' });
  });

  it('keeps a concurrent edit that a remote resolution did not cover, in either delivery order', () => {
    const base = put('b'.repeat(32), 'm6', [], 1, { text: 'base' });
    const left = put('b'.repeat(32), 'm6', [base.opId], 2, { text: 'left' });
    const right = put('c'.repeat(32), 'm6', [base.opId], 1, { text: 'right' });
    const unseen = put('d'.repeat(32), 'm6', [base.opId], 1, { text: 'unseen' });
    const resolved: RecordOp = {
      ...put('b'.repeat(32), 'm6', [left.opId, right.opId], 3, { text: 'resolved' }),
      kind: 'resolve',
    };
    const deliver = (order: RecordOp[]) => {
      syncRecords(db, root, { ...request(), incoming: [], initialize: true }, adapter);
      const result = syncRecords(db, root, { ...request(), incoming: order }, adapter);
      const state = { conflicts: result.conflicts, heads: heads('m6') };
      db.exec('ROLLBACK');
      db.exec('BEGIN');
      return state;
    };
    const expected = { conflicts: 1, heads: [unseen.opId, resolved.opId].sort() };
    expect(deliver([base, left, right, resolved, unseen])).toEqual(expected);
    expect(deliver([base, left, right, unseen, resolved])).toEqual(expected);
  });

  it('parks the operations that follow a parked one instead of calling them a fork', () => {
    syncRecords(db, root, { ...request(), incoming: [], initialize: true }, adapter);
    const parent = put('c'.repeat(32), 'm7', [], 1, { text: 'parent' });
    const child = put('b'.repeat(32), 'm7', [parent.opId], 1, { text: 'child' });
    const next = put('b'.repeat(32), 'm8', [], 2, { text: 'independent' });
    const parked = syncRecords(db, root, { ...request(), incoming: [child, next] }, adapter);
    expect(parked.waiting).toBe(2);
    // A gap that no parked operation explains is still a fork.
    const gap = put('b'.repeat(32), 'm9', [], 4, { text: 'gap' });
    expect(() => syncRecords(db, root, { ...request(), incoming: [gap] }, adapter)).toThrow(/forked/i);
    const promoted = syncRecords(db, root, { ...request(), incoming: [parent] }, adapter);
    expect(promoted.waiting).toBe(0);
    expect(entity('m7')).toEqual({ text: 'child' });
    expect(entity('m8')).toEqual({ text: 'independent' });
  });

  it('keeps untrusted text in review without becoming the applied value', () => {
    syncRecords(db, root, { ...request(), incoming: [], initialize: true }, adapter);
    capture(1, 'm4', { text: 'safe' });
    syncRecords(db, root, { ...request(), incoming: [] }, adapter);
    confirmAll();
    const suspicious = put('b'.repeat(32), 'm4', heads('m4'), 1, { text: 'quarantine' });
    const result = syncRecords(db, root, { ...request(), incoming: [suspicious] }, adapter);
    expect(result.reviews).toBe(1);
    expect(entity('m4')).toEqual({ text: 'safe' });
  });

  it('leaves the queue unchanged when the owner rejects an operation', () => {
    syncRecords(db, root, { ...request(), incoming: [], initialize: true }, adapter);
    capture(1, 'm5', { text: 'keep' });
    syncRecords(db, root, { ...request(), incoming: [] }, adapter);
    expect((db.prepare('SELECT count(*) AS n FROM ps_changes').get() as { n: number }).n).toBe(0);
    expect(() =>
      syncRecords(db, root, { ...request(), incoming: [put('b'.repeat(32), '', [], 1, { text: 'x' })] }, adapter),
    ).toThrow(/Invalid record operation/);
    expect((db.prepare('SELECT count(*) AS n FROM ps_ops').get() as { n: number }).n).toBe(1);
  });
});

describe('mergeVersions', () => {
  it('merges disjoint fields and unions tags across replicas', () => {
    const base = put('b', 'e', [], 1, { text: 'a', tags: ['1'] });
    const left = put('b', 'e', [base.opId], 2, { text: 'a', tags: ['1', '2'] });
    const right = put('a', 'e', [base.opId], 2, { text: 'a', tags: ['1', '3'] });
    const merged = mergeVersions([base, left, right]);
    expect(merged.conflict).toBe(false);
    expect(merged.value).toEqual({ text: 'a', tags: ['1', '2', '3'] });
    expect(merged.heads).toHaveLength(2);
  });

  it('rejects contrary text without a common base, conflicting statuses, and empty history', () => {
    expect(mergeVersions([put('b', 'e', [], 1, { text: 'x' }), put('a', 'e', [], 1, { text: 'y' })]).conflict).toBe(true);
    expect(mergeVersions([put('b', 'e', [], 1, { column: 'l' }), put('a', 'e', [], 1, { column: 'r' })]).conflict).toBe(true);
    expect(() => mergeVersions([])).toThrow(/Empty or cyclic/);
  });

  it('applies a clean tombstone and conflicts on delete versus edit', () => {
    const base = put('b', 'e', [], 1, { text: 'a' });
    const gone = put('b', 'e', [base.opId], 2, null);
    const untouched = put('a', 'e', [base.opId], 2, { text: 'a' });
    expect(mergeVersions([base, gone, untouched]).value).toBeNull();
    const edited = put('a', 'e', [base.opId], 2, { text: 'b' });
    expect(mergeVersions([base, gone, edited]).conflict).toBe(true);
  });
});
