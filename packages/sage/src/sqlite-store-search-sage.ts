import type { DatabaseSync } from 'node:sqlite';

import { hybridRerankMemories } from './retrieval/hybrid-rerank.js';
import { boundedLimit, DEFAULT_LIST_LIMIT } from './shared/pagination.js';
import { sqliteRowToMemory } from './sqlite-store-codec.js';
import {
  buildInsideWordsClause,
  buildSessionClause as buildSharedSessionClause,
  ftsPrefixTerms,
  hasUnspacedScript,
  sqliteRowsToMemories,
} from './sqlite-store-search-helpers.js';
import { withSageTextIndex } from './sqlite-store-text-index.js';
import type { Sage, SageSearchOptions } from './types.js';

interface SqliteSearchSageContext {
  stmt: (sql: string) => ReturnType<DatabaseSync['prepare']>;
}

/**
 * Build the SQL clause + params that enforce session isolation.
 *
 * Returns `{ clause: '', params: [] }` (no-op) when `includeAllSessions` is
 * true — administrative surfaces opt into cross-session visibility.
 *
 * When `sessionId` is provided:
 *   `(scope != 'session' OR owner_session_id = ?)`
 * Non-session scopes pass; session-scoped memories must match the caller.
 *
 * When neither is set (unscoped call):
 *   `(scope != 'session' OR owner_session_id IS NULL)`
 * Unowned session memories remain visible for backward compatibility; owned
 * session memories are hidden from callers that did not identify themselves.
 *
 * @param prefix - SQL table alias prefix for FTS join queries (e.g. `'m.'`);
 *   omit for non-aliased queries. Parameterized instead of string-replaced
 *   so both variants come from one function and cannot diverge.
 */
function buildSessionClause(
  opts?: SageSearchOptions,
  prefix = '',
): {
  clause: string;
  params: string[];
} {
  return buildSharedSessionClause(
    { sessionId: opts?.sessionId, includeAllSessions: opts?.includeAllSessions },
    prefix,
  );
}

function maybeRerank(query: string, memories: Sage[], opts?: SageSearchOptions): Sage[] {
  if (opts?.semanticRerank === false) return memories;
  const tokens = query.trim().split(/\s+/).filter(Boolean);
  if (tokens.length < 2 || memories.length <= 1) return memories;
  return hybridRerankMemories(query, memories, 0.25);
}

