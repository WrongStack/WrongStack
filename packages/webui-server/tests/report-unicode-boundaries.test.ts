import { expect, it } from 'vitest';
import { projectSessionTranscript } from '../src/server/session-transcript.js';

it('projectBlock preserves UTF-16 at the 200-unit boundary (F4287)', async () => {
  const render = async (x: string) =>
    (
      projectSessionTranscript(
        [
          {
            role: 'assistant',
            content: [{ type: 'tool_use', name: x, id: 't', input: {} }],
          } as never,
        ],
        {},
      ) as unknown as { messages: { blocks: { name: string }[] }[] }
    ).messages[0]!.blocks[0]!.name;
  const prefix = 'a'.repeat(199);
  const result = await render(prefix + '🚀' + 'z'.repeat(32));
  expect(result).toContain(prefix);
  expect(result).not.toMatch(/[\uD800-\uDFFF]/u);
  expect(result).not.toContain('�');
});
