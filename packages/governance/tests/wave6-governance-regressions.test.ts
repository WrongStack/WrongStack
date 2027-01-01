import { describe, expect, it } from 'vitest';
import { jsonValue } from '../src/protocol-decode-validation.js';

describe('Wave 6 governance regressions (F1031)', () => {
  it('F1031: plainRecord returns undefined on oversized objects so jsonValue does not traverse children', () => {
    const obj = Object.fromEntries(Array.from({ length: 1001 }, (_, i) => [`k${i}`, Number.NaN]));
    const issues: Array<{ code: string }> = [];
    jsonValue(obj, '$', issues as never);
    expect(issues).toHaveLength(1);
    expect(issues[0]?.code).toBe('resource_limit');
  });
});
