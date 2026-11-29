import { describe, expect, it } from 'vitest';
import { detectQuantifiedAmbiguity } from '../src/regex-ambiguity.js';
import { fixedTokenSets } from '../src/regex-character-sets.js';
import { compileUserRegex } from '../src/regex-guard.js';

describe('ECMAScript empty character classes', () => {
  it('does not give a dead legacy branch literal members after its closing bracket', () => {
    // biome-ignore lint/correctness/noEmptyCharacterClassInRegex: native empty-set semantics are the regression control.
    const dead = /^(?:[]a])$/;
    for (const input of ['', 'a', ']', 'a]', 'aa']) expect(dead.test(input)).toBe(false);
    const pattern = '(?:[]a]|a)+$';
    expect(new RegExp(`^${pattern}`).test('aaa')).toBe(true);
    expect(detectQuantifiedAmbiguity('[]a]|a').verdict).toBe('unambiguous');
    expect(compileUserRegex(pattern).ok).toBe(true);
  });

  it.each(['', 'u', 'v'])('models [] as the empty set in %s mode', (flags) => {
    expect(new RegExp('^[]$', flags).test('a')).toBe(false);
    expect(detectQuantifiedAmbiguity('[]|a', flags).verdict).toBe('unambiguous');
    expect(compileUserRegex('(?:[]|a)+$', flags).ok).toBe(true);
  });

  it.each(['', 'u', 'v'])('recognizes ambiguity through [^] in %s mode', (flags) => {
    expect(new RegExp('^[^]$', flags).test('a')).toBe(true);
    expect(detectQuantifiedAmbiguity('[^]|a', flags).verdict).toBe('ambiguous');
    expect(compileUserRegex('(?:[^]|a)+$', flags).ok).toBe(false);
  });

  it('retains epsilon when an empty class is optional', () => {
    // biome-ignore lint/correctness/noEmptyCharacterClassInRegex: an optional empty set must match epsilon.
    expect(/^(?:[]?)$/.test('')).toBe(true);
    expect(detectQuantifiedAmbiguity('[]?').verdict).toBe('ambiguous');
  });

  it('keeps escaped closing brackets literal', () => {
    expect(/^[\]]$/.test(']')).toBe(true);
    expect(detectQuantifiedAmbiguity(String.raw`[\]]|a`).verdict).toBe('unambiguous');
    expect(compileUserRegex(String.raw`(?:[\]]|a)+$`).ok).toBe(true);
    expect(detectQuantifiedAmbiguity(String.raw`[\]a]|a`).verdict).toBe('ambiguous');
    expect(compileUserRegex(String.raw`(?:[\]a]|a)+$`).ok).toBe(false);
  });

  it('sees a multi-token branch through [^] in the static ambiguity layer', () => {
    // `[^]x` is two tokens: "any character" then "x". The class closes at
    // the first unescaped `]`, so `[^]` is the complement — the GLOB rule
    // (a first-position `]` is a literal member) does not apply to a regex.
    const sets = fixedTokenSets('[^]x', false, false);
    expect(sets).toHaveLength(2);
    expect(sets?.[0]).toEqual([[0, 0x10ffff]]);
    expect(sets?.[1]).toEqual([[120, 120]]);
  });

  it('rejects an exponentially-backtracking alternation built on [^]', () => {
    // The backreference puts the group content outside the ADR-004 semantic
    // layer's subset, so only the static layer can see that `[^]x` and `ax`
    // match the same text. V8 then explores ~4x more work for every two
    // characters added to the subject.
    const pattern = '(a)(?:[^]x|ax|\\1)+$';
    expect(new RegExp(pattern).test('aaxaxb')).toBe(false);
    expect(compileUserRegex(pattern).ok).toBe(false);
  });

  it('keeps disjoint multi-token branches accepted', () => {
    expect(compileUserRegex('(?:[^]xy|ab)+$').ok).toBe(true);
    expect(compileUserRegex('(?:[]x|ax)+$').ok).toBe(true);
  });
});
