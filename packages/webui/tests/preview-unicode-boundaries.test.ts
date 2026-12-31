import { expect, it } from 'vitest';
import { promptPreview } from '../src/components/ChatView/prompt-rail.js';

it('promptPreview preserves UTF-16 at the 79-unit boundary (F4266)', async () => {
  const render = async (x: string) => promptPreview(x, 80);
  const prefix = 'a'.repeat(78);
  const result = await render(prefix + '🚀' + 'z'.repeat(32));
  expect(result).toContain(prefix);
  expect(result).not.toMatch(/[\uD800-\uDFFF]/u);
  expect(result).not.toContain('�');
});
