import { describe, expect, it } from 'vitest';
import { decodeSessionIdStrict, isSafePathSegment } from '../src/utils/path-segment.js';

describe('isSafePathSegment Windows reserved device name whitespace guard (F2290)', () => {
  it('rejects Windows reserved names with trailing whitespace', () => {
    expect(isSafePathSegment('CON ')).toBe(false);
    expect(isSafePathSegment('NUL.txt ')).toBe(false);
    expect(isSafePathSegment('valid-id')).toBe(true);
  });

  it('rejects Windows reserved names with mixed trailing spaces and periods', () => {
    expect(decodeSessionIdStrict('CON%20%2E')).toBeNull();
    expect(isSafePathSegment('COM1 . ')).toBe(false);
    expect(isSafePathSegment('valid-id')).toBe(true);
  });
});
