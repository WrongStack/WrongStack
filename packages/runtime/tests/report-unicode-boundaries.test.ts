import { expect, it } from 'vitest';
import { parseAdrMarkdown } from '../src/portable-commands/adr-docs-import.js';

it('parseAdrMarkdown preserves UTF-16 at the 200-unit boundary (F4281)', async () => {
  const render = async (x: string) =>
    parseAdrMarkdown('# ' + x + '\n\n## Context\nContext\n\n## Decision\nDecision\n', 'a.md')
      .proposal!.title;
  const prefix = 'a'.repeat(199);
  const result = await render(prefix + '🚀' + 'z'.repeat(32));
  expect(result).toContain(prefix);
  expect(result).not.toMatch(/[\uD800-\uDFFF]/u);
  expect(result).not.toContain('�');
});
