import { describe, expect, it } from 'vitest';
import { healthFacts } from '../src/features/machines/health.js';
import { TREND_RANGES, trendWindow } from '../src/features/telemetry/model.js';

describe('Wave 15B hq-next regressions (F1249-F1250)', () => {
  it('F1249: trendWindow ignores non-finite sample.ts when tracking lastActivity', () => {
    const NOW = 1_700_000_000_000;
    const valid = { ts: NOW - 60_000, costUsd: 1, inputTokens: 10, outputTokens: 5, toolCalls: 1 };
    const bad = { ts: Number.NaN, costUsd: 0, inputTokens: 0, outputTokens: 0, toolCalls: 0 };
    const win = trendWindow([bad, valid], TREND_RANGES[0]!, NOW);
    expect(win.lastActivity).toBe(NOW - 60_000);
  });

  it('F1250: healthFacts never emits NaN used shares on non-finite memory/disk byte counts', () => {
    const facts = healthFacts(
      {
        platform: 'linux',
        arch: 'x64',
        cpuCount: 4,
        memTotalBytes: 16e9,
        memAvailableBytes: Number.NaN,
        diskTotalBytes: 500e9,
        diskFreeBytes: Number.NaN,
        osUptimeSec: 100,
        processRssBytes: 1e8,
        reportedAt: '2026-11-01T00:00:00Z',
      },
      undefined,
    );
    expect(Number.isFinite(facts[0]?.used)).toBe(true);
    expect(Number.isFinite(facts[1]?.used)).toBe(true);
  });
});
