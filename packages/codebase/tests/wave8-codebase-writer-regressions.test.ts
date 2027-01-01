import { describe, expect, it } from 'vitest';
import { normalizeConceptRelation } from '../src/writer-concepts.js';
import { ladderChunkSizes } from '../src/writer-helpers.js';

describe('Wave 8 Codebase regressions (F1095, F1096)', () => {
  it('F1095: ladderChunkSizes handles Infinity and fractional totals cleanly', () => {
    expect(ladderChunkSizes(Number.POSITIVE_INFINITY, 450)).toEqual([]);
    expect(ladderChunkSizes(1.5, 10)).toEqual([1]);
    expect(ladderChunkSizes(10, 4)).toEqual([4, 4, 2]);
  });

  it('F1096: normalizeConceptRelation returns null for Object.prototype keys', () => {
    expect(normalizeConceptRelation('constructor')).toBeNull();
    expect(normalizeConceptRelation('__proto__')).toBeNull();
  });
});
