/**
 * formatResumeBytes must promote units on the ROUNDED value, the same contract
 * pinned for formatImageBytes (image-bytes-unit-promotion.test.ts): a journal
 * size whose rounded KB value reaches 1024 reads "1.0 MB", never "1024 KB".
 */
import { describe, expect, it } from 'vitest';
import { formatResumeBytes } from '../src/stores/resume-progress-store';

describe('formatResumeBytes unit promotion', () => {
  it('keeps values that do not round up to the next unit', () => {
    expect(formatResumeBytes(512)).toBe('512 B');
    expect(formatResumeBytes(1023)).toBe('1023 B');
    expect(formatResumeBytes(2048)).toBe('2 KB');
    expect(formatResumeBytes(1_048_063)).toBe('1023 KB');
    expect(formatResumeBytes(1_048_576)).toBe('1.0 MB');
    expect(formatResumeBytes(5 * 1024 * 1024)).toBe('5.0 MB');
  });

  it('promotes to MB when the rounded KB value reaches 1024', () => {
    // 1_048_575 B rendered "1024 KB"; 1_048_064 B is the exact .5 rounding edge.
    expect(formatResumeBytes(1_048_575)).toBe('1.0 MB');
    expect(formatResumeBytes(1_048_064)).toBe('1.0 MB');
  });

  it('promotes fractional bytes to KB when the rounded B value reaches 1024', () => {
    expect(formatResumeBytes(1023.6)).toBe('1 KB');
    expect(formatResumeBytes(1023.4)).toBe('1023 B');
  });

  it('keeps the non-finite / non-positive guards', () => {
    expect(formatResumeBytes(Number.NaN)).toBe('0 B');
    expect(formatResumeBytes(-5)).toBe('0 B');
    expect(formatResumeBytes(0)).toBe('0 B');
  });
});