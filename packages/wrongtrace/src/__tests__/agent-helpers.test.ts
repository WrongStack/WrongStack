import { describe, expect, it } from 'vitest';

import {
  digestAtlas,
  getCrossAgentRisk,
  getRecentActivity,
  summarizeFriction,
} from '../agent-helpers.js';
import type { WrongTraceClient } from '../types.js';

function offlineStub(): WrongTraceClient {
  return {
    isAvailable: false,
    async getHealth() {
      return null;
    },
    async getFileHealth() {
      return null;
    },
    async getSymbolLineage() {
      return [];
    },
    async getFrictionMatrix() {
      return [];
    },
    async getAtlas() {
      return null;
    },
    async lockFile() {
      return null;
    },
    async unlockFile() {
      return null;
    },
    async reportTelemetry() {
      return null;
    },
    async getRecentEvents() {
      return [];
    },
    async listLocks() {
      return [];
    },
  };
}

function stubWith(opts: {
  fileHealth?: {
    health_score: number;
    is_fragile: boolean;
    recent_thrashing_count: number;
    is_locked: boolean;
    lock_owner?: string;
    lock_reason?: string;
    lock_expires_at?: string;
  } | null;
  friction?: unknown[] | unknown;
}): WrongTraceClient {
  const friction = opts.friction === undefined ? [] : opts.friction;
  return {
    isAvailable: true,
    async getHealth() {
      return null;
    },
    async getFileHealth() {
      return Promise.resolve(opts.fileHealth as never);
    },
    async getSymbolLineage() {
      return [];
    },
    async getFrictionMatrix() {
      return Promise.resolve(friction as never);
    },
    async getAtlas() {
      return null;
    },
    async lockFile() {
      return null;
    },
    async unlockFile() {
      return null;
    },
    async reportTelemetry() {
      return null;
    },
    async getRecentEvents() {
      return [];
    },
    async listLocks() {
      return [];
    },
  };
}

