import { describe, expect, it } from 'vitest';
import { parseCharClass, singleTokenCharSet } from '../src/regex-character-sets.js';
import { compileUserRegex } from '../src/regex-guard.js';

describe('word-boundary escapes are zero-width outside a class', () => {
  // `\b` outside a class is an assertion that consumes nothing. Modeling it as
  // U+0008 made the safe `\bx` branch intersect `.x` (which matches "x") and
  // got the whole pattern rejected as an overlapping alternation.
  it('does not model \\b as a consumed character', () => {
    expect(singleTokenCharSet(String.raw`\b`, false)).toBeNull();
    expect(singleTokenCharSet(String.raw`\B`, false)).toBeNull();
  });

  it('keeps the class-context meaning: [\\b] is backspace', () => {
    expect(parseCharClass(String.raw`[\b]`, false)).toEqual([[8, 8]]);
  });

  it('accepts a safe pattern whose branches contain a word boundary', () => {
    expect(compileUserRegex(String.raw`(?:\bx|.x)+`).ok).toBe(true);
    expect(compileUserRegex(String.raw`(?:\bx|[\x08]x)+`).ok).toBe(true);
  });

  it('control: a pattern with no shared text is still accepted', () => {
    expect(compileUserRegex(String.raw`(?:\bx|[\x09]x)+`).ok).toBe(true);
  });

  it('control: a genuinely ambiguous alternation is still rejected', () => {
    expect(compileUserRegex(String.raw`(?:a|ab)+`).ok).toBe(false);
  });
});
