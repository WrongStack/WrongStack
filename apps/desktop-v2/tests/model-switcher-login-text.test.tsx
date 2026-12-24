// @vitest-environment jsdom
import { act, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, expect, it, vi } from 'vitest';
import { emptyEngineState } from '../src/engine-state';
import { ModelQuickSwitcher } from '../src/ModelQuickSwitcher';
import { surfaceI18n } from '../src/surface-i18n';

const command = vi.hoisted(() => vi.fn());
vi.mock('../src/useEngine', () => ({
  useProfileEngine: () => ({ command, state: { connected: true, hydrating: false, results: {} } }),
}));
vi.mock('../src/RuntimeGate', () => ({
  RuntimeGate: ({ children }: { children: ReactNode }) => children,
}));
vi.mock('../src/ProviderMark', () => ({ ProviderMark: () => null }));

afterEach(async () => {
  await surfaceI18n.changeLanguage('en');
  vi.unstubAllGlobals();
});

it('says in the display language that an agent needs a login', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  await surfaceI18n.changeLanguage('tr');
  command.mockImplementation(async (type: string) =>
    type === 'provider.models'
      ? {
          models: [
            {
              id: 'copilot',
              name: 'Copilot',
              authStatus: 'unauthenticated',
              loginCommand: 'copilot login',
            },
          ],
        }
      : type === 'prefs.get'
        ? { favoriteModels: [], disabledProviders: [], disabledModels: [] }
        : { providers: [{ id: 'acp', hostServed: true }] },
  );
  const host = document.createElement('div');
  document.body.append(host);
  const root = createRoot(host);
  try {
    await act(async () =>
      root.render(
        <ModelQuickSwitcher
          session={emptyEngineState}
          onSessionPick={() => {}}
          onAllModels={() => {}}
          onSettings={() => {}}
        />,
      ),
    );
    await vi.waitFor(() => expect(host.textContent).toContain('Giriş gerekli · copilot login'));
  } finally {
    await act(async () => root.unmount());
    host.remove();
  }
});
