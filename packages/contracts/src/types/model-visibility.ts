/**
 * Shared model-visibility policy for memory records (SAGE and friends).
 *
 * Lives in `@wrongstack/contracts` because every model-bound consumer —
 * the SAGE middleware (automatic recall, evidence refresh), the store's
 * audience retrieval, the daily triage/distillation worker, and the
 * afterRun companion worker — depends on this package, and the policy must
 * be ONE rule, not one copy per consumer (the `findMemoriesForFile`
 * session-leak incident showed what an independently-written copy costs).
 *
 * Semantics, in evaluation order:
 *  1. Status filter: `statuses ?? ['active']` — lifecycle history does not
 *     enter model context. Explicit `statuses` (e.g. mutation triggers that
 *     also admit `stale`) are honored, EXCEPT:
 *  2. `contextPolicy: 'never'` is an absolute ban. It is rejected even when
 *     the caller pins statuses, because the record's owner asked that its
 *     text never reach ANY model channel.
 *  3. Audience exclusion: unless `includeAudienceScoped` is true, a record
 *     carrying an `audience` selector is role/target-bound and must not be
 *     broadcast into general model context.
 *  4. Session ownership (mirrors `buildSessionClause` / `isVisibleToSession`
 *     in `@wrongstack/sage`): `includeAllSessions` wins, then a session-scoped
 *     record must be owned by `sessionId`, then unscoped callers see only
 *     unowned records.
 *  5. Failed validity: `validityFailed: true` drops the record from model
 *     context (a validity review found an unsatisfied check).
 *
 * Trusted UI/admin read routes (`listSage`, `listSagePage`, doctor/hygiene,
 * `getSage` by id) intentionally bypass this policy so operators keep full
 * audit and recovery access.
 */

/** Structural minimum every consumer's record satisfies; `Sage` is a subtype. */
export interface ModelVisibilityRecord {
  status: string;
  scope: string;
  ownerSessionId?: string | null | undefined;
  /** Presence alone marks the record audience-scoped. */
  audience?: unknown;
  contextPolicy?: string | undefined;
}

export interface ModelVisibilityQuery {
  /** Default `['active']`. Honored unless rule 2 vetoes. */
  statuses?: readonly string[] | undefined;
  sessionId?: string | undefined;
  includeAllSessions?: boolean | undefined;
  includeAudienceScoped?: boolean | undefined;
  /** True when a validity review found an unsatisfied check. */
  validityFailed?: boolean | undefined;
}

/** Absolute LLM-context ban: `contextPolicy: 'never'` wins over everything. */
export function isBannedFromModelContext(
  record: Pick<ModelVisibilityRecord, 'contextPolicy'>,
): boolean {
  return record.contextPolicy === 'never';
}

/** Can this record enter model context through the queried channel? */
export function isVisibleForModelContext(
  record: ModelVisibilityRecord,
  query?: ModelVisibilityQuery,
): boolean {
  const statuses = query?.statuses ?? ['active'];
  if (!statuses.includes(record.status)) return false;
  if (isBannedFromModelContext(record)) return false;
  if (query?.includeAudienceScoped !== true && record.audience != null) return false;
  if (!query?.includeAllSessions && record.scope === 'session') {
    if (query?.sessionId) {
      if (record.ownerSessionId !== query.sessionId) return false;
    } else if (record.ownerSessionId != null) {
      return false;
    }
  }
  return query?.validityFailed !== true;
}

/** Filter a model-facing list down to model-visible records. */
export function filterVisibleForModelContext<T extends ModelVisibilityRecord>(
  records: readonly T[],
  query?: ModelVisibilityQuery,
): T[] {
  return records.filter((record) => isVisibleForModelContext(record, query));
}
