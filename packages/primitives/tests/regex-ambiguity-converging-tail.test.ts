import { describe, expect, it } from 'vitest';
import { detectQuantifiedAmbiguity } from '../src/regex-ambiguity.js';
import { compileUserRegex } from '../src/regex-guard.js';

describe('parseAmbiguity divergence propagation across converging trailing states (F3167)', () => {
  it('detects ambiguity when diverged branches converge onto a shared trailing state', () => {
    expect(detectQuantifiedAmbiguity('xa?a?y').verdict).toBe('ambiguous');
    expect(detectQuantifiedAmbiguity('a(b|b)c').verdict).toBe('ambiguous');
    expect(detectQuantifiedAmbiguity('abc').verdict).toBe('unambiguous');
  });

  it('blocks quantified patterns with converging ambiguous bodies in compileUserRegex', () => {
    expect(compileUserRegex('(xa?a?y)+$').ok).toBe(false);
    expect(compileUserRegex('(a(b|b)c)+$').ok).toBe(false);
    expect(compileUserRegex('^(foo|bar)+$').ok).toBe(true);
  });
});
