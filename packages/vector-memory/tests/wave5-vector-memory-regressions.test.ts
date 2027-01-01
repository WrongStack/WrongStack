import { describe, expect, it } from 'vitest';
import { cloneJsonMetadata, jsonValuesEqual } from '../src/store-values.js';

describe('Wave 5 vector-memory regressions (F1013)', () => {
  it('F1013: jsonValuesEqual and cloneJsonMetadata reject sparse array holes', () => {
    // biome-ignore lint/suspicious/noSparseArray: intentional regression test for sparse holes
    const sparse = [1, , 3];
    expect(jsonValuesEqual(sparse, [1, null, 3])).toBe(false);
    expect(() => cloneJsonMetadata({ arr: sparse })).toThrow();
  });
});
