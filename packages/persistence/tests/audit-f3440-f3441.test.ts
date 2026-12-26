import { DatabaseSync } from 'node:sqlite';
import { describe, expect, it } from 'vitest';
import { type RecordAdapter, syncRecords } from '../src/record-journal.js';
import { mergeVersions, type RecordOp } from '../src/record-merge.js';

describe('Round 6 persistence audit regressions (F3440, F3441)', () => {
  it('ignores duplicate out-of-order parked ops idempotently in syncRecords (F3440)', () => {
    const db = new DatabaseSync(':memory:');
    db.exec('CREATE TABLE items (id TEXT PRIMARY KEY, body TEXT)');

    const adapter: RecordAdapter = {
      domain: 'kanban',
      capture: '',
      project(_id, json) {
        return new Map(json ? [['items:1', JSON.parse(json) as Record<string, unknown>]] : []);
      },
      validate() {},
      apply() {
        return 'applied';
      },
    };

    const projectId = 'proj_01J00000000000000000000000';
    const scope = 'd'.repeat(64);
    const replicaA = 'b'.repeat(32);
    const replicaB = 'c'.repeat(32);
    const replicaC = 'e'.repeat(32);

    const parentOp: RecordOp = {
      schema: 1,
      domain: 'kanban',
      projectId,
      entityId: 'items:1',
      opId: '01J00000000000000000000001',
      replicaId: replicaC,
      seq: 1,
      parents: [],
      kind: 'put',
      payload: { title: 'parent' },
    };
    const childOp: RecordOp = {
      schema: 1,
      domain: 'kanban',
      projectId,
      entityId: 'items:1',
      opId: '01J00000000000000000000002',
      replicaId: replicaB,
      seq: 1,
      parents: [parentOp.opId],
      kind: 'put',
      payload: { title: 'child' },
    };

    const req = (incoming: RecordOp[], initialize = false) => ({
      scope,
      projectId,
      replicaId: replicaA,
      root: '/repo',
      incoming,
      initialize,
    });

    db.exec('BEGIN');
    const r1 = syncRecords(db, '/repo', req([childOp], true), adapter);
    db.exec('COMMIT');
    expect(r1.waiting).toBe(1);

    db.exec('BEGIN');
    const r2 = syncRecords(db, '/repo', req([childOp]), adapter);
    db.exec('COMMIT');
    expect(r2.waiting).toBe(1);

    db.exec('BEGIN');
    const r3 = syncRecords(db, '/repo', req([parentOp]), adapter);
    db.exec('COMMIT');
    expect(r3.waiting).toBe(0);
  });

  it('returns conflict instead of throwing TypeError on malformed notes elements (F3441)', () => {
    const mk = (
      opId: string,
      replicaId: string,
      seq: number,
      parents: string[],
      notes: unknown,
    ): RecordOp => ({
      schema: 1,
      domain: 'kanban',
      projectId: 'proj_01J00000000000000000000000',
      entityId: 'items:1',
      opId,
      replicaId,
      seq,
      parents,
      kind: 'put',
      payload: { notes },
    });

    const rA = 'a'.repeat(32);
    const rB = 'b'.repeat(32);

    const root1 = mk('01J00000000000000000000001', rA, 1, [], []);
    const c1a = mk('01J00000000000000000000002', rA, 2, [root1.opId], [{ id: '1', text: 'ok' }]);
    const c1b = mk('01J00000000000000000000003', rB, 1, [root1.opId], [null]);
    expect(mergeVersions([root1, c1a, c1b]).conflict).toBe(true);

    const root2 = mk('01J00000000000000000000001', rA, 1, [], [null]);
    const c2a = mk(
      '01J00000000000000000000002',
      rA,
      2,
      [root2.opId],
      [null, { id: '1', text: 'a' }],
    );
    const c2b = mk(
      '01J00000000000000000000003',
      rB,
      1,
      [root2.opId],
      [null, { id: '2', text: 'b' }],
    );
    expect(mergeVersions([root2, c2a, c2b]).conflict).toBe(true);

    const root3 = mk('01J00000000000000000000001', rA, 1, [], []);
    const c3a = mk('01J00000000000000000000002', rA, 2, [root3.opId], [{ id: '1', text: 'a' }]);
    const c3b = mk('01J00000000000000000000003', rB, 1, [root3.opId], [{ id: '2', text: 'b' }]);
    const merged = mergeVersions([root3, c3a, c3b]);
    expect(merged.conflict).toBe(false);
    expect(merged.value?.notes).toHaveLength(2);
  });
});
