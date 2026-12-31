import { expect, it } from 'vitest';
import { applyMemoryInjectorRun } from '../src/memory-context-monitor.js';
import { restoreRewoundPrompt } from '../src/rewind-prompt.js';

it('capMemoryDetailText preserves UTF-16 at the 299-unit boundary (F4285)', async () => {
  const render = async (x: string) =>
    applyMemoryInjectorRun(
      (await import('../src/memory-context-monitor.js')).emptyMemoryContextMonitor(),
      { at: '2026-01-01', injected: [{ id: 'a', text: x }] },
    ).memories['a']!.text;
  const prefix = 'a'.repeat(298);
  const result = await render(prefix + '🚀' + 'z'.repeat(32));
  expect(result).toContain(prefix);
  expect(result).not.toMatch(/[\uD800-\uDFFF]/u);
  expect(result).not.toContain('�');
});
it('restoreRewoundPrompt preserves UTF-16 at the 200-unit boundary (F4286)', async () => {
  const render = async (x: string) => {
    let value = '';
    restoreRewoundPrompt(
      (action) => {
        if (action.type === 'addEntry') value = (action.entry as { text: string }).text;
      },
      'draft',
      x,
    );
    return value;
  };
  const prefix = 'a'.repeat(199);
  const result = await render(prefix + '🚀' + 'z'.repeat(32));
  expect(result).toContain(prefix);
  expect(result).not.toMatch(/[\uD800-\uDFFF]/u);
  expect(result).not.toContain('�');
});
