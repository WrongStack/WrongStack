import { describe, expect, it } from 'vitest';
import { childLimits, runBudget } from '../src/engine/run-budget.js';
import { resolveInputs } from '../src/engine/scope.js';
import { evaluateSource } from '../src/expr/eval.js';
import { renderDeep } from '../src/expr/template.js';
import { readKanbanConfig } from '../src/triggers/kanban-queue.js';
import { globToRegExp } from '../src/triggers/watch.js';

describe('Wave 8 Loom regressions (F1084-F1092)', () => {
  it('F1084 & F1091: empty/null/missing array index returns undefined and num() returns null', () => {
    expect(evaluateSource('arr[missing]', { arr: ['first', 'second'] })).toBeUndefined();
    expect(evaluateSource('str[null]', { str: 'abc' })).toBeUndefined();
    expect(evaluateSource('num(missing)', {})).toBeNull();
    expect(evaluateSource('num("")', {})).toBeNull();
  });

  it('F1085: resolveInputs rejects prototype-named unknown keys and Infinity numbers', () => {
    const basePipe = { id: 'p1', name: 'p1', entry: 'n1', nodes: {}, inputs: {} } as never;
    expect(() => resolveInputs(basePipe, { toString: 'unexpected' })).toThrow();
    expect(() =>
      resolveInputs(
        {
          id: 'p1',
          name: 'p1',
          entry: 'n1',
          nodes: {},
          inputs: { rate: { type: 'number' } },
        } as never,
        { rate: 'Infinity' },
      ),
    ).toThrow();
  });

  it('F1087 & F1088: renderDeep and merge() define __proto__ as own property without mutating prototype', () => {
    const rendered = renderDeep(JSON.parse('{"__proto__":{"isAdmin":true},"a":"{{ x }}"}'), {
      x: 1,
    }) as Record<string, unknown>;
    expect(Object.hasOwn(rendered, '__proto__')).toBe(true);
    expect(Object.getPrototypeOf(rendered)).toBe(Object.prototype);
    expect(rendered.isAdmin).toBeUndefined();

    const merged = evaluateSource('merge(a, b)', {
      a: {},
      b: JSON.parse('{"__proto__":{"isAdmin":true}}'),
    }) as Record<string, unknown>;
    expect(Object.hasOwn(merged, '__proto__')).toBe(true);
    expect(Object.getPrototypeOf(merged)).toBe(Object.prototype);
    expect(merged.isAdmin).toBeUndefined();
  });

  it('F1089: childLimits rejects fractional items and floors maxWallMs for runBudget', () => {
    expect(() => childLimits({ maxCostUsd: 10 }, 0, 0, 0.5)).toThrow();
    const child = childLimits({ maxWallMs: 1000 }, 0, 10.5, 1);
    expect(runBudget(undefined, child)?.maxWallMs).toBe(989);
  });

  it('F1090 & F1092: readKanbanConfig rejects invalid numbers/array inputs and globToRegExp preserves "/"', () => {
    const bad = readKanbanConfig({
      concurrency: Number.POSITIVE_INFINITY,
      leaseTtlMs: -1000,
      inputs: ['bad'],
    });
    expect(bad.concurrency).toBeUndefined();
    expect(bad.leaseTtlMs).toBeUndefined();
    expect(bad.inputs).toBeUndefined();
    expect(globToRegExp('a**/b').test('ab')).toBe(false);
    expect(globToRegExp('a**/b').test('a1/b')).toBe(true);
  });
});
