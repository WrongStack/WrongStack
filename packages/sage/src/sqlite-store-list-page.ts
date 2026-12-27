import type { DatabaseSync } from 'node:sqlite';

import { clampPageLimit, normalizeListStatuses } from './shared/pagination.js';
import { decodePageCursor, escapeLikePattern } from './sqlite-store-pagination.js';
import {
  buildSessionClause,
  countRowsByField,
  finalizeListSagePage,
  type SqliteCountRow,
  type SqlitePageRow,
} from './sqlite-store-search-helpers.js';
import { withSageTextIndex } from './sqlite-store-text-index.js';
import type { ListSagePageOptions, ListSagePageResult } from './types.js';

interface SqliteListSagePageContext {
  stmt: (sql: string) => ReturnType<DatabaseSync['prepare']>;
}

export function listSqliteSagePage(
  ctx: SqliteListSagePageContext,
  options: ListSagePageOptions = {},
): ListSagePageResult {
  return options.query?.trim()
    ? withSageTextIndex(ctx.stmt, () => readSqliteSagePage(ctx, options))
    : readSqliteSagePage(ctx, options);
}

function readSqliteSagePage(
  ctx: SqliteListSagePageContext,
  options: ListSagePageOptions,
): ListSagePageResult {
  const session = buildSessionClause(options);
  const sessionPredicate = session.clause.replace(/^\s*AND\s+/i, '');
  const statusVisibility = sessionPredicate ? ` WHERE ${sessionPredicate}` : '';
  const statusRows = ctx
    .stmt(`SELECT status, COUNT(*) AS n FROM memories${statusVisibility} GROUP BY status`)
    .all(...session.params) as SqliteCountRow[];
  const statusCounts = countRowsByField(statusRows, 'status');

  // An explicitly-provided `statuses` array IS the contract: unknown names
  // must yield an empty page ("return empty so the caller notices the
  // mismatch" — normalizeListStatuses), never a silent default view. Only an
  // ABSENT array takes the default (everything except `deleted`). The WS
  // surface forwards arbitrary client strings, so this is a trust boundary.
  const statuses = [...normalizeListStatuses(options.statuses)];
  if (statuses.length === 0) {
    return { memories: [], nextCursor: null, total: 0, statusCounts };
  }
  const kind = options.kind && options.kind !== 'all' ? options.kind : undefined;
  const query = options.query?.trim().normalize('NFKC').toLowerCase();
  const limit = clampPageLimit(options.limit);

  const where: string[] = [];
  const params: string[] = [];

  where.push(`status IN (${statuses.map(() => '?').join(',')})`);
  params.push(...statuses);
  if (kind) {
    where.push('kind = ?');
    params.push(kind);
  }
  if (query) {
    // Reject impossible metadata matches before walking JSON. Escapes can hide
    // a literal substring, so always decode those rows. The raw document is
    // only a prefilter: evidence and audit fields must never qualify a record.
    const pattern = `%${escapeLikePattern(query)}%`;
    where.push(`(unicode_text LIKE ? ESCAPE '\\' OR id LIKE ? ESCAPE '\\'
      OR CASE WHEN (data LIKE ? ESCAPE '\\' OR instr(data, '\\')) AND json_valid(data) THEN (
        json_extract(data, '$.summary') LIKE ? ESCAPE '\\'
        OR EXISTS (SELECT 1 FROM json_each(data, '$.tags') WHERE value LIKE ? ESCAPE '\\')
        OR EXISTS (SELECT 1 FROM json_each(data, '$.anchors') AS anchor
          WHERE CASE WHEN anchor.type = 'object' THEN
            json_extract(anchor.value, '$.path') LIKE ? ESCAPE '\\'
            OR json_extract(anchor.value, '$.symbol') LIKE ? ESCAPE '\\'
            OR json_extract(anchor.value, '$.command') LIKE ? ESCAPE '\\'
            OR json_extract(anchor.value, '$.role') LIKE ? ESCAPE '\\'
          END)
      ) END)`);
    params.push(...Array(9).fill(pattern));
  }
  // Session isolation, the same rule every other retrieval surface applies.
  // This is the bulk enumerator — up to 500 rows a page, cursor-paged across
  // the whole corpus — so without it one session can page through every other
  // session's private memories.
  if (sessionPredicate) {
    where.push(sessionPredicate);
    params.push(...session.params);
  }

  const whereClause = `WHERE ${where.join(' AND ')}`;
  const cursor = decodePageCursor(options.cursor);
  const cursorClause = cursor ? ' AND (updated_at, id) < (?, ?)' : '';
  const pageParams = cursor ? [...params, cursor.updatedAt, cursor.id] : params;
  if (query) {
    // Evaluate the expensive filter once. Keep only keys until the page is
    // bounded; the left join preserves the total even past the final cursor.
    const page = ctx
      .stmt(`WITH hits AS MATERIALIZED (
        SELECT rowid AS rid, updated_at, id FROM memories ${whereClause}
      ), page AS (
        SELECT rid FROM hits WHERE 1${cursorClause} ORDER BY updated_at DESC, id DESC LIMIT ?
      )
      SELECT m.data, m.updated_at, m.id, counts.total
      FROM (SELECT count(*) AS total FROM hits) counts
      LEFT JOIN page ON true LEFT JOIN memories m ON m.rowid = page.rid
      ORDER BY m.updated_at DESC, m.id DESC`)
      .all(...pageParams, limit + 1) as Array<
      (SqlitePageRow | { data: null; updated_at: null; id: null }) & { total: number }
    >;
    const rows = page.filter((row) => row.id !== null);
    return finalizeListSagePage(rows, limit, page[0]?.total ?? 0, statusCounts);
  }

  const totalRow = ctx.stmt(`SELECT COUNT(*) AS n FROM memories ${whereClause}`).get(...params) as {
    n: number;
  };
  const rows = ctx
    .stmt(`SELECT data, updated_at, id FROM memories ${whereClause}${cursorClause}
    ORDER BY updated_at DESC, id DESC LIMIT ?`)
    .all(...pageParams, limit + 1) as SqlitePageRow[];
  return finalizeListSagePage(rows, limit, totalRow.n, statusCounts);
}
