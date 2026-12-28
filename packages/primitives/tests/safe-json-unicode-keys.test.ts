import { expect, it } from 'vitest';
import { sanitizeJsonString } from '../src/safe-json.js';

it.each(['café', 'işlem', '名前', '𐐀key', 'a\u200cb'])('quotes identifier %s', (key) => {
  const parsed = sanitizeJsonString(`{${key}: 1}`);
  expect(parsed).not.toBeNull();
  expect(JSON.parse(parsed ?? 'null')).toEqual({ [key]: 1 });
});
