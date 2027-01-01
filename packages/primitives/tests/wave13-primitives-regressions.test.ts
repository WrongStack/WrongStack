import { describe, expect, it } from 'vitest';
import { foldForCompare } from '../src/regex-ambiguity-parser.js';
import { capSubject, MAX_SUBJECT_LEN } from '../src/regex-guard.js';

describe('Wave 13B primitives regressions (F1217-F1218)', () => {
  it('F1217: foldForCompare([]) returns an empty array instead of [undefined]', () => {
    expect(foldForCompare([])).toEqual([]);
  });

  it('F1218: capSubject does not split UTF-16 surrogate pairs at MAX_SUBJECT_LEN', () => {
    const out = capSubject('a'.repeat(MAX_SUBJECT_LEN - 1) + '😀');
    expect(out.isWellFormed()).toBe(true);
    expect(out.length).toBe(MAX_SUBJECT_LEN - 1);
  });
});
