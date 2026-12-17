// @vitest-environment jsdom
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, it, vi } from 'vitest';
import { openExternal } from '../src/platform';
import { SkillLibrary } from '../src/SkillLibrary';

vi.mock('../src/platform', async (original) => ({
  ...(await original<typeof import('../src/platform')>()),
  openExternal: vi.fn(async () => {}),
}));

it.each([
  ['project', 'import:/local/review', 1],
  ['project', 'github:invalid', 0],
  ['project', 'github:example/..', 0],
  ['project', '', 0],
  ['user', 'github:example/repo', 0],
  ['foreign', '', 0],
  ['bundled', '', 0],
] as const)(
  'shows only supported project controls for %s / %s',
  async (source, sourceUrl, controls) => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    const host = document.createElement('div');
    const root = createRoot(host);
    const skill = {
      name: 'sample',
      source,
      sourceUrl,
      originTool: source === 'foreign' ? 'cursor' : undefined,
      path: '/sample/SKILL.md',
    };
    const command = vi.fn(async (type: string) => {
      if (type === 'prefs.get') return {};
      if (type === 'skills.list') return { enabled: true, skills: [skill] };
      if (type === 'skills.content') return { ...skill, body: '# Preview' };
      throw new Error(type);
    });
    try {
      await act(async () =>
        root.render(
          createElement(SkillLibrary, { command, scope: 'project', projectId: 'fixture' }),
        ),
      );
      const row = host.querySelector<HTMLButtonElement>('.skill-catalog-list button');
      if (!row) throw new Error('Missing catalog entry');
      await act(async () => row.click());
      const actions = host.querySelectorAll('.skill-install-controls button');
      expect(actions).toHaveLength(controls);
      if (controls) expect(actions[0]?.textContent).toMatch(/uninstall/i);
      if (source === 'foreign') expect(row.textContent).toMatch(/cursor/i);
      if (sourceUrl.startsWith('import:')) expect(host.textContent).toContain(sourceUrl);
      if (source === 'project')
        expect(host.querySelector('.skill-evidence section:first-child button')).toBeNull();
    } finally {
      await act(async () => root.unmount());
      vi.unstubAllGlobals();
    }
  },
);

it.each(['project', 'profile'] as const)(
  'checks a %s skill without applying until the next action',
  async (scope) => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    const host = document.createElement('div');
    const root = createRoot(host);
    const global = scope === 'profile';
    const name = 'preview-example';
    const source = global ? 'user' : 'project';
    const skill = { name, source, path: '/fixture/SKILL.md', sourceUrl: 'github:example/repo' };
    const command = vi.fn(async (type: string, _payload: Record<string, unknown>) => {
      switch (type) {
        case 'prefs.get':
          return {};
        case 'skills.list':
          return {
            enabled: true,
            skills: global ? [{ ...skill, source: 'project', path: '/project/SKILL.md' }] : [skill],
            shadowed: global ? [skill] : [],
          };
        case 'skills.content':
          return { ...skill, body: '# Preview' };
        case 'skills.checkUpdates':
          return { available: [{ name, scope: source }] };
        case 'skills.update':
          return { updated: [{ name }] };
        default:
          throw new Error(type);
      }
    });
    try {
      await act(async () =>
        root.render(createElement(SkillLibrary, { command, scope, projectId: 'fixture' })),
      );
      const rows = Array.from(
        host.querySelectorAll<HTMLButtonElement>('.skill-catalog-list button'),
      ).filter((b) => b.textContent?.includes(name));
      expect(rows).toHaveLength(global ? 2 : 1);
      const row = rows.at(-1);
      if (!row) throw new Error('Missing installed skill row');
      await act(async () => row.click());
      const action = () => {
        const button = host.querySelector<HTMLButtonElement>('.skill-install-controls button');
        if (!button) throw new Error('Missing update control: ' + host.textContent);
        return button;
      };
      expect(command.mock.calls.find(([type]) => type === 'skills.content')?.[1]).toEqual({
        name,
        source,
        path: skill.path,
      });
      const repository = host.querySelector<HTMLButtonElement>(
        '.skill-evidence section:first-child button',
      );
      if (!repository) throw new Error('Missing repository link');
      vi.mocked(openExternal).mockClear();
      await act(async () => repository.click());
      expect(openExternal).toHaveBeenCalledWith('https://github.com/example/repo');
      const check = action().textContent;
      const skillCalls = () => command.mock.calls.filter(([type]) => type.startsWith('skills.'));
      await act(async () => action().click());
      expect(skillCalls().map(([type]) => type)).toEqual([
        'skills.list',
        'skills.content',
        'skills.checkUpdates',
      ]);
      expect(skillCalls().at(-1)?.[1]).toEqual({ name, global });
      expect(action().textContent).not.toBe(check);
      await act(async () => action().click());
      expect(
        skillCalls()
          .slice(3)
          .map(([type]) => type),
      ).toEqual(['skills.update', 'skills.list', 'skills.content']);
      expect(skillCalls()[3]?.[1]).toEqual({ name, global });
      expect(action().textContent).toBe(check);
    } finally {
      await act(async () => root.unmount());
      vi.unstubAllGlobals();
    }
  },
);
