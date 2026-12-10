/**
 * Regression test for IndexCircuitBreaker.recordFailure() stale failure isolation (F3093):
 * stale non-probe failures (regular errors or LockError) arriving while the circuit
 * is open or half-open must not corrupt consecutiveFailures or overwrite lastFailure.
 */
import { describe, expect, it } from 'vitest';
import { IndexCircuitBreaker, LockError } from '../src/circuit-breaker.js';

describe('IndexCircuitBreaker stale failure telemetry isolation (F3093)', () => {
  it('does not mutate consecutiveFailures or lastFailure on stale failures in open or half-open', () => {
    let now = 1_000;
    const breaker = new IndexCircuitBreaker({
      failureThreshold: 1,
      cooldownMs: 60_000,
      now: () => now,
    });

    const stale = breaker.admit()!;
    const primary = breaker.admit()!;
    breaker.recordFailure(new Error('primary-trip'), primary);

    // While open: stale regular error and stale LockError are ignored completely.
    now = 20_000;
    breaker.recordFailure(new Error('stale-open-err'), stale);
    breaker.recordFailure(new LockError('stale-open-lock'), stale);
    expect(breaker.snapshot()).toMatchObject({
      state: 'open',
      consecutiveFailures: 1,
      lastFailure: 'primary-trip',
    });

    // While half-open: stale failures do not clobber telemetry or release the probe.
    now = 62_000;
    const probe1 = breaker.admit()!;
    breaker.recordFailure(new Error('stale-half-open-err'), stale);
    breaker.recordFailure(new LockError('stale-half-open-lock'), stale);
    expect(breaker.snapshot()).toMatchObject({
      state: 'half-open',
      consecutiveFailures: 1,
      lastFailure: 'primary-trip',
    });
    expect(breaker.admit()).toBeNull();

    // Genuine probe LockError updates lastFailure and releases probe slot; genuine failure re-opens.
    breaker.recordFailure(new LockError('real-probe-lock'), probe1);
    expect(breaker.snapshot()).toMatchObject({
      state: 'half-open',
      lastFailure: '[transient/lock] real-probe-lock',
    });
    const probe2 = breaker.admit()!;
    expect(probe2.probeId).toBe(2);
    now = 65_000;
    breaker.recordFailure(new Error('real-probe-fail'), probe2);
    expect(breaker.snapshot()).toMatchObject({
      state: 'open',
      consecutiveFailures: 2,
      lastFailure: 'real-probe-fail',
      cooldownRemainingMs: 60_000,
    });
  });
});
