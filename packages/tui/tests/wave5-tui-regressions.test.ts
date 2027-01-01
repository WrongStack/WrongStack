import { describe, expect, it } from 'vitest';
import { wrappedRows } from '../src/layout-engine.js';
import { sparkbar } from '../src/memory-slash-render.js';
import { reduceFleetState } from '../src/reducers/fleet.js';

describe('Wave 5 TUI regressions (F1009, F1010, F1020)', () => {
  it('F1009: reduceFleetState guards prototype keys on state.fleet lookups', () => {
    const initial = { fleet: {}, fleetCost: 0 } as never;
    expect(() =>
      reduceFleetState(initial, {
        type: 'fleetSpawn',
        id: '__proto__',
        provider: 'p',
        model: 'm',
      } as never),
    ).not.toThrow();
    const afterTool = reduceFleetState(initial, {
      type: 'fleetTool',
      id: 'toString',
      name: 'bash',
      ok: true,
    } as never);
    expect(afterTool).toBe(initial);
  });

  it('F1010: wrappedRows handles NaN width and negative maxRows safely', () => {
    expect(wrappedRows('hello', Number.NaN)).toBeGreaterThanOrEqual(1);
    expect(wrappedRows('hello', 80, -5)).toBeGreaterThanOrEqual(1);
  });

  it('F1020: sparkbar caps at 10 blocks, returns empty for <= 0, and never throws on Infinity', () => {
    expect(sparkbar(25, 10)).toHaveLength(10);
    expect(sparkbar(-5, 10)).toBe('');
    expect(sparkbar(Number.POSITIVE_INFINITY, 10)).toBe('');
  });
});
