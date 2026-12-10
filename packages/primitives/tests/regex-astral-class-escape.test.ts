import { describe, expect, it } from 'vitest';
import { parseCharClass } from '../src/regex-character-sets.js';
import { compileUserRegex } from '../src/regex-guard.js';

const claims = (set: readonly (readonly [number, number])[] | null, cp: number): boolean =>
  set !== null && set.some(([lo, hi]) => cp >= lo && cp <= hi);

describe('astral surrogate escape pairs in a character class', () => {
  // Under `u`/`v`, `[\uD83D\uDE00]` is exactly { U+1F600 }. Parsing the two
  // escapes as separate members claimed both lone surrogates, which the engine
  // never matches, and the phantom U+D83D made the class intersect `[\uD83D]`.
  it('models an escaped surrogate pair as one code point under u', () => {
    const model = parseCharClass(String.raw`[\uD83D\uDE00]`, true);
    expect(claims(model, 0xd83d)).toBe(false);
    expect(claims(model, 0xde00)).toBe(false);
    expect(claims(model, 0x1f600)).toBe(true);
  });

  it('accepts a safe pattern whose class holds an escaped astral pair', () => {
    expect(compileUserRegex(String.raw`(?:[\uD83D\uDE00]|[\uD83D])+$`, 'u').ok).toBe(true);
  });

  it('keeps code-unit semantics in non-unicode mode, where the escapes are separate members', () => {
    const model = parseCharClass(String.raw`[\uD83D\uDE00]`, false);
    expect(claims(model, 0xd83d)).toBe(true);
    expect(claims(model, 0xde00)).toBe(true);
  });

  it('control: still rejects identical astral classes', () => {
    expect(compileUserRegex(String.raw`(?:[\uD83D\uDE00]|[\u{1F600}])+$`, 'u').ok).toBe(false);
    expect(compileUserRegex(String.raw`(?:a|a)+$`, 'u').ok).toBe(false);
  });
});
