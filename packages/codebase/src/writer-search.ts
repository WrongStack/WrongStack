import { expectDefined } from '@wrongstack/core/utils';
import { type Bm25Index, tokenise } from './bm25.js';
import type { SearchResult } from './schema.js';
import {
  cosineSimilarity,
  decodeVector,
  embedText,
  reciprocalRankFusion,
} from './vector-search.js';
import { escapeLike } from './writer-helpers.js';
import {
  buildWriterSearchWhere,
  mapWriterSearchRow,
  normalizeSearchLimit,
  resolveKindFilter,
  SEARCH_CANDIDATE_SCAN_CAP,
  type WriterSearchFilter,
  type WriterSearchRow,
} from './writer-search-helpers.js';

export function searchWithStatement(
  stmtFn: (sql: string) => { all: (...args: (string | number)[]) => unknown[] },
  query: string,
  filter?: WriterSearchFilter,
  opts?: { limit?: number | undefined },
): SearchResult[] {
  const built = buildWriterSearchWhere(query, filter);
  if (built === null) return [];

  const { where, values } = built;
  const limit = normalizeSearchLimit(opts?.limit);
  const limitSql = limit !== undefined ? ' LIMIT ?' : '';
  const sql = `SELECT id, lang, kind, name, file, line, col, signature, doc_comment FROM symbols ${where}${limitSql}`;

  const binds = limit !== undefined ? [...values, limit] : values;
  const rows = stmtFn(sql).all(...(binds as (string | number)[])) as unknown as WriterSearchRow[];

  return rows.map((row) => mapWriterSearchRow(row, filter?.lspKind));
}

export function countSearchWithStatement(
  stmtFn: (sql: string) => { get: (...args: (string | number)[]) => unknown },
  query: string,
  filter?: WriterSearchFilter | undefined,
): number {
  const built = buildWriterSearchWhere(query, filter);
  if (built === null) return 0;
  const row = stmtFn(`SELECT COUNT(*) AS n FROM symbols ${built.where}`).get(
    ...(built.values as (string | number)[]),
  ) as { n?: number } | undefined;
  return Number(row?.n ?? 0);
}

