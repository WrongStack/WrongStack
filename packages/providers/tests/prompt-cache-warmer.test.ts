import { resolveTranscriptNotices } from '@wrongstack/contracts/types';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createPromptCacheWarmer, type PromptCacheWarmEvent } from '../src/prompt-cache-warmer.js';

describe('Prompt cache warmer & transcript notice resolution', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('resolves per-category transcript notices with legacy boolean migration', () => {
    expect(resolveTranscriptNotices()).toEqual({
      cacheMisses: true,
      cacheWarming: false,
      compactionCosts: true,
      reasoningDrops: true,
    });
    expect(resolveTranscriptNotices(undefined, false)).toEqual({
      cacheMisses: false,
      cacheWarming: false,
      compactionCosts: false,
      reasoningDrops: false,
    });
    expect(resolveTranscriptNotices({ cacheWarming: true }, false)).toEqual({
      cacheMisses: false,
      cacheWarming: true,
      compactionCosts: false,
      reasoningDrops: false,
    });
  });

  it('fires bounded idle pings, pauses while busy, and resets on activity', async () => {
    vi.useFakeTimers();
    const events: PromptCacheWarmEvent[] = [];
    let warmCalls = 0;

    const warmer = createPromptCacheWarmer({
      enabled: true,
      intervalMs: 1_000,
      maxPingsPerIdle: 2,
      isEligible: () => true,
      warm: async () => {
        warmCalls += 1;
      },
      onEvent: (ev) => events.push(ev),
    });

    warmer.noteActivity();
    await vi.advanceTimersByTimeAsync(1_000);
    expect(warmCalls).toBe(1);
    expect(warmer.consecutivePings).toBe(1);

    await vi.advanceTimersByTimeAsync(1_000);
    expect(warmCalls).toBe(2);
    expect(warmer.consecutivePings).toBe(2);

    // Reached maxPingsPerIdle (2): no 3rd ping without new activity
    await vi.advanceTimersByTimeAsync(5_000);
    expect(warmCalls).toBe(2);

    // User activity resets consecutivePings, busy suppresses pings
    warmer.noteActivity();
    expect(warmer.consecutivePings).toBe(0);
    warmer.setBusy(true);
    await vi.advanceTimersByTimeAsync(5_000);
    expect(warmCalls).toBe(2);

    // Returning to idle resumes warming
    warmer.setBusy(false);
    await vi.advanceTimersByTimeAsync(1_000);
    expect(warmCalls).toBe(3);
    expect(events.map((e) => [e.pingCount, e.ok])).toEqual([
      [1, true],
      [2, true],
      [1, true],
    ]);

    warmer.stop();
  });
});
