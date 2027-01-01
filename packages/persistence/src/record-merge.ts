import { isDeepStrictEqual as same } from 'node:util';

export type SyncDomain = 'sage' | 'kanban';
export type Portable = Record<string, unknown>;

export interface RecordOp {
  schema: 1;
  domain: SyncDomain;
  projectId: string;
  entityId: string;
  opId: string;
  replicaId: string;
  seq: number;
  parents: string[];
  kind: 'put' | 'delete' | 'resolve';
  payload: Portable | null;
}

export interface RecordRequest {
  scope: string;
  projectId: string;
  replicaId: string;
  root: string;
  incoming: RecordOp[];
  initialize?: boolean;
  resolution?: { entityId: string; heads: string[]; value: Portable | null };
}

export interface RecordResult {
  outgoing: RecordOp[];
  pending: number;
  waiting: number;
  confirmed: number;
  conflicts: number;
  reviews: number;
  /** Conflicted entities with their current heads, for explicit resolutions. */
  resolutions: Array<{ entityId: string; heads: string[] }>;
}

export interface MergeResult {
  heads: string[];
  value: Portable | null;
  conflict: boolean;
}

const conflict: (heads: string[]) => MergeResult = (heads) => ({
  heads,
  conflict: true,
  value: null,
});

// A multi-value register. Keep the actual heads, never a synthetic revision whose
// parents would depend on the order in which the network delivered the ops.
export function mergeVersions(events: RecordOp[]): MergeResult {
  const graph = new Map(events.map((event) => [event.opId, event]));
  const tips = new Set(graph.keys());
  for (const event of events) for (const parent of event.parents) tips.delete(parent);
  const heads = [...tips].sort();
  if (!heads.length) throw new Error('Empty or cyclic record history');
  const records = heads.map((id) => graph.get(id)?.payload ?? null);
  const first = records[0] ?? null;
  if (records.every((record) => same(record, first)))
    return { heads, conflict: false, value: first };
  function ancestors(id: string): Set<string> {
    const found = new Set<string>([id]);
    for (const key of found) for (const parent of graph.get(key)?.parents ?? []) found.add(parent);
    return found;
  }
  const paths = heads.map(ancestors);
  const common = new Set([...graph.keys()].filter((key) => paths.every((path) => path.has(key))));
  for (const event of events)
    if (paths.every((path) => path.has(event.opId)))
      for (const parent of event.parents) common.delete(parent);
  const bases = [...common].map((key) => graph.get(key)?.payload ?? null);
  const base = bases[0] ?? null;
  // Independently bootstrapped identical rows are equivalent roots; never infer
  // a base just because two unrelated edits happen to share one field.
  if (!base || !bases.every((value) => same(value, base))) return conflict(heads);
  if (records.some((record) => !record))
    // A tombstone wins only against unchanged siblings; delete versus edit is
    // a conflict whose content stays preserved for review.
    return records.every((record) => !record || same(record, base))
      ? { heads, conflict: false, value: null }
      : conflict(heads);
  const result: Portable = {};
  for (const field of new Set([base, ...records].flatMap((record) => Object.keys(record ?? {})))) {
    const original = Object.hasOwn(base, field) ? base[field] : undefined;
    const changes = records
      .map((record) => (record && Object.hasOwn(record, field) ? record[field] : undefined))
      .filter((value) => !same(value, original));
    let next = changes.length ? changes[0] : original;
    if (changes.some((value) => !same(value, next))) {
      if (
        field === 'tags' &&
        Array.isArray(original) &&
        changes.every(
          (change) => Array.isArray(change) && original.every((tag) => change.includes(tag)),
        )
      ) {
        next = [...new Set(changes.flat())].sort();
      } else if (field === 'notes' && Array.isArray(original)) {
        const isNote = (value: unknown): value is { id: string } =>
          typeof value === 'object' &&
          value !== null &&
          !Array.isArray(value) &&
          typeof (value as { id?: unknown }).id === 'string';
        if (!original.every(isNote)) return conflict(heads);
        const notes = new Map(original.map((note) => [note.id, note]));
        for (const list of changes) {
          if (
            !Array.isArray(list) ||
            !list.every(isNote) ||
            !original.every((note) => list.some((item) => same(note, item)))
          )
            return conflict(heads);
          for (const note of list) {
            if (notes.has(note.id) && !same(notes.get(note.id), note)) return conflict(heads);
            notes.set(note.id, note);
          }
        }
        next = [...notes.keys()].sort().map((id) => notes.get(id));
      } else return conflict(heads);
    }
    if (next !== undefined) {
      Object.defineProperty(result, field, {
        value: next,
        enumerable: true,
        writable: true,
        configurable: true,
      });
    }
  }
  return { heads, conflict: false, value: result };
}
