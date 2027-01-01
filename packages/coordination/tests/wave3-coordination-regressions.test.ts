import { describe, expect, it, vi } from 'vitest';
import { FleetSupervisor } from '../src/fleet-supervisor.js';
import { ProviderModelStatusTrackerImpl } from '../src/provider-status-tracker.js';

describe('coordination Wave 3 regressions (F949, F950)', () => {
  it('reaps expired cooldown before recording a new failure in ProviderModelStatusTrackerImpl', () => {
    vi.useFakeTimers();
    try {
      vi.setSystemTime(1_000_000);
      const tracker = new ProviderModelStatusTrackerImpl();
      tracker.recordFailure('p', 'm', 'rate_limit', 429, 'rl');
      vi.advanceTimersByTime(120_001);
      const st = tracker.recordFailure('p', 'm', 'server', 500, 'err');
      expect(st).toBe('healthy');
      expect(tracker.getStatus('p', 'm')?.consecutiveFailures).toBe(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it('invokes all remaining disposers in FleetSupervisor.stop() even if one throws', () => {
    let calls = 0;
    const fleet = {
      onAny: () => () => {
        throw new Error('first boom');
      },
      filter: () => () => {
        calls += 1;
      },
      emit: () => {},
    };
    const events = {
      on: () => () => {
        calls += 1;
      },
      emit: () => {},
    };
    const sup = new FleetSupervisor({
      fleet: fleet as never,
      events: events as never,
      brain: {} as never,
      source: {} as never,
      actions: {} as never,
    });
    sup.start();
    expect(() => sup.stop()).toThrow('first boom');
    expect(calls).toBeGreaterThanOrEqual(2);
  });
});