describe('getCrossAgentRisk', () => {
  it('returns band:unknown when daemon is offline', async () => {
    const r = await getCrossAgentRisk(offlineStub(), 'src/foo.ts');
    expect(r.band).toBe('unknown');
    expect(r.risk).toBe(0);
    expect(r.reasons[0]).toMatch(/offline/i);
  });

  it('flags locked files with risk 100', async () => {
    const wt = stubWith({
      fileHealth: {
        health_score: 100,
        is_fragile: false,
        recent_thrashing_count: 0,
        is_locked: true,
        lock_owner: 'agent-x',
        lock_reason: 'active refactor',
      },
    });
    const r = await getCrossAgentRisk(wt, 'src/foo.ts');
    expect(r.band).toBe('locked');
    expect(r.risk).toBe(100);
    expect(r.reasons.join(' ')).toMatch(/locked by agent-x/);
  });

  it('keeps a lock held when lock_expires_at is in the future, surfacing the expiry', async () => {
    const future = new Date(Date.now() + 10 * 60_000).toISOString();
    const wt = stubWith({
      fileHealth: {
        health_score: 100,
        is_fragile: false,
        recent_thrashing_count: 0,
        is_locked: true,
        lock_owner: 'agent-x',
        lock_expires_at: future,
      },
    });
    const r = await getCrossAgentRisk(wt, 'src/foo.ts');
    expect(r.band).toBe('locked');
    expect(r.risk).toBe(100);
    expect(r.reasons[0]).toMatch(/expires/);
    expect(r.reasons[0]).toContain(future);
  });

  it('treats an expired lock as stale — falls through to health scoring instead of blocking forever', async () => {
    const past = new Date(Date.now() - 60_000).toISOString();
    const wt = stubWith({
      fileHealth: {
        health_score: 90,
        is_fragile: false,
        recent_thrashing_count: 0,
        is_locked: true,
        lock_owner: 'crashed-agent',
        lock_expires_at: past,
      },
      friction: [],
    });
    const r = await getCrossAgentRisk(wt, 'src/foo.ts');
    expect(r.band).not.toBe('locked');
    expect(r.risk).toBeLessThan(100);
    expect(r.reasons[0]).toMatch(/stale lock ignored/);
    expect(r.reasons.join(' ')).toMatch(/expired/);
  });

  it('treats a lock with no expiry as held (daemon TTL missing)', async () => {
    const wt = stubWith({
      fileHealth: {
        health_score: 100,
        is_fragile: false,
        recent_thrashing_count: 0,
        is_locked: true,
        lock_owner: 'agent-x',
      },
    });
    const r = await getCrossAgentRisk(wt, 'src/foo.ts');
    expect(r.band).toBe('locked');
    expect(r.reasons[0]).toMatch(/no expiry/);
  });

  it('reports a live foreign lock without waiting on friction', async () => {
    const base = stubWith({
      fileHealth: {
        health_score: 100,
        is_fragile: false,
        recent_thrashing_count: 0,
        is_locked: true,
        lock_owner: 'agent-x',
        lock_reason: 'active refactor',
      },
    });
    const wt: WrongTraceClient = {
      ...base,
      getFrictionMatrix: () => new Promise<never>(() => undefined),
    };
    let settled: Awaited<ReturnType<typeof getCrossAgentRisk>> | undefined;
    void getCrossAgentRisk(wt, 'src/foo.ts', 50, 'this-session').then((value) => {
      settled = value;
    });
    for (let tick = 0; tick < 10; tick++) await Promise.resolve();
    expect(settled, 'live lock verdict must not await the friction matrix').toBeDefined();
    expect(settled?.band).toBe('locked');
    expect(settled?.risk).toBe(100);
    expect(settled?.reasons.join(' ')).toContain('locked by agent-x');
  });

  it('exempts a live lock owned by the caller and still scores it', async () => {
    const wt = stubWith({
      fileHealth: {
        health_score: 100,
        is_fragile: false,
        recent_thrashing_count: 0,
        is_locked: true,
        lock_owner: 'this-session',
      },
    });
    const r = await getCrossAgentRisk(wt, 'src/foo.ts', 50, 'this-session');
    expect(r.band).not.toBe('locked');
    expect(r.reasons.join(' ')).toMatch(/own lock held.*exempted/);
  });

  it('escalates fragile files to band:fragile', async () => {
    const wt = stubWith({
      fileHealth: {
        health_score: 25,
        is_fragile: true,
        recent_thrashing_count: 1,
        is_locked: false,
      },
    });
    const r = await getCrossAgentRisk(wt, 'src/foo.ts');
    expect(r.risk).toBeGreaterThanOrEqual(80);
    expect(r.band).toBe('fragile');
  });

  it('penalizes thrashing above 3 cycles', async () => {
    const wt = stubWith({
      fileHealth: {
        health_score: 90,
        is_fragile: false,
        recent_thrashing_count: 8,
        is_locked: false,
      },
    });
    const r = await getCrossAgentRisk(wt, 'src/foo.ts');
    expect(r.risk).toBeGreaterThanOrEqual(25);
    expect(r.reasons.join(' ')).toMatch(/write\/delete cycles/);
  });
});

