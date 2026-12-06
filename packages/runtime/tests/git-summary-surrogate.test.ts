import { describe, expect, it } from 'vitest';
import { truncateGitSummary } from '../src/portable-commands/git.js';

/** A lone half of a surrogate pair: ill-formed UTF-16 that strict JSON parsers reject. */
const LONE_SURROGATE = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/;

describe('truncateGitSummary', () => {
  it('leaves a summary under the 8000-char cap untouched', () => {
    expect(truncateGitSummary('  src/a.ts | 2 +-\n')).toBe('src/a.ts | 2 +-');
  });

  it('never cuts a file name through an emoji at the 8000-char cap', () => {
    // The cap used a raw `slice(0, 8000)`: the emoji's high half sits at index 7999.
    const summary = `${'a'.repeat(7999)}😀.ts | 2 +-\n 1 file changed`;
    const out = truncateGitSummary(summary);
    expect(out).not.toMatch(LONE_SURROGATE);
    expect(out).toBe(`${'a'.repeat(7999)}\n… (summary truncated)`);
    // The summary is emitted as JSON (`/git --json`), so it must round-trip.
    expect(JSON.parse(JSON.stringify({ summary: out })).summary).toBe(out);
  });

  it('keeps an emoji that ends exactly at the cap', () => {
    const summary = `${'a'.repeat(7998)}😀 and a long tail`;
    expect(truncateGitSummary(summary)).toBe(`${'a'.repeat(7998)}😀\n… (summary truncated)`);
  });
});
