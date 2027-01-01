import { describe, expect, it } from 'vitest';
import { hslHex } from '../src/appearance.js';
import { brainMessage } from '../src/brain-message.js';
import { functionKeyTarget } from '../src/desktop-shortcuts.js';

describe('Wave 15E desktop-v2 regressions (F1288-F1290)', () => {
  it('F1288: functionKeyTarget returns undefined for prototype keys instead of throwing', () => {
    expect(functionKeyTarget('toString')).toBeUndefined();
    expect(functionKeyTarget('constructor')).toBeUndefined();
  });

  it('F1289: brainMessage returns null for prototype-key events', () => {
    expect(brainMessage({ event: 'toString', requestId: 'r1' })).toBeNull();
  });

  it('F1290: hslHex handles negative hues and leading whitespace cleanly', () => {
    expect(hslHex('-120 100% 50%')).toBe('#0000ff');
    expect(hslHex(' 240 100% 50%')).toBe('#0000ff');
  });
});
