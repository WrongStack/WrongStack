import { describe, expect, it } from 'vitest';
import { mapCompatibleModel } from '../src/auto-discover-model-map.js';
import { decodeKiroHeaders } from '../src/kiro/event-stream.js';
import {
  getTrustedProviderPreset,
  isTrustedProviderId,
  resolvePresetForAlias,
} from '../src/trusted-presets.js';

describe('Wave 6 providers regressions (F1041, F1042, F1043)', () => {
  it('F1041: trusted-presets rejects Object.prototype keys', () => {
    expect(isTrustedProviderId('toString')).toBe(false);
    expect(getTrustedProviderPreset('constructor')).toBeUndefined();
    expect(resolvePresetForAlias('valueOf')).toBeUndefined();
  });

  it('F1042: decodeKiroHeaders preserves __proto__ header as own property', () => {
    const res = decodeKiroHeaders(
      Uint8Array.from([9, ...Buffer.from('__proto__'), 7, 0, 3, ...Buffer.from('val')]),
    );
    expect(Object.hasOwn(res, '__proto__')).toBe(true);
    expect(Object.getOwnPropertyDescriptor(res, '__proto__')?.value).toBe('val');
  });

  it('F1043: mapCompatibleModel omits fractional (0, 1) token limits instead of flooring to 0', () => {
    const out = mapCompatibleModel({
      id: 'test-model',
      context_length: 0.5,
      max_output_tokens: 0.9,
    } as never);
    expect(out).toBeDefined();
    expect(out?.limit).toBeUndefined();
  });
});
