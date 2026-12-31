import { expect, it } from 'vitest';
import { nearestMatchHint } from '../src/_edit-match.js';
import { createSessionRenameTool } from '../src/management/session-rename.js';

it('nearestMatchHint preserves UTF-16 at the 120-unit boundary (F4283)', async () => {
  const render = async (x: string) => nearestMatchHint(x, x)!.snippet;
  const prefix = 'a'.repeat(119);
  const result = await render(prefix + '🚀' + 'z'.repeat(32));
  expect(result).toContain(prefix);
  expect(result).not.toMatch(/[\uD800-\uDFFF]/u);
  expect(result).not.toContain('�');
});
it('normalizeSessionName preserves UTF-16 at the 119-unit boundary (F4284)', async () => {
  const render = async (x: string) =>
    String(
      await createSessionRenameTool({ rename: async () => {} }).execute(
        { name: x },
        {
          eventSessionId: () => 'a',
        } as never,
        { signal: new AbortController().signal },
      ),
    );
  const prefix = 'a'.repeat(118);
  const result = await render(prefix + '🚀' + 'z'.repeat(32));
  expect(result).toContain(prefix);
  expect(result).not.toMatch(/[\uD800-\uDFFF]/u);
  expect(result).not.toContain('�');
});
