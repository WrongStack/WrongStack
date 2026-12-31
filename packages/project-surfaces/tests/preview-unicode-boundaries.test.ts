import { expect, it } from 'vitest';
import { shortModelName } from '../src/office/AgentOfficeView/model.js';

it('shortModelName preserves UTF-16 at the 21-unit boundary (F4250)', async () => {
  const render = async (x: string) => shortModelName(x);
  const prefix = 'a'.repeat(20);
  const result = await render(prefix + '🚀' + 'z'.repeat(32));
  expect(result).toContain(prefix);
  expect(result).not.toMatch(/[\uD800-\uDFFF]/u);
  expect(result).not.toContain('�');
});
