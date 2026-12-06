// Bug-hunt round 9 (2026-12-06) — fmtCompactTokens must carry rounded
// thousands into millions. The integer-k branch rendered 999_500–999_999
// tokens as "1000k"; the repo's "promote on the rounded value" idiom
// (formatTokens, agent-status.fmtTok, ChatView fmtTok, InspectorPanel fmtTok)
// now applies here too, matching this formatter's 2-decimal M format.
import { describe, expect, it } from 'vitest';
import { fmtCompactTokens } from '../src/components/chimera-review-format';

describe('fmtCompactTokens k→M unit carry', () => {
  it('carries 999_950 and 999_999 tokens into 1.00M, not 1000k', () => {
    expect(fmtCompactTokens(999_950)).toBe('1.00M');
    expect(fmtCompactTokens(999_999)).toBe('1.00M');
  });

  it('carries the exact .5 rounding edge (999_500)', () => {
    expect(fmtCompactTokens(999_500)).toBe('1.00M');
  });

  it('CONTROL: 999_499 stays 999k (no over-promotion below the .5 edge)', () => {
    expect(fmtCompactTokens(999_499)).toBe('999k');
  });

  it('CONTROL: ordinary sizes and guards are unchanged', () => {
    expect(fmtCompactTokens(500_000)).toBe('500k');
    expect(fmtCompactTokens(1_500_000)).toBe('1.50M');
    expect(fmtCompactTokens(1_234)).toBe('1.2k');
    expect(fmtCompactTokens(999)).toBe('999');
    expect(fmtCompactTokens(0)).toBe('0');
    expect(fmtCompactTokens(Number.NaN)).toBe('0');
    expect(fmtCompactTokens(-5)).toBe('0');
  });
});