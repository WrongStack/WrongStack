import { randomBytes } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import { isDeepStrictEqual as same } from 'node:util';
import {
  type MergeResult,
  mergeVersions,
  type Portable,
  type RecordOp,
  type RecordRequest,
  type RecordResult,
  type SyncDomain,
} from './record-merge.js';

export interface RecordAdapter {
  domain: SyncDomain;
  /** Trigger DDL the owner installs so edits land in ps_changes inside its own transaction. */
  capture: string;
  /** One-time SELECT/INSERT DDL seeding pre-existing allowed rows at enrollment. */
  seed?: string;
  project(id: string, raw: string | null): Map<string, Portable>;
  validate(id: string, value: Portable): void;
  apply(id: string, merged: MergeResult, origin: 'merge' | 'resolution'): 'applied' | 'review';
}

const ulid = /^[0-7][0-9A-HJKMNP-TV-Z]{25}$/;
const hex = /^[0-9a-f]{32}$/;
const projectId = /^proj_[0-7][0-9A-HJKMNP-TV-Z]{25}$/;
const scopeId = /^[a-f0-9]{64}$/;

class MissingParentError extends Error {}

function operationId(): string {
  let bits = (BigInt(Date.now()) << 80n) | BigInt(`0x${randomBytes(10).toString('hex')}`);
  let id = '';
  for (let i = 0; i < 26; i++, bits >>= 5n)
    id = '0123456789ABCDEFGHJKMNPQRSTVWXYZ'.charAt(Number(bits & 31n)) + id;
  return id;
}

function inTransaction(db: DatabaseSync): boolean {
  return db.isTransaction === true || (db as { inTransaction?: boolean }).inTransaction === true;
}

export function recordsEnabled(db: DatabaseSync): boolean {
  return Boolean(
    db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='ps_binding'").get(),
  );
}

function initialize(db: DatabaseSync, binding: string, adapter: RecordAdapter): void {
  db.exec(`CREATE TABLE ps_binding(binding TEXT PRIMARY KEY, muted INTEGER NOT NULL);
  CREATE TABLE ps_changes(n INTEGER PRIMARY KEY, id TEXT NOT NULL, before_json TEXT, after_json TEXT);
  CREATE TABLE ps_ops(op TEXT PRIMARY KEY, entity TEXT NOT NULL, replica TEXT NOT NULL, seq INTEGER NOT NULL, body TEXT NOT NULL, pending INTEGER NOT NULL, UNIQUE(replica,seq));
  CREATE INDEX ps_history ON ps_ops(entity);
  CREATE INDEX ps_outgoing ON ps_ops(pending,seq);
  CREATE TABLE ps_heads(entity TEXT PRIMARY KEY, heads TEXT NOT NULL, merged TEXT NOT NULL, state TEXT NOT NULL);
  CREATE TABLE ps_waiting(op TEXT PRIMARY KEY, replica TEXT NOT NULL, seq INTEGER NOT NULL, body TEXT NOT NULL);`);
  db.prepare('INSERT INTO ps_binding VALUES(?,0)').run(binding);
  if (adapter.capture.trim()) db.exec(adapter.capture);
  if (adapter.seed?.trim()) db.exec(adapter.seed);
}

