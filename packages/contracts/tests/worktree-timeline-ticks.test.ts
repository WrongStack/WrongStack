import { describe, expect, it } from 'vitest';
import { worktreeTimelineTicks } from '../src/types/worktree-timeline.js';

describe('worktreeTimelineTicks — at most maxTicks marks', () => {
  it('counts both end marks when the range starts on a step boundary', () => {
    // Exactly five 1 s steps from an aligned start places six marks at 1 s.
    const ticks = worktreeTimelineTicks(0, 5_000, 5);
    expect(ticks.length).toBeLessThanOrEqual(5);
    expect(ticks[0]).toBe(0);
    expect(ticks.at(-1)).toBeLessThanOrEqual(5_000);
  });

  it('stays within the budget on an aligned minute range and in the day fallback', () => {
    expect(worktreeTimelineTicks(600_000, 900_000, 5).length).toBeLessThanOrEqual(5);
    expect(worktreeTimelineTicks(0, 10 * 86_400_000, 5).length).toBeLessThanOrEqual(5);
    expect(worktreeTimelineTicks(0, 5_000, 1)).toHaveLength(1);
  });

  it('keeps the step it picked before for ranges that never hit the boundary', () => {
    const start = 60_000 * 10 + 7_000;
    expect(worktreeTimelineTicks(start, start + 4 * 60_000, 5)).toEqual([
      660_000, 720_000, 780_000, 840_000,
    ]);
    expect(worktreeTimelineTicks(5, 5)).toEqual([5]);
  });

  it('never exceeds the budget and keeps every mark inside the range', () => {
    const spans = [1_000, 5_000, 60_000, 300_000, 3_600_000, 86_400_000, 5 * 86_400_000];
    for (const maxTicks of [1, 2, 3, 5, 6]) {
      for (const span of spans) {
        for (const start of [0, 1_000, 60_000, 86_400_000, 123_456]) {
          const ticks = worktreeTimelineTicks(start, start + span, maxTicks);
          expect(ticks.length, `${start}+${span} @${maxTicks}`).toBeLessThanOrEqual(maxTicks);
          for (const t of ticks) {
            expect(t).toBeGreaterThanOrEqual(start);
            expect(t).toBeLessThanOrEqual(start + span);
          }
        }
      }
    }
  });
});
