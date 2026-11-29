import type { SessionSummary } from '@wrongstack/contracts/types/session';
import { describe, expect, it } from 'vitest';
import { matchesSessionFilter } from '../../src/storage/session-summary.js';

const base = {
  title: 'a session',
  model: 'm',
  provider: 'p',
  tokenTotal: 10,
} as const;

// A legacy/damaged sidecar can omit `startedAt`; the catalog's SQL comparison
// against json_extract(...,'$.startedAt') is NULL for it and matches no bound.
const withoutStartedAt = { id: 'sess_legacy', ...base } as unknown as SessionSummary;

describe('matchesSessionFilter date bounds', () => {
  it('excludes a summary that carries no startedAt when a bound is set', () => {
    expect(matchesSessionFilter(withoutStartedAt, { since: '2026-01-01T00:00:00.000Z' })).toBe(
      false,
    );
    expect(matchesSessionFilter(withoutStartedAt, { until: '2026-01-01T00:00:00.000Z' })).toBe(
      false,
    );
  });

  it('keeps filtering well-formed rows on the same bounds', () => {
    const inRange = {
      id: 'sess_in',
      ...base,
      startedAt: '2026-06-01T00:00:00.000Z',
    } as SessionSummary;
    const before = {
      id: 'sess_before',
      ...base,
      startedAt: '2025-01-01T00:00:00.000Z',
    } as SessionSummary;
    const after = {
      id: 'sess_after',
      ...base,
      startedAt: '2027-01-01T00:00:00.000Z',
    } as SessionSummary;

    expect(matchesSessionFilter(inRange, { since: '2026-01-01T00:00:00.000Z' })).toBe(true);
    expect(matchesSessionFilter(inRange, { until: '2026-12-31T00:00:00.000Z' })).toBe(true);
    expect(matchesSessionFilter(before, { since: '2026-01-01T00:00:00.000Z' })).toBe(false);
    expect(matchesSessionFilter(after, { until: '2026-12-31T00:00:00.000Z' })).toBe(false);
    // No bound at all: the missing field is not a reason to drop the row.
    expect(matchesSessionFilter(withoutStartedAt, {})).toBe(true);
  });
});
