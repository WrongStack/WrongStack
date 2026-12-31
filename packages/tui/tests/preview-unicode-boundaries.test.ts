import { expect, it } from 'vitest';
import { formatSuggestionLabel } from '../src/components/status-bar-helpers.js';
import { formatSubagentCompletionText } from '../src/hooks/subagent-history-format.js';
import {
  renderLegacyCompactList,
  renderLegacyEntry,
  renderSageEntries,
} from '../src/memory-slash-render.js';

it('formatSuggestionLabel preserves UTF-16 at the 28-unit boundary (F4255)', async () => {
  const render = async (x: string) => formatSuggestionLabel(x);
  const prefix = 'a'.repeat(27);
  const result = await render(prefix + '🚀' + 'z'.repeat(32));
  expect(result).toContain(prefix);
  expect(result).not.toMatch(/[\uD800-\uDFFF]/u);
  expect(result).not.toContain('�');
});
it('formatSubagentCompletionText preserves UTF-16 at the 71-unit boundary (F4256)', async () => {
  const render = async (x: string) =>
    formatSubagentCompletionText({
      status: 'failed',
      iterations: 1,
      toolCalls: 1,
      durationMs: 0,
      error: { message: x },
    });
  const prefix = 'a'.repeat(70);
  const result = await render(prefix + '🚀' + 'z'.repeat(32));
  expect(result).toContain(prefix);
  expect(result).not.toMatch(/[\uD800-\uDFFF]/u);
  expect(result).not.toContain('�');
});
it('renderSageEntries preserves UTF-16 at the 60-unit boundary (F4257)', async () => {
  const render = async (x: string) =>
    renderSageEntries(
      [{ text: x, tags: [], id: 'a', kind: 'note', status: 'active' } as never],
      true,
      0,
    ).join('\n');
  const prefix = 'a'.repeat(59);
  const result = await render(prefix + '🚀' + 'z'.repeat(32));
  expect(result).toContain(prefix);
  expect(result).not.toMatch(/[\uD800-\uDFFF]/u);
  expect(result).not.toContain('�');
});
it('renderSageEntries preserves UTF-16 at the 98-unit boundary (F4257)', async () => {
  const render = async (x: string) =>
    renderSageEntries(
      [
        {
          text: x,
          tags: [],
          id: 'a',
          kind: 'note',
          status: 'active',
          anchors: [],
          createdAt: '2026-01-01',
        } as never,
      ],
      false,
      0,
    ).join('\n');
  const prefix = 'a'.repeat(97);
  const result = await render(prefix + '🚀' + 'z'.repeat(32));
  expect(result).toContain(prefix);
  expect(result).not.toMatch(/[\uD800-\uDFFF]/u);
  expect(result).not.toContain('�');
});
it('renderLegacyEntry preserves UTF-16 at the 98-unit boundary (F4258)', async () => {
  const render = async (x: string) => renderLegacyEntry({ text: x, ts: '2026-01-01' } as never, 0);
  const prefix = 'a'.repeat(97);
  const result = await render(prefix + '🚀' + 'z'.repeat(32));
  expect(result).toContain(prefix);
  expect(result).not.toMatch(/[\uD800-\uDFFF]/u);
  expect(result).not.toContain('�');
});
it('renderLegacyCompactList preserves UTF-16 at the 60-unit boundary (F4259)', async () => {
  const render = async (x: string) =>
    renderLegacyCompactList([{ text: x, ts: '2026-01-01' } as never]).join('\n');
  const prefix = 'a'.repeat(59);
  const result = await render(prefix + '🚀' + 'z'.repeat(32));
  expect(result).toContain(prefix);
  expect(result).not.toMatch(/[\uD800-\uDFFF]/u);
  expect(result).not.toContain('�');
});
