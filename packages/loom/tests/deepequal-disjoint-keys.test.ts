import { describe, expect, it } from 'vitest';
import { evaluateSource } from '../src/expr/eval.js';
import { deepEqual } from '../src/expr/functions.js';
import { validateJsonSchema } from '../src/schema/json-schema.js';

describe('deepEqual own-property check for objects (F3145)', () => {
  it('does not treat objects with disjoint keys as equal when a key maps to null/undefined', () => {
    expect(deepEqual({ error: null }, { approved: true })).toBe(false);
    expect(deepEqual({ approved: true }, { error: null })).toBe(false);
    expect(deepEqual({ a: undefined }, { b: null })).toBe(false);
    expect(deepEqual({ toString: Object.prototype.toString }, { other: 1 })).toBe(false);
  });

  it('still treats objects with the same own keys and null/undefined values as equal', () => {
    expect(deepEqual({ error: null }, { error: null })).toBe(true);
    expect(deepEqual({ error: null }, { error: undefined })).toBe(true);
    expect(deepEqual({ error: null, ok: true }, { ok: true, error: null })).toBe(true);
  });

  it('prevents expression guard and JSON Schema const/enum bypasses', () => {
    expect(evaluateSource('a == b', { a: { error: null }, b: { status: 'failed' } })).toBe(false);
    expect(
      evaluateSource('contains(list, x)', { list: [{ error: null }], x: { status: 'failed' } }),
    ).toBe(false);
    expect(
      validateJsonSchema({ unexpected: 'data' }, { const: { error: null } }).length,
    ).toBeGreaterThan(0);
    expect(
      validateJsonSchema({ unexpected: 'data' }, { enum: [{ error: null }, { ok: true }] }).length,
    ).toBeGreaterThan(0);
    expect(validateJsonSchema({ error: null }, { const: { error: null } })).toEqual([]);
  });
});
