import { expect, it } from 'vitest';
import { parseProviderErrorBody } from '../src/error-parse.js';

it('parseProviderErrorBody preserves UTF-16 at the 2000-unit boundary (F4251)', async () => {
  const render = async (x: string) => parseProviderErrorBody(x).raw!;
  const prefix = 'a'.repeat(1999);
  const result = await render(prefix + '🚀' + 'z'.repeat(32));
  expect(result).toContain(prefix);
  expect(result).not.toMatch(/[\uD800-\uDFFF]/u);
  expect(result).not.toContain('�');
});
