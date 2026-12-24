// @vitest-environment jsdom
import type { AutomationJobInput } from '@wrongstack/webui-protocol';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, it, vi } from 'vitest';
import { AutomationConfiguration } from '../src/AutomationConfiguration';

vi.mock('../src/desktop-i18n', () => ({ useDesktopText: () => ({ t: (key: string) => key }) }));

it('lets events by people without repository access start runs only when chosen', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  const update = vi.fn();
  const github = {
    repository: 'owner/repo',
    events: ['issues.opened'],
    secretEnv: 'SECRET',
    filters: { excludeBots: true },
  };
  const host = document.createElement('div');
  document.body.append(host);
  const root = createRoot(host);
  try {
    await act(async () =>
      root.render(
        <AutomationConfiguration
          draft={{ github } as unknown as AutomationJobInput}
          update={update}
          onEditEnvironment={() => {}}
        />,
      ),
    );
    const box = host.querySelector<HTMLInputElement>('[aria-label="autoConfig.anyAuthorLabel"]');
    expect(box?.checked).toBe(false);
    await act(async () => box?.click());
    expect(update).toHaveBeenLastCalledWith('github', {
      ...github,
      filters: { excludeBots: true, anyAuthor: true },
    });
  } finally {
    await act(async () => root.unmount());
    host.remove();
    vi.unstubAllGlobals();
  }
});