export function searchRankedWithStatement(
  stmtFn: (sql: string) => {
    all: (...args: (string | number)[]) => unknown[];
    get: (...args: (string | number)[]) => unknown;
  },
  searchFn: (
    query: string,
    filter?: WriterSearchFilter,
    opts?: { limit?: number | undefined },
  ) => SearchResult[],
  ftsAvailable: boolean,
  vectorsAvailable: boolean,
  getOrBuildBm25: () => Bm25Index,
  query: string,
  filter: WriterSearchFilter | undefined,
  limit: number,
): { results: SearchResult[]; total: number } {
  const rawLimit = Number.isFinite(limit) ? Math.trunc(limit) : 20;
  const safeLimit = Math.max(1, Math.min(rawLimit, 100));
  const tokens = tokenise(query);

  if (tokens.length === 0 || !ftsAvailable) {
    return searchRankedFallbackWithStatement(
      stmtFn,
      searchFn,
      getOrBuildBm25,
      query,
      filter,
      safeLimit,
    );
  }

  // Same kind/lspKind resolution as the LIKE path (null-safe for MessagePack
  // clients that encode a missing lspKind as nil).
  const kinds = resolveKindFilter(filter);
  if (kinds === null) return { results: [], total: 0 };

  const longTokens = tokens.filter((t) => t.length >= 3);
  const shortTokens = tokens.filter((t) => t.length < 3);

  if (longTokens.length === 0) {
    return searchRankedFallbackWithStatement(
      stmtFn,
      searchFn,
      getOrBuildBm25,
      query,
      filter,
      safeLimit,
    );
  }

  const match = longTokens.map((t) => `"${t.replaceAll('"', '')}"`).join(' OR ');

  const conditions: string[] = ['symbols_fts MATCH ?'];
  const values: (string | number)[] = [match];
  for (const shortTok of shortTokens) {
    // P4: symbols.text is no longer persisted — the same coverage comes from
    // the derived columns (the old text was name + signature + doc_comment).
    const like = `%${escapeLike(shortTok)}%`;
    conditions.push(
      "(s.name LIKE ? ESCAPE '\\' OR s.signature LIKE ? ESCAPE '\\' OR s.doc_comment LIKE ? ESCAPE '\\')",
    );
    values.push(like, like, like);
  }
  if (kinds !== undefined) {
    conditions.push(`s.kind IN (${kinds.map(() => '?').join(', ')})`);
    values.push(...kinds);
  }
  if (filter?.lang) {
    conditions.push('s.lang = ?');
    values.push(filter.lang);
  }
  if (filter?.file) {
    conditions.push("replace(s.file, '\\', '/') LIKE ? ESCAPE '\\'");
    values.push(`%${escapeLike(filter.file.replace(/\\/g, '/'))}%`);
  }
  const where = conditions.join(' AND ');

  // P2.5: one statement, not two. The total rides in an uncorrelated scalar
  // subquery — SQLite evaluates it once per statement — so there is no second
  // prepared/execute round trip and the count can never disagree with the
  // fetched page. (A `COUNT(*) OVER()` window column is NOT usable here: the
  // window forces a separate evaluation pass and FTS5 auxiliary functions
  // like bm25()/snippet() are rejected there — "unable to use function bm25
  // in the requested context". The inner `s` alias shadows the outer one, so
  // the same WHERE fragment binds in both contexts.)
  // Fetch a bounded candidate pool before hybrid ranking, not just the output page.
  const candidateLimit = vectorsAvailable ? Math.min(200, safeLimit * 3) : safeLimit;
  const bm25Rows = stmtFn(
    `SELECT s.id, s.lang, s.kind, s.name, s.file, s.line, s.col, s.signature, s.doc_comment,
            -bm25(symbols_fts) AS score,
            snippet(symbols_fts, 0, '', '', '…', 12) AS snippet,
            -- Keep this uncorrelated: referencing outer columns turns it into
            -- a per-row subquery and defeats the one-count-per-statement win.
            (SELECT COUNT(*) FROM symbols_fts JOIN symbols s ON s.id = symbols_fts.rowid
              WHERE ${where}) AS total_count
     FROM symbols_fts JOIN symbols s ON s.id = symbols_fts.rowid
     WHERE ${where}
     ORDER BY
       CASE WHEN lower(s.name) = lower(?) THEN 0
            WHEN lower(s.name) LIKE lower(?) ESCAPE '\\' THEN 1
            ELSE 2 END,
       bm25(symbols_fts), lower(s.name), s.file, s.line, s.col, s.id
     LIMIT ?`,
  ).all(...values, ...values, query.trim(), `${escapeLike(query.trim())}%`, candidateLimit) as {
    id: number;
    lang: string;
    kind: string;
    name: string;
    file: string;
    line: number;
    col: number;
    signature: string;
    doc_comment: string;
    score: number;
    snippet: string;
    total_count: number;
  }[];

  if (bm25Rows.length === 0) {
    if (!vectorsAvailable) return { results: [], total: 0 };
    return searchVectorFallbackWithStatement(stmtFn, query, filter, kinds, safeLimit);
  }
  const total = Number(bm25Rows[0]?.total_count ?? 0);

  if (vectorsAvailable) {
    const queryVec = embedText(query);
    const candidateIds = bm25Rows.map((r) => r.id);
    const placeholders = candidateIds.map(() => '?').join(',');
    const vecRows = stmtFn(
      `SELECT sv.symbol_id, sv.vector FROM symbol_vectors sv WHERE sv.symbol_id IN (${placeholders})`,
    ).all(...candidateIds) as { symbol_id: number; vector: Buffer }[];

    // A corrupt vector blob (decodeVector throws on a non-multiple-of-4
    // length) used to fail the WHOLE search; it now only loses that symbol's
    // vector rank, and the row keeps its BM25 rank.
    const vecScores: Array<{ id: number; sim: number }> = [];
    for (const r of vecRows) {
      try {
        vecScores.push({
          id: r.symbol_id,
          sim: cosineSimilarity(queryVec, decodeVector(r.vector)),
        });
      } catch {
        /* skip the unreadable vector */
      }
    }
    vecScores.sort((a, b) => b.sim - a.sim);

    const bm25Rank = new Map<number, number>();
    bm25Rows.forEach((r, i) => {
      bm25Rank.set(r.id, i);
    });
    const vecRank = new Map<number, number>();
    vecScores.forEach((r, i) => {
      vecRank.set(r.id, i);
    });

    const fused = reciprocalRankFusion(bm25Rank, vecRank, 60);
    const fusedScore = new Map(fused);

    const exact = query.trim().toLowerCase();
    const sorted = bm25Rows
      .sort(
        (a, b) =>
          Number(b.name.toLowerCase() === exact) - Number(a.name.toLowerCase() === exact) ||
          (fusedScore.get(b.id) ?? 0) - (fusedScore.get(a.id) ?? 0),
      )
      .slice(0, safeLimit);

    const results = sorted.map((row) =>
      mapWriterSearchRow(row, filter?.lspKind, Math.max(0.0001, row.score), row.snippet),
    );
    // Only scan independent candidates on an underfilled page. In that case
    // all lexical IDs are known, so the union count can be deduplicated exactly.
    if (total < safeLimit && shortTokens.length === 0) {
      const extra = searchVectorFallbackWithStatement(
        stmtFn,
        query,
        filter,
        kinds,
        safeLimit - results.length,
        bm25Rank,
      );
      results.push(...extra.results);
      return { results, total: total + extra.total };
    }
    return { results, total };
  }

  return {
    results: bm25Rows.map((row) =>
      mapWriterSearchRow(row, filter?.lspKind, Math.max(0.0001, row.score), row.snippet),
    ),
    total,
  };
}

