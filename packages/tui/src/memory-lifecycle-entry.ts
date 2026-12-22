export type MemoryLifecycleAction =
  | 'entered'
  | 'updated'
  | 'merged'
  | 'recovered'
  | 'exited'
  | 'related'
  | 'superseded'
  | 'archived'
  | 'staled'
  | 'contradicted';

interface MemoryLifecycleEntryData {
  action: MemoryLifecycleAction;
  label: string;
  detail?: string | undefined;
  /** Full id for copying; the timeline shows only its end. */
  memoryId?: string | undefined;
}

export function memoryLifecycleEntry(
  event: string,
  payload: Record<string, unknown>,
): MemoryLifecycleEntryData | null {
  const fullId = stringValue(payload.memoryId);
  const entry = lifecycleEntry(event, payload, fullId && shortId(fullId));
  // A shortened id cannot be looked up, so keep the full one for copying.
  return entry && fullId ? { ...entry, memoryId: fullId } : entry;
}

function lifecycleEntry(
  event: string,
  payload: Record<string, unknown>,
  memoryId: string | undefined,
): MemoryLifecycleEntryData | null {
  if (event === 'memory.accepted' && memoryId) {
    const kind = stringValue(payload.kind);
    return {
      action: 'entered',
      label: kind ? words(kind) : memoryId,
      detail:
        [health(payload), kind ? memoryId : undefined].filter(Boolean).join(' · ') || undefined,
    };
  }
  if (event === 'memory.merged' && memoryId) {
    return { action: 'merged', label: memoryId };
  }
  if (event === 'memory.recovered' && memoryId) {
    return {
      action: 'recovered',
      label: memoryId,
      detail: stringValue(payload.reason),
    };
  }
  if (event === 'memory.deleted' && memoryId) {
    const removed = numberValue(payload.removedEdges);
    return {
      action: 'exited',
      label: memoryId,
      detail:
        [
          stringValue(payload.reason),
          removed === undefined ? undefined : `${removed} edges removed`,
        ]
          .filter(Boolean)
          .join(' · ') || undefined,
    };
  }
  if (event === 'memory.updated' && memoryId) {
    const status = stringValue(payload.status) ?? 'updated';
    // Explicit deletes immediately emit the richer memory.deleted event.
    if (status === 'deleted') return null;
    return { action: 'updated', label: `${memoryId} → ${status}`, detail: health(payload) };
  }
  if (event === 'memory.graph_edge_added') {
    const from = stringValue(payload.from);
    const to = stringValue(payload.to);
    // File/directory scaffolding is useful graph data but far too noisy for
    // the human timeline. Show direct memory relationships only.
    if (!from?.startsWith('mem:') || !to?.startsWith('mem:')) return null;
    const evidence = Array.isArray(payload.evidence)
      ? payload.evidence.filter((value): value is string => typeof value === 'string')
      : [];
    return {
      action: 'related',
      label: `${shortId(from.slice(4))} ↔ ${shortId(to.slice(4))}`,
      detail: [
        stringValue(payload.relation) ?? 'related_to',
        evidence.length > 0 ? `why: ${evidence.join(', ')}` : undefined,
      ]
        .filter(Boolean)
        .join(' · '),
    };
  }
  if (event === 'memory.relationships_rebuilt') {
    return {
      action: 'related',
      label: 'relationships rebuilt',
      detail: `${numberValue(payload.added) ?? 0} added / ${numberValue(payload.proposed) ?? 0} proposed`,
    };
  }
  if (event === 'memory.superseded' && memoryId) {
    return {
      action: 'superseded',
      label: memoryId,
      detail: stringValue(payload.reason) ?? health(payload),
    };
  }
  if (event === 'memory.archived' && memoryId) {
    return {
      action: 'archived',
      label: memoryId,
      detail: stringValue(payload.reason),
    };
  }
  if (event === 'memory.staled' && memoryId) {
    return {
      action: 'staled',
      label: memoryId,
      detail: stringValue(payload.reason) ?? 'anchor drift detected',
    };
  }
  if (event === 'memory.contradicted' && memoryId) {
    return {
      action: 'contradicted',
      label: memoryId,
      detail: stringValue(payload.reason) ?? 'conflicting evidence',
    };
  }
  return null;
}

/** Only what a reader would act on; full scores are in the memory panel. */
function health(payload: Record<string, unknown>): string | undefined {
  const parts: string[] = [];
  const persistence = stringValue(payload.persistence);
  const confidence = numberValue(payload.confidence);
  const freshness = numberValue(payload.freshness);
  if (persistence) parts.push(words(persistence));
  if (confidence !== undefined && confidence < 0.5) parts.push('low confidence');
  if (freshness !== undefined && freshness < 0.5) parts.push('possibly outdated');
  return parts.join(' · ') || undefined;
}

function words(value: string): string {
  return value.replaceAll('_', ' ');
}

function stringValue(value: unknown): string | undefined {
  return typeof value === 'string' && value.length > 0 ? value : undefined;
}

function numberValue(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined;
}

/** The end of a ULID: its start is a timestamp that recent memories share. */
function shortId(id: string): string {
  if (/^[0-9A-HJKMNP-TV-Z]{26}$/i.test(id)) return `…${id.slice(-6)}`;
  return id.length > 22 ? `${id.slice(0, 19)}…` : id;
}
