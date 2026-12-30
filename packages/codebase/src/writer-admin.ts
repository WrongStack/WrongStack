import * as fs from 'node:fs';
import * as path from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import { buildIndexableText } from './bm25.js';
import type { FileMeta, IndexStats, SymbolKind, SymbolLang } from './schema.js';
import { SCHEMA_VERSION } from './schema.js';
import { inListChunks, padToInBucket, placeholders } from './writer-helpers.js';

const DB_FILE = 'index.db';

type Statement = ReturnType<DatabaseSync['prepare']>;
type PrepareStatement = (sql: string) => Statement;

export function getAllIndexableWithStatement(
  stmt: PrepareStatement,
): Array<{ id: number; text: string }> {
  // P4: symbols.text is no longer persisted — derive the fallback-corpus text
  // from the same fields the FTS index uses, so BM25 fallback and FTS agree.
  const rows = stmt('SELECT id, name, signature, doc_comment FROM symbols').all() as Array<{
    id: number;
    name: string;
    signature: string;
    doc_comment: string;
  }>;
  return rows.map((row) => ({
    id: row.id,
    text: buildIndexableText(row.name, row.signature, row.doc_comment),
  }));
}

export function getMaxSymbolIdWithStatement(stmt: PrepareStatement): number {
  const rows = stmt('SELECT MAX(id) AS m FROM symbols').all() as {
    m: number | null;
  }[];
  return rows[0]?.m ?? 0;
}

export function getStatsWithStatement(stmt: PrepareStatement, indexDir: string): IndexStats {
  const history = stmt(`SELECT key, value FROM metadata WHERE key IN (
    'last_indexed', 'last_full_scan', 'last_successful_full_scan', 'last_incremental_update',
    'last_full_scan_errors', 'last_full_scan_failed_files', 'last_full_scan_complete'
  )`).all();
  const values = new Map<string, number>();
  for (const { key, value } of history) {
    if (typeof key === 'string' && typeof value === 'string' && Number.isFinite(Number(value))) {
      values.set(key, Number(value));
    }
  }
  const totalRows = stmt('SELECT COUNT(*) FROM symbols').all() as { 'COUNT(*)': number }[];
  const fileRows = stmt('SELECT COUNT(*) FROM files').all() as { 'COUNT(*)': number }[];
  const langRows = stmt('SELECT lang, COUNT(*) FROM symbols GROUP BY lang').all() as Array<{
    lang: string;
    'COUNT(*)': number;
  }>;
  const kindRows = stmt('SELECT kind, COUNT(*) FROM symbols GROUP BY kind').all() as Array<{
    kind: string;
    'COUNT(*)': number;
  }>;

  const byLang = {} as Record<SymbolLang, number>;
  for (const row of langRows) byLang[row.lang as SymbolLang] = Number(row['COUNT(*)']);

  const byKind = {} as Record<SymbolKind, number>;
  for (const row of kindRows) byKind[row.kind as SymbolKind] = Number(row['COUNT(*)']);

  return {
    totalSymbols: totalRows[0] ? Number(totalRows[0]['COUNT(*)']) : 0,
    totalFiles: fileRows[0] ? Number(fileRows[0]['COUNT(*)']) : 0,
    byLang,
    byKind,
    indexPath: indexDir,
    lastIndexed: values.get('last_indexed') ?? null,
    freshness: {
      lastFullScanAt: values.get('last_full_scan') ?? null,
      lastSuccessfulFullScanAt: values.get('last_successful_full_scan') ?? null,
      lastIncrementalUpdateAt: values.get('last_incremental_update') ?? null,
      lastFullScanErrors: values.get('last_full_scan_errors') ?? null,
      lastFullScanFailedFiles: values.get('last_full_scan_failed_files') ?? null,
      lastFullScanComplete: values.has('last_full_scan_complete')
        ? values.get('last_full_scan_complete') === 1
        : null,
    },
    sizeBytes: getIndexDbSizeBytes(indexDir),
    version: SCHEMA_VERSION,
  };
}

export function getMetadataWithStatement(stmt: PrepareStatement, key: string): string | undefined {
  const rows = stmt('SELECT value FROM metadata WHERE key = ?').all(key) as {
    value: string;
  }[];
  return rows[0]?.value;
}