// Caller holds the owner's write transaction. Never await a transport inside it:
// capture, incoming ops, publication and every owner write roll back together.
export function syncRecords(
  db: DatabaseSync,
  root: string,
  input: RecordRequest,
  adapter: RecordAdapter,
): RecordResult {
  const { projectId: id, replicaId, scope: recordScope, incoming, resolution } = input;
  const { domain } = adapter;
  if (
    root !== input.root ||
    !projectId.test(id) ||
    !hex.test(replicaId) ||
    !scopeId.test(recordScope)
  )
    throw new Error('Invalid record sync request');
  if (!Array.isArray(incoming) || incoming.length > 100 || !inTransaction(db))
    throw new Error('Record sync requires an owner transaction and a bounded batch');
  const binding = JSON.stringify([root, id, replicaId, recordScope, domain]);
  if (!recordsEnabled(db)) {
    if (input.initialize !== true) throw new Error('Record sync is not enrolled; initialize first');
    initialize(db, binding, adapter);
  }
  const bound = db.prepare('SELECT binding FROM ps_binding').get() as
    | { binding: string }
    | undefined;
  if (!bound || !same(bound.binding, binding)) throw new Error('Binding mismatch');

  const history = (entity: string): RecordOp[] =>
    (
      db.prepare('SELECT body FROM ps_ops WHERE entity=?').all(entity) as Array<{ body: string }>
    ).map((row) => JSON.parse(row.body) as RecordOp);
  const seqOf = db.prepare('SELECT coalesce(max(seq),0) AS n FROM ps_ops WHERE replica=?');
  const parkedBetween = db.prepare(
    'SELECT count(DISTINCT seq) AS n FROM ps_waiting WHERE replica=? AND seq>? AND seq<?',
  );
  const lastSeq = (replica: string) => Number((seqOf.get(replica) as { n: number } | undefined)?.n);
  const insert = db.prepare('INSERT INTO ps_ops VALUES(?,?,?,?,?,?)');
  const headOf = db.prepare('SELECT heads, merged, state FROM ps_heads WHERE entity=?');

  function append(op: RecordOp, local: boolean): void {
    const { entityId: entity, opId, parents, payload } = op;
    if (
      op.projectId !== id ||
      op.domain !== domain ||
      op.schema !== 1 ||
      typeof entity !== 'string' ||
      !entity ||
      entity.length > 512 ||
      !hex.test(op.replicaId) ||
      !ulid.test(opId) ||
      !Number.isSafeInteger(op.seq) ||
      op.seq <= 0
    )
      throw new Error('Invalid record operation');
    if (
      !Array.isArray(parents) ||
      parents.length > 64 ||
      new Set(parents).size !== parents.length ||
      !parents.every((parent) => ulid.test(parent))
    )
      throw new Error('Invalid record parents');
    if (
      !['put', 'delete', 'resolve'].includes(op.kind) ||
      (op.kind !== 'resolve' && (payload === null) !== (op.kind === 'delete'))
    )
      throw new Error('Invalid record kind');
    if (payload !== null) adapter.validate(entity, payload);
    const existing = db
      .prepare('SELECT body FROM ps_ops WHERE op=? OR (replica=? AND seq=?)')
      .all(opId, op.replicaId, op.seq) as Array<{ body: string }>;
    if (existing.length) {
      const row = existing[0];
      if (existing.length !== 1 || !row || !same(JSON.parse(row.body) as RecordOp, op))
        throw new Error('Forked or conflicting record history');
      // A redelivered own op confirms the publication instead of duplicating it.
      if (!local && op.replicaId === replicaId)
        db.prepare('UPDATE ps_ops SET pending=0 WHERE op=?').run(opId);
      return;
    }
    const existingWaiting = db
      .prepare('SELECT body FROM ps_waiting WHERE op=? OR (replica=? AND seq=?)')
      .all(opId, op.replicaId, op.seq) as Array<{ body: string }>;
    if (existingWaiting.length) {
      const row = existingWaiting[0];
      if (existingWaiting.length !== 1 || !row || !same(JSON.parse(row.body) as RecordOp, op))
        throw new Error('Forked or conflicting record history');
    }
    if (!local && op.replicaId === replicaId)
      throw new Error('Unrecognized own record publication; re-enroll the device');
    const last = lastSeq(op.replicaId);
    if (op.seq !== last + 1) {
      // Operations that follow a parked one wait behind it; any other gap is a fork.
      const parked = parkedBetween.get(op.replicaId, last, op.seq) as { n: number } | undefined;
      if (!local && op.seq > last && Number(parked?.n) === op.seq - last - 1)
        throw new MissingParentError('Waiting for an earlier operation of this replica');
      throw new Error('Forked replica sequence');
    }
    const all = history(entity);
    if (!parents.every((parent) => all.some((event) => event.opId === parent)))
      throw new MissingParentError('Unknown record parent');
    if (
      op.kind === 'put' &&
      parents.some((parent) => all.find((event) => event.opId === parent)?.payload === null)
    )
      throw new Error('Edit after deletion requires an explicit resolution');
    insert.run(opId, entity, op.replicaId, op.seq, JSON.stringify(op), local ? 1 : 0);
    // A resolution settles only the heads it names. A concurrent edit its author had not
    // seen stays a head, so every replica reaches the same state in any delivery order.
    const merged = mergeVersions([...all, op]);
    const settled = op.kind === 'resolve' && merged.heads.length === 1;
    const prior = headOf.get(entity) as { merged: string } | undefined;
    const state = merged.conflict
      ? 'conflict'
      : local && op.kind !== 'resolve'
        ? 'applied'
        : adapter.apply(entity, merged, settled ? 'resolution' : 'merge');
    // Conflicts and review verdicts keep the previously applied value; the
    // untrusted or competing content stays parked until a resolution lands.
    const stored = state === 'applied' ? JSON.stringify(merged.value) : (prior?.merged ?? 'null');
    db.prepare('INSERT OR REPLACE INTO ps_heads VALUES(?,?,?,?)').run(
      entity,
      JSON.stringify(merged.heads),
      stored,
      state,
    );
  }

  function publish(entity: string, value: Portable | null, expected?: string[]): void {
    const prior = headOf.get(entity) as
      | { heads: string; merged: string; state: string }
      | undefined;
    let parents: string[] = [];
    if (prior) parents = JSON.parse(prior.heads) as string[];
    if (expected) {
      // A resolution whose heads moved while it waited is rejected, not merged.
      if (!prior || !same(expected, parents)) return;
    } else {
      if (prior?.state === 'conflict' || prior?.state === 'review') return;
      if (prior && same(JSON.parse(prior.merged) as Portable | null, value)) return;
      if (!prior && !value) return;
    }
    const deleted =
      Boolean(value) &&
      parents.some(
        (parent) => history(entity).find((event) => event.opId === parent)?.payload === null,
      );
    append(
      {
        schema: 1,
        domain,
        projectId: id,
        replicaId,
        entityId: entity,
        opId: operationId(),
        seq: lastSeq(replicaId) + 1,
        parents,
        kind: expected || deleted ? 'resolve' : value ? 'put' : 'delete',
        payload: value,
      },
      true,
    );
  }

  // Muting and every resulting owner write roll back together on any failure.
  db.exec('UPDATE ps_binding SET muted=1');
  for (const row of db.prepare('SELECT * FROM ps_changes ORDER BY n').all() as Array<{
    id: unknown;
    before_json: unknown;
    after_json: unknown;
  }>) {
    const before = adapter.project(
      String(row.id),
      typeof row.before_json === 'string' ? row.before_json : null,
    );
    const after = adapter.project(
      String(row.id),
      typeof row.after_json === 'string' ? row.after_json : null,
    );
    for (const entity of new Set([...before.keys(), ...after.keys()]))
      if (!same(before.get(entity), after.get(entity))) publish(entity, after.get(entity) ?? null);
  }
  db.exec('DELETE FROM ps_changes');
  for (const op of incoming) {
    try {
      append(op, false);
    } catch (error) {
      if (error instanceof MissingParentError)
        db.prepare('INSERT OR IGNORE INTO ps_waiting VALUES(?,?,?,?)').run(
          op.opId,
          op.replicaId,
          op.seq,
          JSON.stringify(op),
        );
      else throw error;
    }
  }
  // Promote parked ops whose parents have since arrived, until none can move.
  let progress = true;
  while (progress) {
    progress = false;
    for (const row of db
      .prepare('SELECT op, body FROM ps_waiting ORDER BY replica, seq')
      .all() as Array<{
      op: string;
      body: string;
    }>) {
      const op = JSON.parse(row.body) as RecordOp;
      if (op.seq > lastSeq(op.replicaId) + 1) continue;
      if (
        !op.parents.every((parent) => history(op.entityId).some((event) => event.opId === parent))
      )
        continue;
      db.prepare('DELETE FROM ps_waiting WHERE op=?').run(row.op);
      append(op, false);
      progress = true;
    }
  }
  if (resolution) publish(resolution.entityId, resolution.value, resolution.heads);
  db.exec('UPDATE ps_binding SET muted=0');

  const outgoing: RecordOp[] = [];
  let bytes = 0;
  for (const row of db
    .prepare('SELECT body FROM ps_ops WHERE pending=1 ORDER BY seq LIMIT 100')
    .all() as Array<{
    body: string;
  }>) {
    bytes += Buffer.byteLength(row.body);
    if (bytes > 512 * 1024 && outgoing.length) break;
    outgoing.push(JSON.parse(row.body) as RecordOp);
  }
  const count = (sql: string, ...params: string[]): number =>
    Number((db.prepare(sql).get(...params) as { n: number } | undefined)?.n);
  return {
    outgoing,
    pending: count('SELECT count(*) AS n FROM ps_ops WHERE pending=1'),
    waiting: count('SELECT count(*) AS n FROM ps_waiting'),
    confirmed: count(
      'SELECT coalesce(max(seq),0) AS n FROM ps_ops WHERE replica=? AND pending=0',
      replicaId,
    ),
    conflicts: count("SELECT count(*) AS n FROM ps_heads WHERE state='conflict'"),
    reviews: count("SELECT count(*) AS n FROM ps_heads WHERE state='review'"),
    resolutions: (
      db
        .prepare(
          "SELECT entity, heads FROM ps_heads WHERE state IN ('conflict','review') ORDER BY entity",
        )
        .all() as Array<{
        entity: string;
        heads: string;
      }>
    ).map((row) => ({ entityId: row.entity, heads: JSON.parse(row.heads) as string[] })),
  };
}
