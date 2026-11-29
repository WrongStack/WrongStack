import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { afterEach, describe, expect, it } from 'vitest';
import { DefaultSecretScrubber } from '../../src/security/secret-scrubber.js';
import { executeUpsertSummary } from '../../src/session-catalog/store-summary.js';

const ID = 'sess_cold_metadata';
const ARCHIVED_AT = '2026-01-01T00:00:00.000Z';
const SHA = 'a'.repeat(64);

const dirs: string[] = [];
const dbs: DatabaseSync[] = [];

afterEach(() => {
  for (const db of dbs.splice(0)) db.close();
  for (const dir of dirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

function freshStore(): { db: DatabaseSync; sessionsDir: string } {
  const sessionsDir = fs.mkdtempSync(path.join(os.tmpdir(), 'catalog-cold-metadata-'));
  dirs.push(sessionsDir);
  fs.writeFileSync(path.join(sessionsDir, `${ID}.jsonl.gz`), Buffer.from('compressed'));
  fs.writeFileSync(path.join(sessionsDir, `${ID}.jsonl`), '{"type":"session_start"}\n');
  const db = new DatabaseSync(':memory:');
  dbs.push(db);
  db.exec(`
    CREATE TABLE sessions (
      session_id TEXT PRIMARY KEY,
      transcript_relative_path TEXT NOT NULL,
      summary_relative_path TEXT NOT NULL,
      summary_json TEXT NOT NULL,
      transcript_size INTEGER NOT NULL DEFAULT 0,
      transcript_mtime_ms REAL NOT NULL DEFAULT 0,
      summary_revision INTEGER NOT NULL DEFAULT 0,
      indexed_at TEXT NOT NULL,
      damaged INTEGER NOT NULL DEFAULT 0,
      storage_state TEXT,
      codec TEXT,
      uncompressed_size INTEGER,
      compressed_size INTEGER,
      content_sha256 TEXT,
      archived_at TEXT
    );
  `);
  return { db, sessionsDir };
}

const summary = {
  id: ID,
  title: 'Archived session',
  startedAt: '2025-12-31T00:00:00.000Z',
  model: 'm',
  provider: 'p',
  tokenTotal: 10,
};

function row(db: DatabaseSync): {
  content_sha256: string | null;
  archived_at: string | null;
  uncompressed_size: number | null;
  storage_state: string;
} {
  return db
    .prepare(
      'SELECT content_sha256, archived_at, uncompressed_size, storage_state FROM sessions WHERE session_id=?',
    )
    .get(ID) as {
    content_sha256: string | null;
    archived_at: string | null;
    uncompressed_size: number | null;
    storage_state: string;
  };
}

describe('executeUpsertSummary cold-record metadata', () => {
  it('preserves the integrity hash, archive date and sizes when an update omits the block', () => {
    const { db, sessionsDir } = freshStore();
    const scrubber = new DefaultSecretScrubber();
    const summaryRel = `${ID}.summary.json`;
    const coldRel = `${ID}.jsonl.gz`;

    executeUpsertSummary(db, sessionsDir, scrubber, summary, coldRel, summaryRel, {
      storageState: 'cold',
      codec: 'gzip',
      uncompressedSize: 40_000,
      compressedSize: 1_000,
      contentSha256: SHA,
      archivedAt: ARCHIVED_AT,
    });
    // The shape the catalog wire accepts: every storage field optional.
    executeUpsertSummary(db, sessionsDir, scrubber, summary, coldRel, summaryRel);

    expect(row(db)).toMatchObject({
      content_sha256: SHA,
      archived_at: ARCHIVED_AT,
      uncompressed_size: 40_000,
      storage_state: 'cold',
    });
  });

  it('still clears the archive fields explicitly and never lends them to a hot record', () => {
    const { db, sessionsDir } = freshStore();
    const scrubber = new DefaultSecretScrubber();
    const summaryRel = `${ID}.summary.json`;

    executeUpsertSummary(db, sessionsDir, scrubber, summary, `${ID}.jsonl.gz`, summaryRel, {
      storageState: 'cold',
      contentSha256: SHA,
      archivedAt: ARCHIVED_AT,
    });
    // Decompressed back to hot: the hash and archive date belong to the cold artifact.
    executeUpsertSummary(db, sessionsDir, scrubber, summary, `${ID}.jsonl`, summaryRel);
    expect(row(db)).toMatchObject({
      content_sha256: null,
      archived_at: null,
      storage_state: 'hot',
    });

    // An explicit null archive date still clears it on a cold record.
    executeUpsertSummary(db, sessionsDir, scrubber, summary, `${ID}.jsonl.gz`, summaryRel, {
      storageState: 'cold',
      archivedAt: null,
    });
    expect(row(db).archived_at).toBeNull();
  });
});
