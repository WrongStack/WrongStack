import type { DatabaseSync } from 'node:sqlite';
import type { MergeResult, Portable, RecordAdapter } from '@wrongstack/persistence';
import { sqliteRowToMemory } from './sqlite-store-codec.js';
import type { Sage } from './types.js';

// ADR-61e8d248 §4: portable SAGE records carry memory id, project/file/symbol
// scope, text, tags and portable relations. Status, counters, embeddings, FTS
// and audit stay local; incoming text stays untrusted until local review while
// independent tag and anchor merges apply.
const SHARED_SCOPES = new Set(['project', 'file', 'symbol']);
const MAX_MEMORY_TEXT = 64 * 1024;

export interface SageRecordHost {
  db: DatabaseSync;
  upsert(memory: Sage): void;
  anchors(memory: Sage): void;
  deleteEdges(nodeId: string): void;
}

/** Owner capture DDL. Installed with the journal inside the owner's transaction. */
export const SAGE_RECORD_CAPTURE = `
CREATE TRIGGER IF NOT EXISTS sage_ps_insert AFTER INSERT ON memories
WHEN (SELECT muted FROM ps_binding)=0 AND json_valid(new.data)
  AND new.scope IN ('project','file','symbol')
BEGIN
  INSERT INTO ps_changes(id, before_json, after_json) VALUES(new.id, NULL, new.data);
END;
CREATE TRIGGER IF NOT EXISTS sage_ps_update AFTER UPDATE ON memories
WHEN (SELECT muted FROM ps_binding)=0 AND json_valid(new.data) AND json_valid(old.data)
  AND (new.scope IN ('project','file','symbol') OR old.scope IN ('project','file','symbol'))
BEGIN
  INSERT INTO ps_changes(id, before_json, after_json) VALUES(new.id, old.data, new.data);
END;
CREATE TRIGGER IF NOT EXISTS sage_ps_delete AFTER DELETE ON memories
WHEN (SELECT muted FROM ps_binding)=0 AND old.scope IN ('project','file','symbol')
BEGIN
  INSERT INTO ps_changes(id, before_json, after_json) VALUES(old.id, old.data, NULL);
END;`;

function anchorPortable(anchor: Sage['anchors'][number]): Portable {
  const value: Portable = { type: anchor.type };
  if (anchor.path !== undefined) value['path'] = anchor.path;
  if (anchor.symbol !== undefined) value['symbol'] = anchor.symbol;
  if (anchor.command !== undefined) value['command'] = anchor.command;
  if (anchor.role !== undefined) value['role'] = anchor.role;
  return value;
}

const ANCHOR_TYPES = ['file', 'directory', 'symbol', 'package', 'command', 'test', 'git', 'agent'] as const;

function anchorMemory(value: unknown): Sage['anchors'][number] {
  const source = (value ?? {}) as Portable;
  const type = source['type'];
  if (typeof type !== 'string' || !ANCHOR_TYPES.includes(type as (typeof ANCHOR_TYPES)[number]))
    throw new Error(`Record anchor carries an invalid type: ${String(type)}`);
  const anchor: Sage['anchors'][number] = { type: type as (typeof ANCHOR_TYPES)[number] };
  if (typeof source['path'] === 'string') anchor.path = source['path'];
  if (typeof source['symbol'] === 'string') anchor.symbol = source['symbol'];
  if (typeof source['command'] === 'string') anchor.command = source['command'];
  if (typeof source['role'] === 'string') anchor.role = source['role'];
  return anchor;
}

function portable(memory: Sage): Portable {
  // ADR-61e8d248 §4: timestamps, counters, embeddings and FTS are local
  // metadata — synced records carry only scope, kind, text, tags, anchors.
  return {
    scope: memory.scope,
    kind: memory.kind,
    text: memory.text,
    tags: memory.tags,
    anchors: memory.anchors.map(anchorPortable),
  };
}

