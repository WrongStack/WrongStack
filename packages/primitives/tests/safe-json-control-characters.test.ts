import { describe, expect, it } from 'vitest';
import { sanitizeJsonString } from '../src/safe-json.js';

describe('literal control characters after backslashes', () => {
  it.each(['\n', '\r\n', '\t', '\u0000', '\u001f'])(
    'preserves a backslash before %j',
    (control) => {
      const code = `a\\${control}b`;
      expect(sanitizeJsonString(`{"code":"${code}"}`)).toBe(JSON.stringify({ code }));
    },
  );

  it('keeps already escaped backslashes and newlines intact', () => {
    const expected = JSON.stringify({ code: 'a\\\nb' });
    expect(sanitizeJsonString('{"code":"a\\\\\nb"}')).toBe(expected);
    expect(sanitizeJsonString(expected)).toBe(expected);
  });
});
