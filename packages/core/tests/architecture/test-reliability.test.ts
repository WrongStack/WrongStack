import { expect, it } from 'vitest';
import { summarizeReliability } from '../../../../scripts/vitest-reliability.js';

it('separates first failures, recovered cases and exhausted retries', () => {
  expect(
    summarizeReliability([
      { state: 'passed', retries: 0, duration: 1 },
      { state: 'passed', retries: 2, duration: 2 },
      { state: 'failed', retries: 1, duration: 9 },
      { state: 'failed', retries: 0, duration: 3 },
      { state: 'skipped', retries: 0, duration: 100 },
    ]),
  ).toEqual({
    executed: 4,
    firstFailures: 3,
    firstFailureRate: 0.75,
    retries: 3,
    retried: 2,
    recovered: 1,
    recoveryRate: 0.5,
    failed: 2,
    p95Ms: 9,
  });
});
it('does not present absent data as perfect reliability', () => {
  expect(summarizeReliability([])).toMatchObject({
    executed: 0,
    firstFailureRate: null,
    recoveryRate: null,
    p95Ms: null,
  });
});