describe('summarizeFriction', () => {
  it('returns empty prose when there is no signal', () => {
    const s = summarizeFriction(null);
    expect(s.totalCollisions).toBe(0);
    expect(s.prose).toBe('');
  });

  it('produces a top-pair line for live data shape', () => {
    const liveShape = {
      edges: [
        {
          author_model: 'MiniMax-M3',
          overwriter_model: 'gemini-3.7-flash',
          conflict_count: 3,
          is_self_thrash: false,
        },
        {
          author_model: 'glm-5.3',
          overwriter_model: 'glm-5.3',
          conflict_count: 5,
          is_self_thrash: true,
        },
      ],
      total_collisions: 8,
    };
    const s = summarizeFriction(liveShape);
    expect(s.totalCollisions).toBe(8);
    // Ratios are collision-weighted: 3 cross + 5 self of 8 collisions.
    expect(s.crossAgentRatioPct).toBe(38);
    expect(s.selfThrashRatioPct).toBe(63);
    // Top pair is whichever direction has the highest count — both are valid
    // candidates depending on whether self-thrash is filtered. We assert the
    // pair is one of the two inputs, not specifically which one wins.
    expect([
      'MiniMax-M3 ↔ gemini-3.7-flash (3 conflicts)',
      'glm-5.3 ↔ glm-5.3 (5 conflicts)',
    ]).toContain(s.topPair);
    expect(s.prose).toMatch(/Top friction pair/);
    expect(s.prose).toMatch(/Self-thrash/);
  });

  it('clamps ratios to [0,100] when self-thrash conflicts exceed a windowed total', () => {
    // Daemon windowed total (3) is smaller than the self-thrash edge's
    // cumulative conflict_count (43) — ratios must clamp, never go negative
    // or above 100.
    const s = summarizeFriction({
      total_collisions: 3,
      edges: [
        { author_model: 'X', overwriter_model: 'Y', is_self_thrash: true, conflict_count: 43 },
      ],
    });
    expect(s.crossAgentRatioPct).toBe(0);
    expect(s.selfThrashRatioPct).toBe(100);
  });

  it('keeps per-edge counting when the report has no total_collisions', () => {
    // Without total_collisions, total falls back to edges.length, so
    // self-thrash is counted per edge (1 of 2) — units stay consistent.
    const s = summarizeFriction({
      edges: [
        { author_model: 'A', overwriter_model: 'A', is_self_thrash: true },
        { author_model: 'B', overwriter_model: 'C', is_self_thrash: false },
      ],
    });
    expect(s.totalCollisions).toBe(2);
    expect(s.crossAgentRatioPct).toBe(50);
    expect(s.selfThrashRatioPct).toBe(50);
  });

  it('tolerates schema drift (missing fields)', () => {
    const s = summarizeFriction({ edges: [{ author_model: 'a', overwriter_model: 'b' }] });
    expect(s.totalCollisions).toBe(1);
    expect(s.prose).toMatch(/Top friction pair: a ↔ b/);
  });

  it('accepts direct WrongTraceFrictionRow[] arrays from client.getFrictionMatrix()', () => {
    const rows = [
      {
        author_model: 'MiniMax-M3',
        overwriter_model: 'gemini-3.7-flash',
        file_count: 2,
        deleted_lines: 40,
        conflict_count: 3,
        is_self_thrash: false,
      },
      {
        author_model: 'glm-5.3',
        overwriter_model: 'glm-5.3',
        file_count: 1,
        deleted_lines: 15,
        conflict_count: 5,
        is_self_thrash: true,
      },
    ];
    const s = summarizeFriction(rows);
    expect(s.totalCollisions).toBe(2);
    expect(s.crossAgentRatioPct).toBe(50);
    expect(s.selfThrashRatioPct).toBe(50);
    expect(s.prose).toMatch(/Top friction pair/);
  });

  it('defaults missing conflict_count on edges to 1 conflict unit', () => {
    const s = summarizeFriction({
      edges: [{ author_model: 'model-a', overwriter_model: 'model-b' }],
    });
    expect(s.topPair).toBe('model-a ↔ model-b (1 conflicts)');
  });
});