function searchVectorFallbackWithStatement(
  stmtFn: (sql: string) => {
    all: (...args: (string | number)[]) => unknown[];
  },
  query: string,
  filter: WriterSearchFilter | undefined,
  kinds: readonly string[] | undefined,
  safeLimit: number,
  lexical?: ReadonlyMap<number, number>,
): { results: SearchResult[]; total: number } {
  const queryVec = embedText(query);
  const conditions: string[] = [];
  const values: (string | number)[] = [];
  if (kinds !== undefined) {
    conditions.push(`s.kind IN (${kinds.map(() => '?').join(', ')})`);
    values.push(...kinds);
  }
  if (filter?.lang) {
    conditions.push('s.lang = ?');
    values.push(filter.lang);
  }
  if (filter?.file) {
    conditions.push("replace(s.file, '\\', '/') LIKE ? ESCAPE '\\'");
    values.push(`%${escapeLike(filter.file.replace(/\\/g, '/'))}%`);
  }
  const where = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
  const rows = stmtFn(
    `SELECT s.id, s.lang, s.kind, s.name, s.file, s.line, s.col, s.signature, s.doc_comment, sv.vector
     FROM symbol_vectors sv
     JOIN symbols s ON s.id = sv.symbol_id
     ${where}
     LIMIT ?`,
  ).all(...values, SEARCH_CANDIDATE_SCAN_CAP) as Array<WriterSearchRow & { vector: Buffer }>;

  const scored: Array<{ row: WriterSearchRow; sim: number }> = [];
  for (const row of rows) {
    try {
      if (lexical?.has(row.id)) continue;
      const sim = cosineSimilarity(queryVec, decodeVector(row.vector));
      // Require stronger similarity when lexical evidence already exists.
      if (sim >= (lexical ? 0.5 : 0.22)) {
        scored.push({ row, sim });
      }
    } catch {
      /* skip corrupt vector */
    }
  }
  if (scored.length === 0) return { results: [], total: 0 };
  scored.sort((a, b) => b.sim - a.sim);
  return {
    results: scored
      .slice(0, safeLimit)
      .map(({ row, sim }) =>
        mapWriterSearchRow(row, filter?.lspKind, sim, row.signature || row.name),
      ),
    total: scored.length,
  };
}

function searchRankedFallbackWithStatement(
  stmtFn: (sql: string) => {
    all: (...args: (string | number)[]) => unknown[];
    get: (...args: (string | number)[]) => unknown;
  },
  searchFn: (
    query: string,
    filter?: WriterSearchFilter,
    opts?: { limit?: number | undefined },
  ) => SearchResult[],
  getOrBuildBm25: () => Bm25Index,
  query: string,
  filter: WriterSearchFilter | undefined,
  limit: number,
): { results: SearchResult[]; total: number } {
  if (!query.trim()) {
    const total = countSearchWithStatement(stmtFn, query, filter);
    if (total === 0) return { results: [], total: 0 };
    return { results: searchFn(query, filter, { limit }), total };
  }

  const total = countSearchWithStatement(stmtFn, query, filter);
  if (total === 0) return { results: [], total: 0 };

  const candidates = searchFn(query, filter, {
    limit: SEARCH_CANDIDATE_SCAN_CAP,
  });
  if (candidates.length === 0) return { results: [], total: 0 };

  const candidateById = new Map(candidates.map((c) => [c.id, c]));
  const bm25 = getOrBuildBm25();
  const scored = bm25.score(query, (id) => candidateById.has(id));
  if (scored.length === 0) {
    return { results: candidates.slice(0, limit), total };
  }
  const q = query.trim().toLowerCase();
  const rank = (id: number): number => {
    const name = candidateById.get(id)?.name.toLowerCase() ?? '';
    if (name === q) return 0;
    if (name.startsWith(q)) return 1;
    return 2;
  };
  scored.sort((a, b) => {
    const rankDiff = rank(a.id) - rank(b.id);
    if (rankDiff !== 0) return rankDiff;
    const scoreDiff = b.score - a.score;
    if (scoreDiff !== 0) return scoreDiff;
    const left = expectDefined(candidateById.get(a.id));
    const right = expectDefined(candidateById.get(b.id));
    return (
      left.name.localeCompare(right.name) ||
      left.file.localeCompare(right.file) ||
      left.line - right.line ||
      left.col - right.col ||
      left.id - right.id
    );
  });
  const qTokens = tokenise(query);

  const results = scored.slice(0, limit).map(({ id, score }) => {
    const c = expectDefined(candidateById.get(id));
    return { ...c, score, snippet: bm25.extractSnippet(id, qTokens) };
  });
  return { results, total };
}