function projected(local: Sage, value: Portable): Sage {
  return {
    ...local,
    scope: value['scope'] as Sage['scope'],
    kind: value['kind'] as Sage['kind'],
    text: String(value['text']),
    tags: Array.isArray(value['tags']) ? (value['tags'] as string[]) : [],
    anchors: Array.isArray(value['anchors']) ? (value['anchors'] as unknown[]).map(anchorMemory) : [],
  };
}

function fresh(id: string, value: Portable): Sage {
  const updatedAt =
    typeof value['updatedAt'] === 'string' ? value['updatedAt'] : new Date().toISOString();
  return {
    id,
    revision: 1,
    scope: value['scope'] as Sage['scope'],
    kind: value['kind'] as Sage['kind'],
    status: 'active',
    text: String(value['text']),
    importance: 0.5,
    confidence: 0.5,
    freshness: 1,
    tags: Array.isArray(value['tags']) ? (value['tags'] as string[]) : [],
    anchors: Array.isArray(value['anchors']) ? (value['anchors'] as unknown[]).map(anchorMemory) : [],
    sources: [],
    createdAt: updatedAt,
    updatedAt,
  };
}

export function sageRecordAdapter(host: SageRecordHost): RecordAdapter {
  return {
    domain: 'sage',
    capture: SAGE_RECORD_CAPTURE,
    // ADR-61e8d248 §2: the enrolling device exports pre-existing allowed rows.
    seed: `INSERT INTO ps_changes(id, before_json, after_json)
SELECT id, NULL, data FROM memories
WHERE json_valid(data) AND scope IN ('project','file','symbol');`,
    project(id, raw) {
      if (raw === null) return new Map();
      const memory = JSON.parse(raw) as Sage;
      if (!SHARED_SCOPES.has(memory.scope)) return new Map();
      // ADR-61e8d248 §4: deletion is an explicit tombstone. hardDeleteSage is
      // a soft-delete shim, so a deleted-status row projects as absent.
      if (memory.status === 'deleted') return new Map();
      return new Map([[id, portable(memory)]]);
    },
    validate(id, value) {
      if (!SHARED_SCOPES.has(String(value['scope'])))
        throw new Error(`Record ${id} carries an unshared scope`);
      if (typeof value['text'] !== 'string' || value['text'].length > MAX_MEMORY_TEXT)
        throw new Error(`Record ${id} carries invalid text`);
      if (typeof value['kind'] !== 'string')
        throw new Error(`Record ${id} carries an invalid kind`);
      const tags = value['tags'];
      if (!Array.isArray(tags) || !tags.every((tag) => typeof tag === 'string'))
        throw new Error(`Record ${id} carries invalid tags`);
      const anchors = value['anchors'];
      if (
        !Array.isArray(anchors) ||
        !anchors.every(
          (anchor) => !!anchor && typeof anchor === 'object' && typeof (anchor as Portable)['type'] === 'string',
        )
      )
        throw new Error(`Record ${id} carries invalid anchors`);
    },
    apply(entityId, merged: MergeResult, origin: 'merge' | 'resolution') {
      const value = merged.value;
      if (!value) {
        // Tombstone: the DELETE fires the FTS, HQ and (muted) capture triggers.
        host.db.prepare('DELETE FROM memories WHERE id=?').run(entityId);
        host.deleteEdges(entityId);
        return 'applied';
      }
      const row = host.db.prepare('SELECT data FROM memories WHERE id=?').get(entityId) as
        | { data: string }
        | undefined;
      const local = row ? sqliteRowToMemory(row) : undefined;
      // ADR-61e8d248 §4: differing text from another replica parks for review;
      // independent tag and anchor merges write through, and a user resolution
      // is an explicit approval that always writes through.
      if (origin === 'merge' && local && local.text !== String(value['text'])) return 'review';
      const memory = local ? projected(local, value) : fresh(entityId, value);
      host.upsert(memory);
      host.anchors(memory);
      return 'applied';
    },
  };
}
