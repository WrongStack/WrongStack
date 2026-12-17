// @vitest-environment jsdom
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, expect, it, vi } from 'vitest';
import { SkillLibrary } from '../src/SkillLibrary';

const skill = {
  name: 'review',
  source: 'project',
  path: '/project/review/SKILL.md',
  sourceUrl: 'github:org/repo',
};
const host = document.createElement('div');
let root: ReturnType<typeof createRoot>;
afterEach(async () => {
  await act(async () => root.unmount());
  vi.unstubAllGlobals();
});
function button(selector: string) {
  const element = host.querySelector<HTMLButtonElement>(selector);
  if (!element) throw new Error('Missing button: ' + selector);
  return element;
}
async function open() {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  root = createRoot(host);
  const disk = { skills: [skill], body: 'Original instructions' };
  const command = vi.fn(async (type: string, _payload: Record<string, unknown>) => {
    if (type === 'prefs.get' || type === 'prefs.set') return {};
    if (type === 'skills.list') return { enabled: true, skills: disk.skills };
    if (type === 'skills.content') return { ...skill, body: disk.body };
    if (type === 'skills.edit') {
      disk.body = String(_payload['body']);
      disk.skills = disk.skills.map((entry) => ({ ...entry, description: 'Revised metadata' }));
      return { success: true };
    }
    throw new Error(type);
  });
  await act(async () =>
    root.render(createElement(SkillLibrary, { command, scope: 'project', projectId: 'fixture' })),
  );
  await act(async () => button('.skill-catalog-list button').click());
  expect(host.textContent).toContain(disk.body);
  const refresh = button('button[aria-label="Refresh skill library"]');
  return { disk, refresh, command };
}

it('rescans and reads the exact open skill again after an external edit', async () => {
  const { disk, refresh, command } = await open();
  disk.body = 'Changed outside the app';
  await act(async () => refresh.click());
  expect(host.textContent).toContain(disk.body);
  expect(command.mock.calls.filter(([kind]) => kind === 'skills.list').at(-1)?.[1]).toMatchObject({
    refresh: true,
  });
  expect(command.mock.calls.filter(([kind]) => kind === 'skills.content').at(-1)?.[1]).toEqual({
    name: skill.name,
    path: skill.path,
    source: skill.source,
  });
});

it.each(['deleted', 'moved', 'shadowed'])(
  'clears stale actions when the selected copy is %s',
  async (change) => {
    const { disk, refresh, command } = await open();
    disk.skills =
      change === 'deleted'
        ? []
        : [
            {
              ...skill,
              path: '/other/review/SKILL.md',
              source: change === 'moved' ? 'project' : 'user',
            },
          ];
    await act(async () => refresh.click());
    expect(host.textContent).not.toContain(disk.body);
    expect(host.querySelector('.skill-install-controls')).toBeNull();
    expect(command.mock.calls.filter(([kind]) => kind === 'skills.content')).toHaveLength(1);
  },
);

it('does not reopen the reader when closed during a pending rescan', async () => {
  const { refresh, command, disk } = await open();
  let release = () => {};
  const pending = new Promise<void>((resolve) => {
    release = resolve;
  });
  command.mockImplementationOnce(async () => {
    await pending;
    return { enabled: true, skills: disk.skills };
  });
  await act(async () => refresh.click());
  await act(async () => button('button[aria-label="Close skill details"]').click());
  await act(async () => release());
  expect(host.textContent).not.toContain(disk.body);
  expect(command.mock.calls.filter(([kind]) => kind === 'skills.content')).toHaveLength(1);
});

async function editDraft() {
  const edit = Array.from(host.querySelectorAll('button')).find((b) =>
    /^edit/i.test(b.textContent?.trim() ?? ''),
  );
  if (!edit) throw new Error('Missing edit control');
  await act(async () => edit.click());
  const editor = host.querySelector('textarea');
  if (!editor) throw new Error('Missing editor');
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')?.set?.call(
      editor,
      'Unsaved text',
    );
    editor.dispatchEvent(new Event('input', { bubbles: true }));
  });
  return editor;
}

it('refreshes the selected metadata after saving without another body request', async () => {
  const { command } = await open();
  await editDraft();
  const save = Array.from(host.querySelectorAll('button')).find(
    (b) => b.textContent?.trim() === 'Save skill',
  );
  if (!save) throw new Error('Missing save control');
  await act(async () => save.click());
  expect(host.querySelector('.skill-reader-description')?.textContent).toBe('Revised metadata');
  expect(command.mock.calls.filter(([kind]) => kind === 'skills.content')).toHaveLength(3);
});

it('does not refresh over an unsaved draft', async () => {
  const { refresh, command } = await open();
  const editor = await editDraft();
  expect(refresh.disabled).toBe(true);
  await act(async () => refresh.click());
  expect(editor.value).toBe('Unsaved text');
  expect(command.mock.calls.filter(([kind]) => kind === 'skills.list')).toHaveLength(1);
});
