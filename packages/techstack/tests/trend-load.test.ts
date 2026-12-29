import { afterEach, beforeEach, expect, it } from 'vitest';
import { TechStackStore } from '../src/store/sqlite.js';
import { loadTrend, TrendStore } from '../src/trend.js';
import type { Snapshot } from '../src/types.js';

let store: TechStackStore;
beforeEach(() => {
  store = new TechStackStore({ projectSlug: 'p', dbPath: ':memory:' });
});
afterEach(() => store.close());

const snapshot = (day: number, rows: number): Snapshot => ({
  id: `s${day}`,
  projectId: 'p',
  targetRoot: '/r',
  fingerprint: 'f',
  createdAt: `2026-01-0${day}T00:00:00.000Z`,
  workspaces: [],
  dependencies: Array.from({ length: rows }, (_, i) => ({
    id: `d${i}`,
    workspaceId: 'w',
    ecosystem: 'npm' as const,
    name: `paket-ş-${i}`,
    sourceType: 'registry' as const,
    direct: i === 0,
    scope: 'runtime' as const,
    locked: `1.${day}.0`,
    status: 'current' as const,
    advisory: i === 0 && day === 1 ? ('affected' as const) : ('clear' as const),
    evidence: [{ kind: 'lockfile' as const, source: 'bun.lock', retrievedAt: 'x'.repeat(40) }],
  })),
  findings: [],
  coverage: 'full',
  adapterVersion: '1',
});

it('gives back a large snapshot unchanged, stored in a fraction of its size', () => {
  const large = snapshot(1, 2000);
  store.saveSnapshot(large);
  store.saveSnapshot({ ...snapshot(2, 1), id: 'small' });
  expect(store.getSnapshotById('s1')).toEqual(large);
  expect(store.listSnapshots('p').map((row) => row.id)).toEqual(['small', 's1']);
  const db = (store as unknown as { db: { prepare(sql: string): { all(): unknown[] } } }).db;
  const sizes = db.prepare('SELECT length(raw_json) AS n, typeof(raw_json) AS t FROM snapshots');
  const [first, second] = sizes.all() as Array<{ n: number; t: string }>;
  expect(first!.n).toBeLessThan(JSON.stringify(large).length / 5);
  expect(first!.t).toBe('blob');
  expect(second!.t).toBe('text');
});

it('reports the same trend as reading every snapshot at once, without blocking the host', async () => {
  for (const day of [1, 2, 3]) store.saveSnapshot(snapshot(day, 500));
  let turns = 0;
  const count = () => {
    turns++;
    if (turns < 1000) setImmediate(count);
  };
  setImmediate(count);
  const report = await loadTrend(store, 'p');
  expect(turns).toBeGreaterThanOrEqual(2);
  turns = 1000;
  expect(report).toEqual(new TrendStore(store).analyze('p'));
  expect(report.points).toHaveLength(3);
});
