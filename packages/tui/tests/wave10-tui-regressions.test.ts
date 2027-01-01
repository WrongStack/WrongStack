import { describe, expect, it } from 'vitest';
import { layoutStripChips } from '../src/background-strip-model.js';
import { computeImageCellBox } from '../src/graphics/image-codec.js';
import { EntryHeightCache } from '../src/height-cache.js';
import { deleteTokenBackward, inputIndexAtRowCol } from '../src/input-tokens.js';
import { pruneToolInput } from '../src/reducers/helpers.js';
import { sumSidebarTwinRowCount } from '../src/sidebar-sizing.js';
import { frameRule, frameRuleParts, padDisplayEnd } from '../src/terminal-width.js';
import { mixHexColors, softColorWithTheme } from '../src/theme-utils.js';

describe('Wave 10 TUI regressions (F1115-F1124)', () => {
  it('F1115 & F1116: inputIndexAtRowCol guards NaN/fractional row and deleteTokenBackward clamps cursor', () => {
    expect(() => inputIndexAtRowCol('> ', 'hello', 10, Number.NaN, 0)).not.toThrow();
    expect(() => inputIndexAtRowCol('> ', 'hello', 10, 0.5, 0)).not.toThrow();
    expect(deleteTokenBackward('hi [VIBE]', 20)).toEqual({ buffer: 'hi ', cursor: 3 });
    expect(deleteTokenBackward('[VIBE]abc', -3)).toBeNull();
  });

  it('F1117 & F1118: softColorWithTheme guards Object.prototype keys and mixHexColors guards NaN weight', () => {
    const theme = { primary: '#112233' } as never;
    expect(softColorWithTheme('toString', theme)).toBe('toString');
    expect(softColorWithTheme('__proto__', theme)).toBe('__proto__');
    expect(mixHexColors('#ffffff', '#000000', Number.NaN)).toMatch(/^#[0-9a-f]{6}$/i);
  });

  it('F1119: padDisplayEnd, frameRule, and frameRuleParts do not throw on Infinity width', () => {
    expect(() => padDisplayEnd('hi', Number.POSITIVE_INFINITY)).not.toThrow();
    expect(() => frameRule(Number.POSITIVE_INFINITY, 'title')).not.toThrow();
    expect(() => frameRuleParts(Number.POSITIVE_INFINITY, 'title', 0)).not.toThrow();
  });

  it('F1120 & F1121: pruneToolInput preserves __proto__ safely and sumSidebarTwinRowCount ignores unknown/proto ids', () => {
    const pruned = pruneToolInput(JSON.parse('{"__proto__":{"polluted":true},"a":1}')) as Record<
      string,
      unknown
    >;
    expect(Object.hasOwn(pruned, '__proto__')).toBe(true);
    expect(Object.getPrototypeOf(pruned)).toBe(Object.prototype);
    expect(pruned.polluted).toBeUndefined();
    expect(sumSidebarTwinRowCount(['toString' as never, 'unknown' as never])).toBe(0);
  });

  it('F1122, F1123, F1124: EntryHeightCache sync([]), computeImageCellBox NaN, and layoutStripChips selected clamp', () => {
    const cache = new EntryHeightCache();
    cache.sync([]);
    expect(() => cache.record(99, 5)).toThrow(RangeError);
    cache.sync([1, 2, 3], 3);
    expect(cache.accumulatedHeight(1.5)).toBe(3);

    const box = computeImageCellBox(Number.NaN, 100, 40, 10);
    expect(Number.isFinite(box.cols) && Number.isFinite(box.rows)).toBe(true);

    const items = [
      { id: '1', kind: 'shell', label: 'build', startedAt: 0 },
      { id: '2', kind: 'agent', label: 'test', startedAt: 0 },
    ] as never[];
    expect(layoutStripChips(items, 5, 80, 1000, '⠋').chips.some((c) => c.selected)).toBe(true);
  });
});
