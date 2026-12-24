// @vitest-environment jsdom
import { act, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, expect, it, vi } from 'vitest';
import { dispatchComposer } from '../src/composer-model';
import { emptyEngineState } from '../src/engine-state';
import { SessionModelControls } from '../src/SessionModelControls';

const profile = vi.hoisted(() => ({ command: vi.fn(), release: vi.fn() }));
vi.mock('../src/engine-stream', () => ({
  backendStream: () => ({
    subscribe: () => profile.release,
    operations: { request: profile.command },
  }),
}));
vi.mock('../src/useEngine', () => ({
  useProfileEngine: () => ({ command: profile.command, state: { connected: true, results: {} } }),
}));
vi.mock('../src/desktop-i18n', async () => ({
  ...(await vi.importActual<object>('../src/desktop-text')),
  useDesktopText: () => ({ t: (key: string) => key }),
}));
vi.mock('../src/RuntimeGate', () => ({
  RuntimeGate: ({ children }: { children: ReactNode }) => children,
}));
vi.mock('../src/Modal', () => ({ Modal: ({ children }: { children: ReactNode }) => children }));
vi.mock('../src/ui', () => ({
  Popover: ({
    open,
    onOpenChange,
    children,
  }: {
    open: boolean;
    onOpenChange: (value: boolean) => void;
    children: ReactNode;
  }) =>
    open ? (
      children
    ) : (
      <button type="button" className="open" onClick={() => onOpenChange(true)}>
        Open
      </button>
    ),
  PopoverContent: ({ children }: { children: ReactNode }) => children,
  PopoverTrigger: ({ children }: { children: ReactNode }) => children,
}));
vi.mock('../src/ProviderMark', () => ({ ProviderMark: () => null }));
vi.mock('../src/AcpRuntimeSettings', () => ({
  AcpSessionModes: () => null,
  AcpRuntimeSettings: () => null,
}));

const policy = { favoriteModels: [], disabledProviders: [], disabledModels: [] };
const state = {
  ...emptyEngineState,
  sessionId: 'session',
  provider: 'acp',
  model: 'current',
  connected: true,
  hydrating: false,
  needsSetup: false,
  results: { 'session.start': { protocolCapabilities: ['session.prompt-queue'] } },
};
afterEach(() => {
  vi.unstubAllGlobals();
  vi.clearAllMocks();
  localStorage.clear();
});

it.each(['quick', 'full'])(
  'dismisses the %s picker before the policy reply and protects the next send',
  async (picker) => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    profile.command.mockImplementation(async (type: string) => {
      if (type === 'prefs.get') return policy;
      if (type === 'provider.models')
        return { provider: 'acp', models: [{ id: 'next', name: 'Next' }] };
      return { providers: [{ id: 'acp', hostServed: true }] };
    });
    const command = vi.fn(async (_type: string) => ({}));
    const send = vi.fn(async () => {});
    const el = document.createElement('div');
    document.body.append(el);
    const root = createRoot(el);
    const click = async (selector: string) => {
      const button = el.querySelector<HTMLButtonElement>(selector);
      if (!button) throw Error(`Missing ${selector}: ${el.textContent}`);
      await act(async () => button.click());
    };
    try {
      await act(async () =>
        root.render(
          <SessionModelControls state={state} command={command} send={send} onSettings={vi.fn()} />,
        ),
      );
      await click('.open');
      if (picker === 'full') await click('.model-switcher-all');
      let release!: (p: Record<string, unknown>) => void;
      profile.command.mockReturnValueOnce(
        new Promise((resolve) => {
          release = resolve;
        }),
      );
      const selector =
        picker === 'full'
          ? '.composer-model-list button'
          : '.model-switcher-pick:not([aria-current="true"])';
      await click(selector);
      expect(el.querySelector(selector)).toBeNull();
      const delivery = dispatchComposer('draft', 'queue', {
        current: () => state,
        command,
        send,
        waitForIdle: async () => {},
      });
      expect(command).not.toHaveBeenCalled();
      if (picker === 'full') {
        await act(async () => {
          release({ ...policy, disabledModels: ['acp/next'] });
          await expect(delivery).rejects.toThrow('modelPicker.disabled');
        });
        expect(el.querySelector('[role=alert]')?.textContent).toContain('modelPicker.disabled');
        expect(command).not.toHaveBeenCalled();
      } else {
        await act(async () => {
          release(policy);
          await delivery;
        });
        expect(command.mock.calls.map(([op]) => op)).toEqual(['model.switch', 'queue.add']);
      }
      expect(profile.release).toHaveBeenCalledOnce();
    } finally {
      await act(async () => root.unmount());
      el.remove();
    }
  },
);
