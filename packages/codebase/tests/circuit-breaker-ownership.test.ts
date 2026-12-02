import { describe, expect, it } from 'vitest';
import { IndexCircuitBreaker, LockError } from '../src/circuit-breaker.js';

describe('IndexCircuitBreaker probe ownership', () => {
  it('does not reset open cooldown or re-open half-open on stale non-probe failures', () => {
    let now = 1_000;
    const breaker = new IndexCircuitBreaker({
      failureThreshold: 1,
      cooldownMs: 60_000,
      now: () => now,
    });

    const stale = breaker.admit();
    expect(stale).toEqual({ probeId: null });

    breaker.recordFailure(new Error('trip'), breaker.admit() ?? undefined);
    expect(breaker.snapshot().state).toBe('open');

    // Stale failure arriving mid-cooldown must not extend cooldown.
    now = 50_000;
    breaker.recordFailure(new Error('stale-while-open'), stale ?? undefined);
    expect(breaker.snapshot().cooldownRemainingMs).toBe(11_000);

    // After cooldown, an abandoned probe leaves state half-open with probeId=null;
    // a stale non-probe failure must not be mistaken for a failed probe.
    now = 61_000;
    const probe = breaker.admit();
    expect(probe?.probeId).toBe(1);
    breaker.abandonProbe(probe ?? undefined);
    breaker.recordFailure(new Error('stale-while-half-open'), stale ?? undefined);
    expect(breaker.snapshot().state).toBe('half-open');

    // A genuine new probe still decides the circuit.
    const nextProbe = breaker.admit();
    expect(nextProbe?.probeId).toBe(2);
    breaker.recordFailure(new LockError('busy'), stale ?? undefined);
    expect(breaker.admit()).toBeNull();
    breaker.recordFailure(new Error('real-probe-fail'), nextProbe ?? undefined);
    expect(breaker.snapshot().state).toBe('open');
  });
});