export function searchSqliteSage(
  ctx: SqliteSearchSageContext,
  query: string,
  opts?: SageSearchOptions,
): Sage[] {
  const limit = boundedLimit(opts?.limit, DEFAULT_LIST_LIMIT, Number.MAX_SAFE_INTEGER);
  const automaticContext = opts?.includeStatuses === undefined;
  const statusFilter = opts?.includeStatuses ?? ['active'];
  if (statusFilter.length === 0) return [];
  const scopeFilter = opts?.scope;
  const scopeClause = scopeFilter ? ' AND scope = ?' : '';
  const ftsScopeClause = scopeFilter ? ' AND m.scope = ?' : '';
  const scopeParams = scopeFilter ? [scopeFilter] : [];
  const includeAudienceScoped = opts?.includeAudienceScoped !== false;
  // SQL-level audience filter: when includeAudienceScoped is false, exclude
  // audience-scoped rows BEFORE LIMIT so a general memory at position N+1
  // is not hidden behind N audience-scoped rows that the JS filter would
  // strip anyway. The JS filter remains as a secondary safety net.
  const audienceSqlClause = includeAudienceScoped ? '' : ' AND audience IS NULL';
  const ftsAudienceClause = includeAudienceScoped ? '' : ' AND m.audience IS NULL';
  const audienceFilter = (memory: Sage): boolean => includeAudienceScoped || !memory.audience;
  const neverInjectClause = automaticContext
    ? ` AND CASE
            WHEN json_valid(data)
            THEN COALESCE(json_extract(data, '$.contextPolicy') != 'never', 1)
            ELSE 1
          END`
    : '';
  const session = buildSessionClause(opts);
  const ftsSession = buildSessionClause(opts, 'm.');

  const trimmedQuery = query.trim();
  if (!trimmedQuery) {
    const placeholders = statusFilter.map(() => '?').join(',');
    const rows = ctx
      .stmt(
        `SELECT data FROM memories
           WHERE status IN (${placeholders})${scopeClause}${session.clause}${audienceSqlClause}${neverInjectClause}
           ORDER BY importance DESC, updated_at DESC
           LIMIT ?`,
      )
      .all(...statusFilter, ...scopeParams, ...session.params, limit) as Array<{
      data: string;
    }>;
    return sqliteRowsToMemories(rows).filter(audienceFilter);
  }

  const placeholders = statusFilter.map(() => '?').join(',');
  const searchInsideWords = (): Sage[] => {
    const inside = buildInsideWordsClause(trimmedQuery);
    const rows = withSageTextIndex(
      ctx.stmt,
      () =>
        ctx
          .stmt(
            `SELECT data FROM memories
         WHERE status IN (${placeholders})${scopeClause}${session.clause}${audienceSqlClause}${neverInjectClause}
         AND ${inside.clause}
         ORDER BY importance DESC, updated_at DESC
         LIMIT ?`,
          )
          .all(
            ...statusFilter,
            ...scopeParams,
            ...session.params,
            ...inside.params,
            limit,
          ) as Array<{ data: string }>,
    );
    return maybeRerank(query, sqliteRowsToMemories(rows).filter(audienceFilter), opts);
  };
  // Automatic recall runs on every tool call and keeps to whole words: a
  // query that finds nothing must not become a scan of the whole store.
  const mayLookInsideWords = !opts?.requireAllTerms && includeAudienceScoped;
  if (mayLookInsideWords && hasUnspacedScript(trimmedQuery)) {
    const found = searchInsideWords();
    if (found.length > 0) return found;
  }

  try {
    const terms = ftsPrefixTerms(query);
    if (terms.length === 0) throw new Error('FTS_SKIP');
    const runFts = (ftsQuery: string): Array<{ data: string }> =>
      ctx
        .stmt(
          // CROSS JOIN, not JOIN, and `memories_fts` first: the keyword pins the
          // join order so the MATCH always drives the scan and `memories` is
          // probed by rowid. A plain JOIN lets each SQLite build pick its own
          // order, and the one bundled with Bun (the runtime the project daemon
          // runs under) picks `memories` as the outer loop via idx_status and
          // re-evaluates the MATCH once per candidate row: measured 1.7-4.2s
          // versus 14ms here, on a 12.5k-memory store. Those seconds block the
          // daemon's single event loop, so every other client's request —
          // including a 12ms retrieveForPath — queues behind them until it
          // trips its 30s call timeout.
          `SELECT m.data FROM memories_fts f
             CROSS JOIN memories m ON m.rowid = f.rowid
             WHERE m.status IN (${placeholders})${ftsScopeClause}${ftsSession.clause}${ftsAudienceClause}${neverInjectClause}
             AND memories_fts MATCH ?
             ORDER BY bm25(memories_fts) ASC, m.importance DESC
             LIMIT ?`,
        )
        .all(...statusFilter, ...scopeParams, ...ftsSession.params, ftsQuery, limit) as Array<{
        data: string;
      }>;
    let rows = runFts(terms.join(' '));
    if (rows.length === 0 && terms.length > 1 && !opts?.requireAllTerms) {
      rows = runFts(terms.join(' OR '));
    }
    if (rows.length === 0 && mayLookInsideWords) return searchInsideWords();
    return maybeRerank(query, sqliteRowsToMemories(rows).filter(audienceFilter), opts);
  } catch (err) {
    // Fall back to LIKE only for FTS-unavailable errors, not for
    // corruption or SQL defects. The known FTS-unavailable patterns are:
    // - "no such table: memories_fts" (FTS5 not compiled / table missing)
    // - "no such function: bm25" (FTS5 extension missing)
    // - "FTS_SKIP" (no queryable terms — internal signal)
    const msg = err instanceof Error ? err.message : String(err);
    if (
      msg === 'FTS_SKIP' ||
      msg.includes('no such table') ||
      msg.includes('no such function') ||
      msg.includes('memories_fts')
    ) {
      // FTS5 unavailable or no terms; fall through to LIKE fallback below.
    } else {
      // Re-surface unexpected errors (corruption, SQL defects) instead
      // of silently falling back to LIKE and hiding the real problem.
      throw err;
    }
  }

  return searchInsideWords();
}

