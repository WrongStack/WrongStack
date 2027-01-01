import { describe, expect, it } from 'vitest';
import { launcherSkipReadings, unwrapKillCommandHead } from '../src/bash-kill-detect.js';
import { validateArgs } from '../src/exec-arg-validation.js';
import { validateJsonSchema } from '../src/json-schema.js';
import { getToolIcon } from '../src/tool-icons.js';

describe('Wave 6 tools regressions (F1038, F1039, F1040, F1044)', () => {
  it('F1038: validateArgs guards Object.prototype command names', () => {
    expect(validateArgs('toString', ['foo'])).toBeNull();
    expect(validateArgs('constructor', ['-x'])).toBeNull();
  });

  it('F1039: bash-kill-detect does not treat Object.prototype keys as launchers', () => {
    expect(unwrapKillCommandHead('constructor -f kill 1234')).toBe('constructor -f kill 1234');
    expect(launcherSkipReadings('constructor kill 1234')).toEqual([]);
  });

  it('F1040: validateJsonSchema rejects NaN/Infinity for numeric bounds and const/enum null', () => {
    expect(validateJsonSchema(Number.NaN, { type: 'number', minimum: 1, maximum: 10 }).valid).toBe(
      false,
    );
    expect(validateJsonSchema(Number.NaN, { const: null }).valid).toBe(false);
    expect(validateJsonSchema(Number.POSITIVE_INFINITY, { enum: [null] }).valid).toBe(false);
  });

  it('F1044: getToolIcon falls back cleanly for Object.prototype names', () => {
    expect(getToolIcon('constructor')).toBe('fallback');
    expect(getToolIcon('__proto__')).toBe('fallback');
  });
});
