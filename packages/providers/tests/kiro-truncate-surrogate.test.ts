import { describe, expect, it } from 'vitest';
import { truncate } from '../src/kiro/transform.js';

// A lone UTF-16 surrogate is ill-formed; once it reaches the wire body it is
// either rejected by the upstream JSON parser or replaced with U+FFFD.
const hasLoneSurrogate = (s: string): boolean => !s.isWellFormed();

describe('kiro truncate — surrogate safety', () => {
  it('returns short text unchanged', () => {
    expect(truncate('hello', 10)).toBe('hello');
  });

  it('does not split an astral character at the head cut', () => {
    // limit 10 -> half 5; index 4 is the HIGH half of the emoji.
    const text = `aaaa😀${'b'.repeat(20)}`;
    const out = truncate(text, 10);
    expect(hasLoneSurrogate(out)).toBe(false);
    expect(out).toContain('[TRUNCATED]');
  });

  it('does not split an astral character at the tail cut', () => {
    // length 25, half 5 -> tail starts at index 20, which is the LOW half.
    const text = `${'b'.repeat(19)}😀bbbb`;
    expect(text.length).toBe(25);
    const out = truncate(text, 10);
    expect(hasLoneSurrogate(out)).toBe(false);
  });

  it('never produces more than the limit of source characters', () => {
    const text = `aaaa😀${'b'.repeat(10)}😀bbbb`;
    const out = truncate(text, 10);
    const marker = '\n... [TRUNCATED] ...\n';
    const kept = out.length - marker.length;
    expect(kept).toBeLessThanOrEqual(10);
  });
});