describe('getRecentActivity', () => {
  it('returns [] when daemon is offline', async () => {
    expect(await getRecentActivity(offlineStub(), 'src/foo.ts')).toEqual([]);
  });

  it('filters events by file path and sorts newest-first', async () => {
    const matrix: unknown = {
      recent_collisions: [
        {
          file_path: 'src/foo.ts',
          overwriter_model: 'x',
          overwriter_time: '2026-08-24T10:00:00Z',
          action: 'MODIFIED',
        },
        {
          file_path: 'src/other.ts',
          overwriter_model: 'y',
          overwriter_time: '2026-08-24T11:00:00Z',
          action: 'MODIFIED',
        },
        {
          file_path: 'src/foo.ts',
          overwriter_model: 'z',
          overwriter_time: '2026-08-24T12:00:00Z',
          action: 'DELETED',
        },
      ],
    };
    const wt = stubWith({ friction: matrix as never });
    const out = await getRecentActivity(wt, 'src/foo.ts', 10);
    expect(out).toHaveLength(2);
    expect(out[0]?.actor).toBe('z'); // newest first
    expect(out[0]?.action).toBe('DELETED');
    expect(out[1]?.actor).toBe('x');
  });

  it('returns no history for zero or negative limits', async () => {
    const matrix: unknown = {
      events: [
        { file_path: 'src/foo.ts', author_model: 'x', author_time: '2026-08-24T10:00:00Z' },
        { file_path: 'src/foo.ts', author_model: 'y', author_time: '2026-08-24T11:00:00Z' },
      ],
    };
    const wt = stubWith({ friction: matrix as never });
    await expect(getRecentActivity(wt, 'src/foo.ts', 0)).resolves.toEqual([]);
    await expect(getRecentActivity(wt, 'src/foo.ts', -1)).resolves.toEqual([]);
  });

  it('does not poison seenIds on timestamp-less feed events or deduplicate empty event_id (F837)', async () => {
    const wt = {
      ...offlineStub(),
      isAvailable: true,
      async getRecentEvents() {
        return [{ event_id: 'evt-1', file_path: 'src/foo.ts' }];
      },
      async getFrictionMatrix() {
        return {
          recent_collisions: [
            {
              event_id: 'evt-1',
              file_path: 'src/foo.ts',
              overwriter_time: '2026-08-24T10:00:00Z',
              overwriter_model: 'agent-a',
            },
            {
              event_id: '',
              file_path: 'src/foo.ts',
              overwriter_time: '2026-08-24T11:00:00Z',
              overwriter_model: 'agent-b',
            },
            {
              event_id: '',
              file_path: 'src/foo.ts',
              overwriter_time: '2026-08-24T12:00:00Z',
              overwriter_model: 'agent-c',
            },
          ],
        } as never;
      },
    };
    const out = await getRecentActivity(wt, 'src/foo.ts', 10);
    expect(out.map((e) => e.actor)).toEqual(['agent-c', 'agent-b', 'agent-a']);

    const riskWt = {
      ...offlineStub(),
      isAvailable: true,
      async getFileHealth() {
        return {
          path: 'src/foo.ts',
          health_score: 90,
          is_fragile: false,
          recent_thrashing_count: 0,
          is_locked: false,
        } as never;
      },
      async getFrictionMatrix() {
        return [
          { files: ['src/foo.ts'], conflict_count: -10 },
          { files: ['src/foo.ts'], conflict_count: 4 },
        ] as never;
      },
    };
    const risk = await getCrossAgentRisk(riskWt, 'src/foo.ts');
    expect(risk.risk).toBe(20);
  });

  it('skips null friction rows, non-string file entries, and null atlas entries', async () => {
    const riskWt = {
      ...offlineStub(),
      isAvailable: true,
      async getFileHealth() {
        return {
          path: 'src/foo.ts',
          health_score: 90,
          is_fragile: false,
          recent_thrashing_count: 0,
          is_locked: false,
        } as never;
      },
      async getFrictionMatrix() {
        return [null, { files: [null, 123, 'src/foo.ts'], conflict_count: 4 }] as never;
      },
    };
    const risk = await getCrossAgentRisk(riskWt, 'src/foo.ts');
    expect(risk.band).toBe('safe');
    expect(risk.risk).toBe(20);

    const digest = digestAtlas({
      packages: [
        null as never,
        { name: 'bad', files: 'not-an-array' as never },
        { name: 'ok', files: [null as never, { health_score: 20 }] },
      ],
    } as never);
    expect(digest?.fragileFileCount).toBe(1);
  });
});

