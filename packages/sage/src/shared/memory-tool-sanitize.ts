import { STATUS_VALUES } from '../tools/tool-schema-helpers.js';
import type { MemoryGraphEdge, Sage, SageSearchOptions } from '../types.js';
import { isModelVisibleSage } from './model-visibility.js';

/**
 * Readback sanitization and graph-edge filtering for the MODEL-FACING SAGE
 * tool surface. This module consumes the shared `isModelVisibleSage` policy
 * — it adds no visibility rules of its own, so it must stay in sync with
 * `shared/model-visibility.ts` rather than restate any clause.
 *
 * Trusted UI/admin routes intentionally bypass all of this.
 */

/**
 * Any-status visibility probe: fires only on the clauses that are
 * status-independent (`contextPolicy: 'never'`, scope pin, session
 * ownership). Used for mutation targets and graph endpoints, where a
 * restricted record must stay hidden no matter which lifecycle state it is
 * in (a neverInject tombstone is still banned).
 */
const ANY_STATUS_OPTS: SageSearchOptions = {
  includeStatuses: [...STATUS_VALUES],
};

/**
 * Minimal ack stub replacing a readback the caller may not see. Carries the
 * identity and lifecycle the write confirmation needs — never the text,
 * anchors, tags, sources, or relationship ids of the restricted record.
 */
export function redactSageReadback(memory: Sage): Sage {
  return {
    id: memory.id,
    revision: memory.revision,
    scope: memory.scope,
    kind: memory.kind,
    status: memory.status,
    text: '[redacted: restricted memory]',
    importance: 0,
    confidence: 0,
    freshness: 0,
    tags: [],
    anchors: [],
    sources: [],
    createdAt: memory.createdAt,
    updatedAt: memory.updatedAt,
  };
}

/** Readback for a mutation: full body when visible, ack stub when not. */
export function sanitizeSageReadback(memory: Sage, sessionId?: string): Sage {
  return isModelVisibleSage(memory, {
    ...(sessionId !== undefined ? { sessionId } : {}),
    includeStatuses: [...STATUS_VALUES],
  })
    ? memory
    : redactSageReadback(memory);
}

/**
 * True when the caller may be shown a linkage (candidate targeting,
 * supersession chain head) to this memory. Missing records are not visible —
 * fail closed.
 */
export function isLinkVisibleSage(memory: Sage | null | undefined, sessionId?: string): boolean {
  if (!memory) return false;
  return isModelVisibleSage(memory, {
    ...(sessionId !== undefined ? { sessionId } : {}),
    ...ANY_STATUS_OPTS,
  });
}

/** Memory node id embedded in a graph edge endpoint (`mem:<id>`). */
function edgeMemoryId(node: string | undefined): string | undefined {
  if (typeof node !== 'string') return undefined;
  return node.startsWith('mem:') ? node.slice('mem:'.length) : undefined;
}

/**
 * Drop graph edges that touch a restricted (or unknown) memory. Node ids and
 * structural evidence on such an edge still reveal the banned record's
 * existence and its anchors, so the whole edge goes — not just its labels.
 * Non-memory endpoints (file:/symbol:/dir:/session: nodes) pass through.
 */
export async function filterModelVisibleGraphEdges(
  edges: readonly MemoryGraphEdge[],
  getSage: (id: string) => Promise<Sage | null | undefined>,
  sessionId?: string,
): Promise<MemoryGraphEdge[]> {
  const cache = new Map<string, Promise<Sage | null | undefined>>();
  const load = (id: string): Promise<Sage | null | undefined> => {
    let entry = cache.get(id);
    if (!entry) {
      entry = getSage(id);
      cache.set(id, entry);
    }
    return entry;
  };
  const result: MemoryGraphEdge[] = [];
  for (const edge of edges) {
    const endpoints = [edgeMemoryId(edge.from), edgeMemoryId(edge.to)].filter(
      (id): id is string => id !== undefined,
    );
    let visible = true;
    for (const id of endpoints) {
      if (!(await isLinkVisibleSage(await load(id), sessionId))) {
        visible = false;
        break;
      }
    }
    if (visible) result.push(edge);
  }
  return result;
}
