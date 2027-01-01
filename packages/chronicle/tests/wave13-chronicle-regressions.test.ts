import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { describe, expect, it } from 'vitest';
import { wireDomainEventsToChronicle } from '../src/domain-adapter.js';
import { ensureMetricsSchema, pruneMetricsRowDetail, readPath } from '../src/metrics-schema.js';
import { ChroniclePartitionRangeCache } from '../src/partition-range-cache.js';
import { ChronicleRemoteJournal } from '../src/project-server-client.js';
import { hashQuery } from '../src/query-matching.js';
import type { ChronicleQuery } from '../src/query-types.js';
import { wireReviewFindingsToChronicle } from '../src/review-adapter.js';
import { ChronicleSqliteQueryEngine } from '../src/sqlite-query.js';

describe('Wave 13B chronicle regressions (F1209-F1216)', () => {
  it('F1209: wireReviewFindingsToChronicle does not pollute severityCounts on prototype keys', () => {
    let reviewHandler: ((ev: string, p: unknown) => void) | undefined;
    const appended: Array<{ eventType: string; attributes?: Record<string, unknown> }> = [];
    wireReviewFindingsToChronicle({
      events: {
        onPattern: (_p: string, fn: (ev: string, p: unknown) => void) => {
          reviewHandler = fn;
          return () => {};
        },
      } as never,
      journal: {
        append: (ev: { eventType: string; attributes?: Record<string, unknown> }) => {
          appended.push(ev);
          return Promise.resolve(ev);
        },
      } as never,
      context: { scope: { projectRoot: '/repo', sessionId: 's1' }, correlation: {} } as never,
    });
    reviewHandler!('chimera.review_complete', {
      status: 'success',
      reviewText: 'ok',
      parsedReport: { findings: [{ fingerprint: 'fp1', severity: 'constructor', title: 't' }] },
    });
    const completed = appended.find((e) => e.eventType === 'review.completed');
    const counts = completed?.attributes?.['severityCounts'] as Record<string, unknown>;
    expect(Object.hasOwn(counts, 'constructor')).toBe(false);
  });

  it('F1210: wireDomainEventsToChronicle does not throw RangeError on out-of-range numeric timestamp', () => {
    let onAnyHandler: ((name: string, payload: unknown) => void) | undefined;
    wireDomainEventsToChronicle({
      events: {
        onAny: (fn: (name: string, payload: unknown) => void) => {
          onAnyHandler = fn;
          return () => {};
        },
      } as never,
      journal: { append: async (ev: unknown) => ev } as never,
      context: { projectRoot: '/repo', sessionId: 's1' } as never,
    });
    expect(() => onAnyHandler!('agent.started', { ts: 1e16 })).not.toThrow();
  });

  it('F1211: ChroniclePartitionRangeCache.prune()+flush() persists prune even on cold cache', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'ws-f1211-test-'));
    try {
      const cachePath = join(dir, 'range-cache.json');
      writeFileSync(
        cachePath,
        JSON.stringify({ version: 1, entries: { '2026-01-01.events.jsonl': { size: 100 } } }),
      );
      const cache = new ChroniclePartitionRangeCache(dir);
      cache.prune([]);
      await cache.flush();
      const onDisk = JSON.parse(readFileSync(cachePath, 'utf8')) as {
        entries: Record<string, unknown>;
      };
      expect(Object.keys(onDisk.entries)).toEqual([]);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('F1212: ChronicleSqliteQueryEngine.defaultViewPage falls back cleanly on NaN limit', () => {
    const db = new DatabaseSync(':memory:');
    db.exec(`
      CREATE TABLE events (
        id TEXT PRIMARY KEY,
        occurred_at TEXT NOT NULL,
        type TEXT NOT NULL,
        category TEXT NOT NULL,
        outcome TEXT NOT NULL,
        session_id TEXT,
        agent_id TEXT,
        task_id TEXT,
        payload BLOB NOT NULL
      );
    `);
    try {
      const engine = new ChronicleSqliteQueryEngine(db);
      expect(engine.defaultViewPage({ limit: Number.NaN }).events).toEqual([]);
    } finally {
      db.close();
    }
  });

  it('F1213: ChronicleRemoteJournal sanitizes NaN maxPending to finite default', async () => {
    const j = new ChronicleRemoteJournal(
      {
        projectRoot: '/tmp/ws',
        globalRoot: '/tmp/ws-global',
        projectId: 'p1',
        projectDir: '/tmp/ws-global/projects/p1',
        workspaceId: 'w1',
        maxPending: Number.NaN,
        batchWindowMs: 60_000,
      },
      { call: async () => ({}), close: async () => {} } as never,
    );
    expect(Number.isFinite((j as unknown as { maxPending: number }).maxPending)).toBe(true);
    await j.dispose().catch(() => {});
  });

  it('F1214 & F1215: pruneMetricsRowDetail handles huge retentionDays and readPath ignores prototype keys', () => {
    const db = new DatabaseSync(':memory:');
    ensureMetricsSchema(db);
    db.prepare(
      `INSERT INTO file_lineage (event_id, path, path_key, operation, occurred_at)
       VALUES ('e1', 'a.ts', 'a.ts', 'edit', '2026-01-15T00:00:00.000Z')`,
    ).run();
    try {
      expect(pruneMetricsRowDetail(db, 1e10)).toBe(0);
    } finally {
      db.close();
    }
    expect(readPath({}, 'toString')).toBeUndefined();
    expect(readPath({}, 'constructor.name')).toBeUndefined();
  });

  it('F1216: hashQuery treats explicit undefined keys identically to omitted keys', () => {
    const explicit = { sessionId: 's1', agentId: undefined } as unknown as ChronicleQuery;
    expect(hashQuery(explicit)).toBe(hashQuery({ sessionId: 's1' }));
  });
});