describe('digestAtlas', () => {
  it('returns null when atlas is null', () => {
    expect(digestAtlas(null)).toBeNull();
  });

  it('counts fragile files and lists thrash hotspots', () => {
    const atlas = {
      workspaces: ['a', 'b'],
      packages: [
        {
          name: 'p1',
          files: [
            { health_score: 20, recent_thrashing_count: 0 },
            ...Array.from({ length: 6 }, () => ({
              health_score: 95,
              recent_thrashing_count: 8,
            })),
          ],
        },
        { name: 'p2', files: [{ health_score: 100, recent_thrashing_count: 0 }] },
      ],
    };
    const d = digestAtlas(atlas as never);
    expect(d?.workspaceCount).toBe(2);
    expect(d?.fragileFileCount).toBe(1);
    expect(d?.selfThrashWorkspaces).toContain('p1');
    expect(d?.prose).toMatch(/Atlas: 2 workspaces/);
  });

  it('excludes packages with five or fewer thrashing files', () => {
    const atlas = {
      workspaces: ['packages'],
      packages: [
        {
          name: 'one-hot-file',
          files: [{ recent_thrashing_count: 8 }],
        },
        {
          name: 'five-hot-files',
          files: Array.from({ length: 5 }, () => ({ recent_thrashing_count: 8 })),
        },
      ],
    };

    expect(digestAtlas(atlas as never)?.selfThrashWorkspaces).toEqual([]);
  });

  it('counts fragile files in summary mode from fragile_files_count and is_fragile', () => {
    const summaryAtlas = {
      workspaces: ['packages'],
      packages: [
        { name: 'core', file_count: 50, fragile_files_count: 7, is_fragile: true },
        { name: 'persistence', file_count: 10, fragile_files_count: 3, is_fragile: true },
        { name: 'legacy', file_count: 5, is_fragile: true },
      ],
    };
    const d = digestAtlas(summaryAtlas as never);
    expect(d?.fragileFileCount).toBe(11); // 7 + 3 + 1
  });

  it('isolates is_fragile vs health_score < 70 + fileFriction caution band and thrash > 5 boundary', async () => {
    const fragileHighHealth = await getCrossAgentRisk(
      {
        ...offlineStub(),
        isAvailable: true,
        async getFileHealth() {
          return {
            path: 'src/fragile.ts',
            health_score: 85,
            is_fragile: true,
            recent_thrashing_count: 0,
            is_locked: false,
          } as never;
        },
      },
      'src/fragile.ts',
    );
    expect(fragileHighHealth.band).toBe('fragile');
    expect(fragileHighHealth.risk).toBeGreaterThanOrEqual(80);

    const cautionWithFriction = await getCrossAgentRisk(
      {
        ...offlineStub(),
        isAvailable: true,
        async getFileHealth() {
          return {
            path: 'src/caution.ts',
            health_score: 60,
            is_fragile: false,
            recent_thrashing_count: 0,
            is_locked: false,
          } as never;
        },
        async getFrictionMatrix() {
          return [
            {
              author_model: 'm1',
              overwriter_model: 'm2',
              file_count: 1,
              deleted_lines: 10,
              conflict_count: 3,
              files: ['src/caution.ts'],
            } as never,
          ];
        },
      },
      'src/caution.ts',
    );
    expect(cautionWithFriction.band).toBe('caution');
    expect(cautionWithFriction.risk).toBe(65); // 45 (health_score < 70) + 20 (totalConflicts >= 3)

    const boundaryThrashAtlas = {
      workspaces: ['packages'],
      packages: [
        {
          name: 'exact-five-thrash',
          files: Array.from({ length: 10 }, () => ({ recent_thrashing_count: 5 })),
        },
      ],
    };
    expect(digestAtlas(boundaryThrashAtlas as never)?.selfThrashWorkspaces).toEqual([]);

    const negConflict = summarizeFriction({
      total_collisions: 10,
      edges: [
        {
          author_model: 'claude',
          overwriter_model: 'claude',
          conflict_count: -4,
          is_self_thrash: true,
        },
      ],
    } as never);
    expect(negConflict.selfThrashRatioPct).toBeGreaterThanOrEqual(0);
    expect(summarizeFriction({ total_collisions: -5, edges: [] } as never).totalCollisions).toBe(0);
  });

  it('merges getRecentEvents with event_time/timestamp/run_id and normalizes paths in risk and activity (F14)', async () => {
    const client = {
      ...offlineStub(),
      isAvailable: true,
      async getFileHealth() {
        return {
          file_path: 'src/app.ts',
          health_score: 75,
          is_fragile: false,
          recent_thrashing_count: 0,
          is_locked: false,
        };
      },
      async getFrictionMatrix() {
        return Object.assign(
          [
            {
              author_model: 'a',
              overwriter_model: 'b',
              file_count: 1,
              deleted_lines: 10,
              file_path: './src\\app.ts',
              conflict_count: 2,
            },
            {
              author_model: 'a',
              overwriter_model: 'c',
              file_count: 1,
              deleted_lines: 5,
              files: ['src\\app.ts'],
              conflict_count: 2,
            },
          ],
          {
            events: [
              {
                event_id: 'ev-dup',
                run_id: 'run-dup',
                file_path: 'src/app.ts',
                action: 'MODIFIED',
                author_model: 'claude-4-sonnet',
                event_time: '2026-08-24T11:30:00Z',
              },
              {
                event_id: 'ev-2',
                run_id: 'run-matrix-2',
                file_path: 'src/app.ts',
                action: 'CREATED',
                author_model: 'claude-4-opus',
                timestamp: '2026-08-24T11:00:00Z',
              },
            ],
            recent_collisions: [],
          },
        ) as never;
      },
      async getRecentEvents() {
        return [
          {
            event_id: 'ev-1',
            run_id: 'run-feed-1',
            file_path: 'src/app.ts',
            action: 'MODIFIED',
            author_model: 'gemini-2.5-pro',
            event_time: '2026-08-24T12:00:00Z',
          },
          {
            event_id: 'ev-dup',
            run_id: 'run-dup',
            file_path: 'src/app.ts',
            action: 'MODIFIED',
            author_model: 'claude-4-sonnet',
            event_time: '2026-08-24T11:30:00Z',
          },
        ];
      },
    };

    const risk = await getCrossAgentRisk(client, './src/app.ts');
    expect(risk.risk).toBe(20);

    const activity = await getRecentActivity(client, '.\\src\\app.ts', 5);
    expect(activity).toHaveLength(3);
    expect(activity.map((a) => a.runId)).toEqual(['run-feed-1', 'run-dup', 'run-matrix-2']);
  });
});
