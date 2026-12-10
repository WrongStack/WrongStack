import { describe, expect, it } from 'vitest';
import { parseCharClass } from '../src/regex-character-sets.js';

const inSet = (set: readonly (readonly [number, number])[], cp: number): boolean =>
  set.some(([lo, hi]) => cp >= lo && cp <= hi);

describe('parseCharClass never models characters the engine refuses', () => {
  // A `-` after a class escape is a literal in ECMAScript Annex B, not a range
  // operator: `[\s-\x41-b]` is { \s, '-', A, b } in the engine, but the parser
  // used to read `\x41-b` as [A-b] and claimed the whole uppercase range.
  it('does not range an atom that follows a class escape and a dash', () => {
    const src = '[\\s-\\x41-b]';
    const model = parseCharClass(src, false);
    if (model === null) return; // not modellable is the sound answer
    const re = new RegExp(`^(?:${src})$`);
    const offenders: string[] = [];
    for (let cp = 0; cp < 0x10000; cp++) {
      if (inSet(model, cp) && !re.test(String.fromCharCode(cp)))
        offenders.push(`U+${cp.toString(16)}`);
    }
    expect(offenders).toEqual([]);
  });

  it('control: a plain range is still modeled exactly', () => {
    expect(parseCharClass('[a-c]', false)).toEqual([[0x61, 0x63]]);
    expect(parseCharClass('[\\d]', false)).toEqual([[0x30, 0x39]]);
  });
});
