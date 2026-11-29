import { describe, expect, it } from 'vitest';
import { truncateDiffSurrogateSafe } from '../src/review-diff.js';

const MARKER = '\n... (diff truncated at ';

/** The diff text the function keeps, without the truncation notice. */
function retained(text: string): string {
  const at = text.indexOf(MARKER);
  return at === -1 ? text : text.slice(0, at);
}

function retainedBytes(text: string): number {
  return Buffer.byteLength(retained(text), 'utf8');
}

describe('truncateDiffSurrogateSafe non-finite/negative maxChars', () => {
  it('clamps negative and NaN maxChars to 0 instead of slicing from the end or emitting NaN', () => {
    const neg = truncateDiffSurrogateSafe('abcdef', -1);
    expect(neg.truncated).toBe(true);
    expect(neg.text.startsWith('\n... (diff truncated at 0 bytes')).toBe(true);

    const nan = truncateDiffSurrogateSafe('abcdef', Number.NaN);
    expect(nan.truncated).toBe(true);
    expect(nan.text.startsWith('\n... (diff truncated at 0 bytes')).toBe(true);
    expect(nan.text).not.toContain('NaN');
  });
});

describe('truncateDiffSurrogateSafe byte budget', () => {
  const BUDGET = 1_000;

  it('keeps ASCII output byte-identical to the code-unit cut', () => {
    const out = truncateDiffSurrogateSafe('a'.repeat(BUDGET * 4), BUDGET);
    expect(out.truncated).toBe(true);
    expect(retained(out.text)).toHaveLength(BUDGET);
    expect(retainedBytes(out.text)).toBe(BUDGET);
  });

  it('measures multi-byte content in UTF-8 bytes, not UTF-16 code units', () => {
    // 3 bytes per character: a code-unit slice kept 3x the declared budget.
    const cjk = truncateDiffSurrogateSafe('\u4f60'.repeat(BUDGET * 4), BUDGET);
    expect(cjk.truncated).toBe(true);
    expect(retainedBytes(cjk.text)).toBeLessThanOrEqual(BUDGET);
    expect(retainedBytes(cjk.text)).toBeGreaterThan(0);

    // 4 bytes per character, and the cut must not split the surrogate pair.
    const emoji = truncateDiffSurrogateSafe('\u{1F600}'.repeat(BUDGET), BUDGET);
    expect(emoji.truncated).toBe(true);
    expect(retainedBytes(emoji.text)).toBeLessThanOrEqual(BUDGET);
    expect(retained(emoji.text)).not.toMatch(
      /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/,
    );
  });

  it('truncates content that fits the budget in code units but not in bytes', () => {
    // 40 characters, 120 bytes: the old char-based fast path returned it whole.
    const text = '\u4f60'.repeat(40);
    const out = truncateDiffSurrogateSafe(text, 100);
    expect(out.truncated).toBe(true);
    expect(retainedBytes(out.text)).toBeLessThanOrEqual(100);

    const fits = truncateDiffSurrogateSafe('\u4f60'.repeat(10), 100);
    expect(fits.truncated).toBe(false);
    expect(fits.text).toBe('\u4f60'.repeat(10));
  });
});