/**
 * P2.5: minimal index summary for search responses. Carries exactly the two
 * fields the search tool's zero-hit heuristic consumes (`totalFiles`,
 * `lastIndexed`) — NOT the full IndexStats — so a zero-hit query answers
 * "is there a persisted index at all?" without a second stats IPC round trip.
 */
export interface IndexSummary {
  totalFiles: number;
  lastIndexed: number | null;
}

export function getIndexSummaryWithStatement(stmt: PrepareStatement): IndexSummary {
  const fileRows = stmt('SELECT COUNT(*) AS n FROM files').all() as { n: number }[];
  const lastRows = stmt("SELECT value FROM metadata WHERE key = 'last_indexed'").all() as {
    value: string;
  }[];
  return {
    totalFiles: fileRows[0] ? Number(fileRows[0].n) : 0,
    lastIndexed: lastRows.length ? Number(lastRows[0]?.value) : null,
  };
}

export function getFileMetaWithStatement(stmt: PrepareStatement, file: string): FileMeta | null {
  const rows = stmt(
    'SELECT file, lang, mtime_ms, symbol_count, last_indexed, content_hash, git_blob FROM files WHERE file = ?',
  ).all(file) as Array<{
    file: string;
    lang: string;
    mtime_ms: number;
    symbol_count: number;
    last_indexed: number;
    content_hash: string;
    git_blob?: string;
  }>;
  const r = rows[0];
  if (!r) return null;
  return {
    file: r.file,
    lang: r.lang as SymbolLang,
    mtimeMs: r.mtime_ms,
    symbolCount: r.symbol_count,
    lastIndexed: r.last_indexed,
    contentHash: r.content_hash,
    gitBlob: r.git_blob ?? '',
  };
}

export function getAllFileMetasWithStatement(stmt: PrepareStatement): FileMeta[] {
  return (
    stmt(
      'SELECT file, lang, mtime_ms, symbol_count, last_indexed, content_hash, git_blob FROM files',
    ).all() as Array<{
      file: string;
      lang: string;
      mtime_ms: number;
      symbol_count: number;
      last_indexed: number;
      content_hash: string;
      git_blob?: string;
    }>
  ).map((r) => ({
    file: r.file,
    lang: r.lang as SymbolLang,
    mtimeMs: r.mtime_ms,
    symbolCount: r.symbol_count,
    lastIndexed: r.last_indexed,
    contentHash: r.content_hash,
    gitBlob: r.git_blob ?? '',
  }));
}

/**
 * Metadata for just `files`, in no particular order; absent files are simply
 * missing from the result. A targeted (watcher/edit) run needs only its own
 * files' previous state, and loading the whole table for a one-file edit was
 * a fixed ~30 ms on a 10k-file index.
 */
export function getFileMetasWithStatement(
  stmt: PrepareStatement,
  maxSqlVars: number,
  files: readonly string[],
): FileMeta[] {
  const out: FileMeta[] = [];
  let cursor = 0;
  for (const take of inListChunks(files.length, maxSqlVars)) {
    const bucket = padToInBucket(files.slice(cursor, cursor + take));
    cursor += take;
    const rows = stmt(
      `SELECT file, lang, mtime_ms, symbol_count, last_indexed, content_hash, git_blob
         FROM files WHERE file IN (${placeholders(bucket.length)})`,
    ).all(...bucket) as Array<{
      file: string;
      lang: string;
      mtime_ms: number;
      symbol_count: number;
      last_indexed: number;
      content_hash: string;
      git_blob?: string;
    }>;
    for (const r of rows) {
      out.push({
        file: r.file,
        lang: r.lang as SymbolLang,
        mtimeMs: r.mtime_ms,
        symbolCount: r.symbol_count,
        lastIndexed: r.last_indexed,
        contentHash: r.content_hash,
        gitBlob: r.git_blob ?? '',
      });
    }
  }
  return out;
}

function getIndexDbSizeBytes(indexDir: string): number {
  try {
    return fs.statSync(path.join(indexDir, DB_FILE)).size;
  } catch {
    return 0;
  }
}
