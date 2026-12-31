import { expect, it } from 'vitest';
import { formatForFileResponse } from '../src/slash-commands/memory-formatters.js';

it('previewText preserves UTF-16 at the 139-unit boundary (F4268)', async () => {
  const render = async (x: string) =>
    formatForFileResponse('f', {
      symbolMatches: [],
      relatedMatches: [],
      primaryMatches: [{ memory: { text: x, id: 'm' }, matchStrength: 1 }],
    } as never);
  const prefix = 'a'.repeat(138);
  const result = await render(prefix + '🚀' + 'z'.repeat(32));
  expect(result).toContain(prefix);
  expect(result).not.toMatch(/[\uD800-\uDFFF]/u);
  expect(result).not.toContain('�');
});
