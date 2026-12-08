// @vitest-environment jsdom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, it, vi } from 'vitest';
import type { EngineCommand } from '../src/engine-operations';
import { ProviderOAuth } from '../src/ProviderOAuth';

vi.mock('../src/desktop-i18n', () => {
  const t = (key: string) => key;
  return { useDesktopText: () => ({ t }) };
});

it.each(['resolves', 'rejects'] as const)(
  'keeps the active catalog when a previous request %s later',
  async (previousResult) => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    const container = document.createElement('div');
    document.body.append(container);
    const root = createRoot(container);
    const oldCatalog = Promise.withResolvers<Record<string, unknown>>();
    const currentCatalog = Promise.withResolvers<Record<string, unknown>>();
    const oldCommand: EngineCommand = (type) =>
      type === 'auth.oauth.list' ? oldCatalog.promise : Promise.resolve({ providers: [] });
    const currentCommand: EngineCommand = vi.fn((type: string) =>
      type === 'auth.oauth.list' ? currentCatalog.promise : Promise.resolve({ providers: [] }),
    );
    const send = async () => {};
    const render = (command: EngineCommand) =>
      act(() => root.render(<ProviderOAuth command={command} send={send} status={undefined} />));
    const selected = () => container.querySelector('select')?.value;
    const catalog = (id: string) => ({ providers: [{ id, label: id, providerId: id }] });

    try {
      await render(oldCommand);
      await render(currentCommand);
      await act(async () => currentCatalog.resolve(catalog('current')));
      expect(selected()).toBe('current');

      await act(async () => {
        if (previousResult === 'resolves') oldCatalog.resolve(catalog('old'));
        else oldCatalog.reject(new Error('old engine failed'));
      });
      expect(selected()).toBe('current');
      expect(container.textContent).not.toContain('old engine failed');

      await render(currentCommand);
      expect(currentCommand).toHaveBeenCalledTimes(2);
      expect(selected()).toBe('current');
    } finally {
      await act(() => root.unmount());
      container.remove();
      vi.unstubAllGlobals();
    }
  },
);
