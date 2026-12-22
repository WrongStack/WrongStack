import { describe, expect, it } from 'vitest';
import { fmtDebugBytes, fmtMemory, fmtTok } from '../src/components/status-bar-format.js';

/**
 * The status bar / sidebar formatters chose the unit from the RAW value and
 * rounded afterwards, so values in the last rounding step below a unit
 * boundary rendered one unit too small: 999_600 tokens as "1000k" (the
 * context-window chip, cache card, ↑/↓ counters) and 1_048_575 bytes as
 * "1024.0KB" (the debug-stream chip). Promote on the rounded value instead.
 */
describe('status-bar-format unit carry at rounding boundaries', () => {
  it('fmtTok carries rounded thousands into millions', () => {
    expect(fmtTok(999_499)).toBe('999k');
    expect(fmtTok(999_500)).toBe('1.0M');
    expect(fmtTok(999_999)).toBe('1.0M');
    expect(fmtTok(1_000_000)).toBe('1.0M');
  });

  it('fmtTok keeps its existing precision elsewhere', () => {
    expect(fmtTok(999)).toBe('999');
    expect(fmtTok(1_234)).toBe('1.2k');
    expect(fmtTok(9_949)).toBe('9.9k');
    expect(fmtTok(12_345)).toBe('12k');
    expect(fmtTok(128_000)).toBe('128k');
    expect(fmtTok(2_500_000)).toBe('2.5M');
  });

  it('fmtDebugBytes carries rounded kilobytes into megabytes', () => {
    expect(fmtDebugBytes(1_023)).toBe('1023B');
    expect(fmtDebugBytes(2_048)).toBe('2.0KB');
    expect(fmtDebugBytes(1_048_524)).toBe('1023.9KB');
    expect(fmtDebugBytes(1_048_575)).toBe('1.0MB');
    expect(fmtDebugBytes(1_048_576)).toBe('1.0MB');
  });

  it('fmtMemory carries every rounded unit into the next one', () => {
    expect(fmtMemory(1023.4)).toBe('1023B');
    expect(fmtMemory(1023.5)).toBe('1K');
    expect(fmtMemory(1023 * 1024)).toBe('1023K');
    expect(fmtMemory(1024 ** 2 - 1)).toBe('1M');
    expect(fmtMemory(1023 * 1024 ** 2)).toBe('1023M');
    expect(fmtMemory(1024 ** 3 - 1)).toBe('1G');
    expect(fmtMemory(1024 ** 3)).toBe('1G');
  });
});
