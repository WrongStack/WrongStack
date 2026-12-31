import { expect, it } from 'vitest';
import { parseGrepOutput } from '../src/tribunal/blast-radius.js';

it('parseGrepOutput preserves UTF-16 at the 160-unit boundary (F4230)', async () => {
  const render = async (x: string) => parseGrepOutput('a.ts:1:' + x, '')[0]!.text;
  const prefix = 'a'.repeat(159);
  const result = await render(prefix + '🚀' + 'z'.repeat(32));
  expect(result).toContain(prefix);
  expect(result).not.toMatch(/[\uD800-\uDFFF]/u);
  expect(result).not.toContain('�');
});