interface MaterializeSageContext {
  stmt: (sql: string) => ReturnType<DatabaseSync['prepare']>;
}

/**
 * Build the vector-only materializer for `augmentLexicalWithVectorRecall`.
 *
 * Resolves a SAGE memory by id for the vector channel's semantic-only hits —
 * the recall path the lexical (FTS/BM25) channel missed. Every visibility
 * rule of `searchSqliteSage` is mirrored exactly, so a vector-only hit can
 * never admit a memory the lexical channel would have been forbidden to
 * return:
 *  - status filter: `includeStatuses ?? ['active']`
 *  - audience: excluded when `includeAudienceScoped === false` (SQL level,
 *    same `audience IS NULL` clause)
 *  - contextPolicy `never`: excluded for automatic-context calls (same JSON
 *    clause — the lexical channel applies it, so the materializer must too)
 *  - session ownership: same `buildSessionClause`, same precedence
 *    (`includeAllSessions` wins, then `sessionId`, then unowned-only)
 *  - scope filter, when the caller pinned one
 *
 * Returns `undefined` for unknown ids, ids filtered out of visibility, and
 * corrupt rows (decode failures are swallowed like search's row decoding) —
 * the fusion treats all of these as a plain drop.
 *
 * Deliberately NOT mirrored: `searchSqliteSage`'s FTS-unavailable LIKE
 * fallback. That fallback only changes how the lexical CHANNEL dispatches
 * its text match; this materializer resolves by primary key (`id = ?`), so
 * FTS availability cannot affect it and mirroring the dispatch would be
 * meaningless. Every VISIBILITY rule above is mirrored; the recall-path
 * dispatch difference is intentional.
 *
 * Kept beside `searchSqliteSage` (same module, same clause vocabulary) so the
 * two visibility implementations cannot drift apart unnoticed.
 */
export function materializeSageByIdFactory(
  ctx: MaterializeSageContext,
  opts?: SageSearchOptions,
): (sageId: string) => Sage | undefined {
  const statusFilter = opts?.includeStatuses ?? ['active'];
  const placeholders = statusFilter.map(() => '?').join(',');
  const scopeFilter = opts?.scope;
  const scopeClause = scopeFilter ? ' AND scope = ?' : '';
  const scopeParams = scopeFilter ? [scopeFilter] : [];
  const includeAudienceScoped = opts?.includeAudienceScoped !== false;
  const audienceSqlClause = includeAudienceScoped ? '' : ' AND audience IS NULL';
  const session = buildSessionClause(opts);
  // `includeStatuses === undefined` means "automatic context" in
  // searchSqliteSage — the same call shape that excludes contextPolicy
  // 'never' rows there must exclude them here.
  const neverInjectClause =
    opts?.includeStatuses === undefined
      ? ` AND CASE
            WHEN json_valid(data)
            THEN COALESCE(json_extract(data, '$.contextPolicy') != 'never', 1)
            ELSE 1
          END`
      : '';
  const sql = `SELECT data FROM memories
         WHERE id = ? AND status IN (${placeholders})${scopeClause}${session.clause}${audienceSqlClause}${neverInjectClause}
         LIMIT 1`;
  const params = [...scopeParams, ...session.params];

  return (sageId: string): Sage | undefined => {
    const row = ctx.stmt(sql).get(sageId, ...statusFilter, ...params) as
      | { data: string }
      | undefined;
    if (!row) return undefined;
    try {
      return sqliteRowToMemory(row);
    } catch {
      // Corrupt row: same advisory contract as sqliteRowsToMemories —
      // the hit is dropped rather than crashing the fusion.
      return undefined;
    }
  };
}
