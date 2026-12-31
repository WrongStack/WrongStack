import { expect, it } from 'vitest';
import { buildConsolidationPrompt } from '../src/consolidation/distill.js';
import { boundedText } from '../src/middleware/tool-call-memory-trace.js';

it('buildConsolidationPrompt preserves UTF-16 at the 1500-unit boundary (F4252)', async () => {
  const render = async (x: string) =>
    JSON.parse(
      buildConsolidationPrompt({
        key: 'a',
        members: [{ text: x, id: 'a', anchors: [], createdAt: '2026-01-01' }],
      } as never).split('Records (JSON):\n')[1]!,
    )[0].text;
  const prefix = 'a'.repeat(1499);
  const result = await render(prefix + '🚀' + 'z'.repeat(32));
  expect(result).toContain(prefix);
  expect(result).not.toMatch(/[\uD800-\uDFFF]/u);
  expect(result).not.toContain('�');
});
it('boundedText preserves UTF-16 at the 79-unit boundary (F4253)', async () => {
  const render = async (x: string) => boundedText(x, 80);
  const prefix = 'a'.repeat(78);
  const result = await render(prefix + '🚀' + 'z'.repeat(32));
  expect(result).toContain(prefix);
  expect(result).not.toMatch(/[\uD800-\uDFFF]/u);
  expect(result).not.toContain('�');
});
