/**
 * Regression tests for background-indexer enqueueReindex() onError handling:
 * - F3091: overlapping debounce callers for the same file preserve every
 *   caller's onError callback (and cancelPendingReindexes clears them).
 * - F3092: a throwing onError callback in flushReadyReindexBatch() never skips
 *   sibling callbacks and never strands enqueueReindex() completion promises.
 */
import { afterEach, describe, expect, it } from 'vitest';
import {
  cancelPendingReindexes,
  enqueueReindex,
  resetIndexStateForTesting,
} from '../src/background-indexer.js';
import { indexCircuitBreaker } from '../src/circuit-breaker.js';

function tripCircuit(): void {
  for (let i = 0; i < 3; i++) {
    const admission = indexCircuitBreaker.admit();
    if (admission) indexCircuitBreaker.recordFailure(new Error(`trip-${i}`), admission);
  }
}

afterEach(() => {
  resetIndexStateForTesting();
});

describe('background-indexer enqueueReindex onError resilience', () => {
  it('preserves prior onError callbacks when a second enqueueReindex resets the debounce timer (F3091)', async () => {
    tripCircuit();
    let onErrorACalls = 0;
    let onErrorBCalls = 0;

    const p1 = enqueueReindex({
      projectRoot: '/tmp/reg-f3091',
      files: ['/tmp/reg-f3091/a.ts'],
      debounceMs: 25,
      coalesceWindowMs: 0,
      onError: () => {
        onErrorACalls += 1;
      },
    });
    const p2 = enqueueReindex({
      projectRoot: '/tmp/reg-f3091',
      files: ['/tmp/reg-f3091/a.ts'],
      debounceMs: 10,
      coalesceWindowMs: 0,
      onError: () => {
        onErrorBCalls += 1;
      },
    });

    await Promise.all([p1, p2]);
    expect(onErrorACalls).toBe(1);
    expect(onErrorBCalls).toBe(1);
  });

  it('clears pending onError callbacks on cancelPendingReindexes() (F3091)', async () => {
    tripCircuit();
    let staleCalls = 0;
    let freshCalls = 0;

    const cancelled = enqueueReindex({
      projectRoot: '/tmp/reg-f3091-cancel',
      files: ['/tmp/reg-f3091-cancel/a.ts'],
      debounceMs: 500,
      coalesceWindowMs: 0,
      onError: () => {
        staleCalls += 1;
      },
    });
    cancelPendingReindexes();
    await cancelled;

    await enqueueReindex({
      projectRoot: '/tmp/reg-f3091-cancel',
      files: ['/tmp/reg-f3091-cancel/a.ts'],
      debounceMs: 10,
      coalesceWindowMs: 0,
      onError: () => {
        freshCalls += 1;
      },
    });
    expect(staleCalls).toBe(0);
    expect(freshCalls).toBe(1);
  });

  it('isolates throwing onError callbacks and still settles all enqueueReindex completions (F3092)', async () => {
    tripCircuit();
    let siblingCalls = 0;

    const p1 = enqueueReindex({
      projectRoot: '/tmp/reg-f3092',
      files: ['/tmp/reg-f3092/a.ts'],
      debounceMs: 5,
      coalesceWindowMs: 15,
      onError: () => {
        throw new Error('subscriber callback failure');
      },
    });
    const p2 = enqueueReindex({
      projectRoot: '/tmp/reg-f3092',
      files: ['/tmp/reg-f3092/b.ts'],
      debounceMs: 5,
      coalesceWindowMs: 15,
      onError: () => {
        siblingCalls += 1;
      },
    });

    await Promise.all([p1, p2]);
    expect(siblingCalls).toBe(1);
  });
});
