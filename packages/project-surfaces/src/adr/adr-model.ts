import type {
  ArchitectureDecision,
  ArchitectureDecisionContent,
  ArchitectureDecisionStatus,
} from '@wrongstack/core/storage';

/**
 * Runs one `/adr <args>` command on the surface's project and resolves with the text it printed,
 * or rejects with the engine's error. Each application implements it over its own transport (the
 * WebUI's WebSocket `command.run`, the desktop's engine command).
 */
export interface AdrClient {
  run(args: string, signal?: AbortSignal): Promise<string>;
}

/** One row of `list-json`: enough to filter, count and chain without opening the record. */
export interface AdrSummary
  extends Pick<
    ArchitectureDecision,
    'id' | 'title' | 'status' | 'revision' | 'contentHash' | 'updatedAt'
  > {
  /** Older engines leave these out of the page. */
  createdAt?: string | undefined;
  /** The register's own order (1 for the first decision recorded); a label, never an id. */
  number?: number | undefined;
  scope?: string[] | undefined;
  supersedes?: string | undefined;
  supersededBy?: string | undefined;
}

export interface AdrPage {
  records: AdrSummary[];
  total: number;
  nextOffset: number | null;
}

export interface AdrInboxSummary {
  projectId: string;
  pending: number;
  total: number;
  version: string;
}

/** Review order: what needs a person first, then what guides agents, then the record. */
export const ADR_STATUSES: readonly ArchitectureDecisionStatus[] = [
  'proposed',
  'accepted',
  'superseded',
  'rejected',
  'deprecated',
];

export type AdrStatusFilter = ArchitectureDecisionStatus | 'all';

/** The HueChip tone a status reads in. */
export function adrStatusTone(
  status: ArchitectureDecisionStatus,
): 'warning' | 'success' | 'info' | 'destructive' | 'primary' {
  switch (status) {
    case 'proposed':
      return 'warning';
    case 'accepted':
      return 'success';
    case 'superseded':
      return 'info';
    case 'rejected':
      return 'destructive';
    default:
      return 'primary';
  }
}

/** Records per status, and the total. */
export function adrCounts(records: readonly AdrSummary[]): Record<AdrStatusFilter, number> {
  const counts = { all: records.length } as Record<AdrStatusFilter, number>;
  for (const status of ADR_STATUSES) counts[status] = 0;
  for (const record of records) {
    if ((record.status as string) !== 'all' && Object.hasOwn(counts, record.status)) {
      counts[record.status] = counts[record.status] + 1;
    }
  }
  return counts;
}

/**
 * The records a filter keeps: a status, and words that must all appear in the title, the id or
 * a scope path (case-insensitive). Order is kept (the engine lists proposals first, newest first).
 */
export function filterAdrs(
  records: readonly AdrSummary[],
  status: AdrStatusFilter,
  query: string,
): AdrSummary[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  return records.filter((record) => {
    if (status !== 'all' && record.status !== status) return false;
    if (!words.length) return true;
    const haystack = [
      record.number ? `#${record.number}` : '',
      record.title,
      record.id,
      ...(record.scope ?? []),
    ]
      .join('\n')
      .toLowerCase();
    return words.every((word) => haystack.includes(word));
  });
}

/**
 * The decision's line of succession through the loaded records: the ones it replaced (oldest
 * first) and the ones that replaced it (newest last). A cycle or a missing link ends the walk.
 */
export function adrLineage(
  id: string,
  records: readonly AdrSummary[],
): { before: AdrSummary[]; after: AdrSummary[] } {
  const byId = new Map(records.map((record) => [record.id, record]));
  const seen = new Set([id]);
  const before: AdrSummary[] = [];
  for (let at = byId.get(id)?.supersedes; at && !seen.has(at); ) {
    seen.add(at);
    const record = byId.get(at);
    if (!record) break;
    before.unshift(record);
    at = record.supersedes;
  }
  const after: AdrSummary[] = [];
  for (let at = byId.get(id)?.supersededBy; at && !seen.has(at); ) {
    seen.add(at);
    const record = byId.get(at);
    if (!record) break;
    after.push(record);
    at = record.supersededBy;
  }
  return { before, after };
}

/** A blank proposal. */
export function emptyAdrDraft(): ArchitectureDecisionContent {
  return {
    title: '',
    context: '',
    decision: '',
    alternatives: [],
    consequences: [],
    constraints: [],
    scope: [],
    revisitWhen: '',
  };
}

/**
 * A draft from a record: its own content to revise a proposal, or (`replacement`) the same
 * content as a new proposal that supersedes the accepted record.
 */
export function adrDraftFrom(
  record: ArchitectureDecision,
  replacement = false,
): ArchitectureDecisionContent {
  const supersedes = replacement ? record.id : record.supersedes;
  return {
    title: record.title,
    context: record.context,
    decision: record.decision,
    alternatives: record.alternatives,
    consequences: record.consequences,
    constraints: record.constraints,
    scope: record.scope,
    revisitWhen: record.revisitWhen,
    ...(record.checks?.length ? { checks: record.checks } : {}),
    ...(supersedes ? { supersedes } : {}),
  };
}

/** The proposal the engine receives: list fields trimmed, blank lines dropped. */
export function normalizeAdrProposal(
  draft: ArchitectureDecisionContent,
): ArchitectureDecisionContent {
  const lines = (values: readonly string[]) => values.map((value) => value.trim()).filter(Boolean);
  return {
    ...draft,
    alternatives: lines(draft.alternatives),
    consequences: lines(draft.consequences),
    constraints: lines(draft.constraints),
    scope: lines(draft.scope),
  };
}

/** The displayed record no longer matches the list: a review would act on stale content. */
export function adrIsStale(
  selected: ArchitectureDecision | null,
  records: readonly AdrSummary[],
): boolean {
  if (!selected) return false;
  const current = records.find((record) => record.id === selected.id);
  return (
    !!current &&
    (current.revision !== selected.revision || current.contentHash !== selected.contentHash)
  );
}

/** A short, stable label for an `ADR-<uuid>` id: its first block. */
/** How a decision is named on screen: its register number (`#3`), else its short id. */
export function adrLabel(record: Pick<AdrSummary, 'id' | 'number'>): string {
  return record.number ? `#${record.number}` : adrShortId(record.id);
}

export function adrShortId(id: string): string {
  const match = /^ADR-([0-9a-f]{8})/i.exec(id);
  return match ? `ADR-${match[1]}` : id;
}

/**
 * A stored timestamp in the display language ("Nov 29, 2026, 10:00 PM"), with the original kept
 * for a value that is not a date. `locale` is the display language; undefined uses the system's.
 */
export function adrDateTime(value: string, locale?: string | undefined): string {
  const date = new Date(value);
  if (!value || Number.isNaN(date.getTime())) return value;
  try {
    return date.toLocaleString(locale, { dateStyle: 'medium', timeStyle: 'short' });
  } catch {
    return value;
  }
}
