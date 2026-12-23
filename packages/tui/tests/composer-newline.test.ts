// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { createTestState } from './helpers/create-test-state.js';
import { key, makeHandler } from './helpers/key-handler-fixture.js';

const enter = async (
  buffer: string,
  modifiers: Parameters<typeof key>[0] = {},
  { cursor = buffer.length, bashMode = false } = {},
) => {
  const h = makeHandler(createTestState({ buffer, cursor, bashMode }), { buffer, cursor });
  await h.handler('', key({ return: true, ...modifiers }));
  return h;
};

describe('a new line in the composer', () => {
  // Most terminals send the same byte for Enter and Shift+Enter, and Alt+Enter
  // as ESC + Enter. Without a second way the only result was a half message.
  it.each([{ shift: true }, { meta: true }])('comes from Enter with %o', async (modifiers) => {
    const h = await enter('one two', modifiers, { cursor: 3 });
    expect(h.setDraft).toHaveBeenCalledWith('one\n two', 4);
    expect(h.submit).not.toHaveBeenCalled();
  });

  it('replaces a backslash right before Enter', async () => {
    const h = await enter('first line \\');
    expect(h.setDraft).toHaveBeenCalledWith('first line \n', 12);
    expect(h.submit).not.toHaveBeenCalled();
  });

  it.each([
    ['a Windows path', 'open C:\\work\\src\\'],
    ['a network path', 'open \\\\host\\share\\'],
    ['an escaped backslash', 'keep this \\\\'],
    ['a slash command', '/cd work\\'],
    ['a shell command', '!dir work\\'],
  ])('leaves %s alone and sends it', async (_name, draft) => {
    const h = await enter(draft);
    expect(h.submit).toHaveBeenCalledWith(draft);
    expect(h.setDraft).not.toHaveBeenCalled();
  });

  it('leaves a backslash in a shell command to the shell', async () => {
    const h = await enter('dir work\\', {}, { bashMode: true });
    expect(h.submit).toHaveBeenCalledWith('!dir work\\');
  });
});
