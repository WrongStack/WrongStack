import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { decide, summarize } from '../src/performance/perf-stats.js';
import { formatGoalKanbanPreview } from '../src/storage/goal-kanban.js';
import { PromptUsageStore } from '../src/storage/prompt-usage-store.js';
import { SessionAnalyzer } from '../src/storage/session-analyzer.js';
import { sessionContentPreview } from '../src/storage/session-helpers.js';

describe('Wave 5 core regressions (F1011, F1012, F1021, F1022, F1023)', () => {
  it('F1011: perf-stats treats NaN minDeltaPct as noise and computes non-negative spread for negative samples', () => {
    const before = { runs: 5, min: 95, median: 100, max: 105, mean: 100, p95: 105, spread: 0.1 };
    const after = {
      runs: 5,
      min: 94.5,
      median: 99.5,
      max: 104.5,
      mean: 99.5,
      p95: 104.5,
      spread: 0.1,
    };
    const d = decide(before, after, { minDeltaPct: Number.NaN });
    expect(d.verdict).toBe('noise');
    expect(d.keep).toBe(false);
    expect(summarize([-10, -5, -1]).spread).toBeGreaterThanOrEqual(0);
  });

  it('F1012: PromptUsageStore guards prototype keys and negative limits', async () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'ws-f1012-test-'));
    try {
      const store = new PromptUsageStore(path.join(dir, 'usage.json'));
      await store.record('p1');
      await store.record('p2');
      expect(await store.get('toString')).toBeUndefined();
      expect(await store.recent(-1)).toEqual([]);
      expect(await store.top(-1)).toEqual([]);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('F1021: formatGoalKanbanPreview omits NaN progress', () => {
    const out = formatGoalKanbanPreview({ goal: 'Ship', progress: Number.NaN } as never);
    expect(out).not.toContain('NaN');
  });

  it('F1022: sessionContentPreview returns empty string for <= 0 or NaN maxLength', () => {
    expect(sessionContentPreview('hello world', 0)).toBe('');
    expect(sessionContentPreview('hello world', -5)).toBe('');
    expect(sessionContentPreview('hello world', Number.NaN)).toBe('');
  });

  it('F1023: SessionAnalyzer records __proto__ tool usage as own property', () => {
    const res = new SessionAnalyzer().analyze([
      { type: 'tool_use', name: '__proto__', ts: '2026-01-01T00:00:00Z' } as never,
    ]);
    expect(Object.hasOwn(res.toolUsageCount, '__proto__')).toBe(true);
    expect(Object.getOwnPropertyDescriptor(res.toolUsageCount, '__proto__')?.value).toBe(1);
  });
});
