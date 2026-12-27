import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { OAuthLoginSection } from '@/components/SettingsPanel/OAuthLoginSection';
import type { WrongStackWebSocketClient } from '@/lib/ws-client';
import type { WSServerMessage } from '@/types';

// Minimal i18n stand-in. `i18nOverrides` carries real translations for the
// per-provider guidance keys; anything else falls back to the key so tests can
// match on it. `default` is honored, so a missing key yields '' rather than the
// key itself — which is what the component relies on to pick the registry copy.
const { i18nOverrides, tStub } = vi.hoisted(() => {
  const overrides: Record<string, string> = {};
  return {
    i18nOverrides: overrides,
    tStub: (key: string, opts?: { default?: string }) => overrides[key] ?? opts?.default ?? key,
  };
});

vi.mock('@/i18n', () => ({
  useAppTranslation: () => ({ t: tStub }),
  i18n: { t: tStub },
}));
afterEach(cleanup);
beforeEach(() => {
  for (const key of Object.keys(i18nOverrides)) delete i18nOverrides[key];
});

describe('OAuth account UI', () => {
  it('offers the setup account and advances when its sign-in completes', () => {
    const handlers = new Map<string, (message: WSServerMessage) => void>();
    const startOAuth = vi.fn();
    const onConnected = vi.fn();
    const ws = {
      on: (type: string, handler: (message: WSServerMessage) => void) => {
        handlers.set(type, handler);
        return () => handlers.delete(type);
      },
      listOAuthProviders: vi.fn(),
      startOAuth,
      cancelOAuth: vi.fn(),
    } as unknown as WrongStackWebSocketClient;
    render(<OAuthLoginSection ws={ws} strategyId="chatgpt-api" onConnected={onConnected} />);
    act(() =>
      handlers.get('auth.oauth.providers')?.({
        type: 'auth.oauth.providers',
        payload: {
          providers: [
            {
              id: 'chatgpt-api',
              providerId: 'openai-chatgpt',
              label: 'Continue with ChatGPT',
              interactionTypes: ['browser'],
            },
            {
              id: 'copilot',
              providerId: 'github-copilot',
              label: 'GitHub Copilot',
              interactionTypes: ['device_code'],
            },
          ],
        },
      }),
    );
    expect(screen.queryByText('GitHub Copilot')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'settings:oauth.signIn' }));
    expect(startOAuth).toHaveBeenCalledWith('chatgpt-api', undefined, expect.any(String));
    act(() => {
      const receive = handlers.get('auth.oauth.status');
      receive?.({
        type: 'auth.oauth.status',
        payload: { kind: 'chatgpt-api', phase: 'success', providerId: 'stale', attemptId: 'old' },
      });
      receive?.({
        type: 'auth.oauth.status',
        payload: { kind: 'copilot', phase: 'success', providerId: 'github-copilot' },
      });
      receive?.({
        type: 'auth.oauth.status',
        payload: { kind: 'chatgpt-api', phase: 'success', providerId: 'openai-chatgpt' },
      });
    });
    expect(onConnected).toHaveBeenCalledExactlyOnceWith('openai-chatgpt');
  });

  it('keeps callback drafts separate for browser sign-ins on a remote WebUI', () => {
    const dom = (
      window as unknown as Window & { jsdom: { reconfigure(options: { url: string }): void } }
    ).jsdom;
    const originalUrl = window.location.href;
    dom.reconfigure({ url: 'http://100.64.10.20:3456/' });
    try {
      const handlers = new Map<string, (message: WSServerMessage) => void>();
      const submitOAuthCode = vi.fn();
      const ws = {
        on: (type: string, fn: (message: WSServerMessage) => void) => {
          handlers.set(type, fn);
          return () => handlers.delete(type);
        },
        listOAuthProviders: vi.fn(),
        startOAuth: vi.fn(),
        cancelOAuth: vi.fn(),
        submitOAuthCode,
      } as unknown as WrongStackWebSocketClient;
      render(<OAuthLoginSection ws={ws} />);
      act(() => {
        handlers.get('auth.oauth.providers')?.({
          type: 'auth.oauth.providers',
          payload: {
            providers: [
              {
                id: 'chatgpt-api',
                providerId: 'openai-chatgpt',
                label: 'Continue with ChatGPT',
                interactionTypes: ['browser'],
              },
              {
                id: 'openrouter',
                providerId: 'openrouter',
                label: 'OpenRouter',
                interactionTypes: ['browser'],
              },
            ],
          },
        });
      });
      for (const button of screen.getAllByRole('button', { name: 'settings:oauth.signIn' })) {
        fireEvent.click(button);
      }
      act(() => {
        for (const kind of ['chatgpt-api', 'openrouter']) {
          handlers.get('auth.oauth.status')?.({
            type: 'auth.oauth.status',
            payload: { kind, phase: 'awaiting_browser', bound: true },
          });
        }
      });
      const callback = 'http://127.0.0.1:49152/auth/callback?code=example&state=state';
      const otherCallback = 'http://127.0.0.1:49153/oauth/callback?code=other';
      const [chatgpt, openrouter] = screen.getAllByLabelText('settings:oauth.callbackUrl');
      expect(chatgpt?.getAttribute('type')).toBe('password');
      fireEvent.change(chatgpt!, { target: { value: callback } });
      fireEvent.change(openrouter!, { target: { value: otherCallback } });
      fireEvent.click(screen.getAllByRole('button', { name: 'settings:oauth.submit' })[0]!);
      expect(submitOAuthCode).toHaveBeenCalledWith('chatgpt-api', callback, expect.any(String));
      expect((screen.getByLabelText('settings:oauth.callbackUrl') as HTMLInputElement).value).toBe(
        otherCallback,
      );
    } finally {
      dom.reconfigure({ url: originalUrl });
    }
  });

  it('shows the new registry flows and starts the selected account method', () => {
    const handlers = new Map<string, (message: WSServerMessage) => void>();
    const startOAuth = vi.fn();
    const ws = {
      on: (type: string, fn: (message: WSServerMessage) => void) => {
        handlers.set(type, fn);
        return () => handlers.delete(type);
      },
      listOAuthProviders: vi.fn(),
      startOAuth,
      cancelOAuth: vi.fn(),
    } as unknown as WrongStackWebSocketClient;
    render(<OAuthLoginSection ws={ws} />);
    act(() =>
      handlers.get('auth.oauth.providers')?.({
        type: 'auth.oauth.providers',
        payload: {
          providers: [
            {
              id: 'xai',
              providerId: 'xai',
              label: 'xAI / Grok',
              interactionTypes: ['device_code'],
            },
            {
              id: 'kimi',
              providerId: 'kimi-for-coding',
              label: 'Kimi Code',
              interactionTypes: ['device_code'],
            },
            {
              id: 'meta',
              providerId: 'meta',
              label: 'Meta / Muse',
              interactionTypes: ['device_code'],
            },
            {
              id: 'chatgpt-api',
              providerId: 'openai-chatgpt',
              label: 'Continue with ChatGPT',
              interactionTypes: ['browser'],
            },
          ],
        },
      }),
    );
    expect(screen.getByText('Continue with ChatGPT')).toBeTruthy();
    expect(screen.queryByText('settings:oauth.termsWarning')).toBeNull();
    vi.useFakeTimers();
    try {
      const buttons = screen.getAllByText('settings:oauth.signIn');
      for (const [index, id] of ['xai', 'kimi', 'meta', 'chatgpt-api'].entries()) {
        fireEvent.click(buttons[index]!);
        expect(startOAuth).toHaveBeenLastCalledWith(id, undefined, expect.any(String));
      }
      act(() => vi.advanceTimersByTime(30_000));
      expect(screen.getAllByText('settings:provider.operationTimeout')).toHaveLength(4);
      expect(screen.getAllByText('settings:oauth.signIn')).toHaveLength(4);
    } finally {
      vi.useRealTimers();
    }
  });
  it('groups arbitrary aliases by provider metadata and cancels sign-in on unmount', () => {
    const handlers = new Map<string, (message: WSServerMessage) => void>();
    const startOAuth = vi.fn();
    const cancelOAuth = vi.fn();
    const ws = {
      on: (type: string, fn: (message: WSServerMessage) => void) => {
        handlers.set(type, fn);
        return () => handlers.delete(type);
      },
      listOAuthProviders: vi.fn(),
      startOAuth,
      cancelOAuth,
    } as unknown as WrongStackWebSocketClient;
    const ui = render(
      <OAuthLoginSection
        ws={ws}
        savedProviders={[{ id: 'personal-account', type: 'openrouter', hasActiveKey: true }]}
      />,
    );
    act(() =>
      handlers.get('auth.oauth.providers')?.({
        type: 'auth.oauth.providers',
        payload: {
          providers: [
            {
              id: 'openrouter',
              providerId: 'openrouter',
              label: 'OpenRouter',
              aliases: [],
              interactionTypes: ['browser'],
            },
          ],
        },
      }),
    );
    fireEvent.click(screen.getByText('settings:oauth.newAccount'));
    expect(screen.getByDisplayValue('openrouter-2')).toBeTruthy();
    fireEvent.click(screen.getByText('common:action.cancel'));
    fireEvent.click(screen.getByText('settings:oauth.newAccount'));
    fireEvent.keyDown(screen.getByDisplayValue('openrouter-2'), { key: 'Escape' });
    expect(screen.queryByDisplayValue('openrouter-2')).toBeNull();
    expect(startOAuth).not.toHaveBeenCalled();
    const toggle = screen.getByText('settings:oauth.accountCount').closest('button');
    expect(toggle?.getAttribute('aria-expanded')).toBe('false');
    fireEvent.click(screen.getByText('settings:oauth.accountCount'));
    expect(toggle?.getAttribute('aria-expanded')).toBe('true');
    expect(screen.getByText('personal-account')).toBeTruthy();
    fireEvent.click(screen.getByText('settings:oauth.retry'));
    expect(startOAuth).toHaveBeenCalledWith('openrouter', 'personal-account', expect.any(String));
    ui.unmount();
    expect(cancelOAuth).toHaveBeenCalledWith('openrouter', startOAuth.mock.calls[0]?.[2]);
    expect(handlers.size).toBe(0);
  });

  it('renders multi-paragraph strategy notes and omits them when absent', () => {
    const handlers = new Map<string, (message: WSServerMessage) => void>();
    const ws = {
      on: (type: string, fn: (message: WSServerMessage) => void) => {
        handlers.set(type, fn);
        return () => handlers.delete(type);
      },
      listOAuthProviders: vi.fn(),
      startOAuth: vi.fn(),
      cancelOAuth: vi.fn(),
    } as unknown as WrongStackWebSocketClient;
    render(<OAuthLoginSection ws={ws} />);
    const claudeNote =
      'To spend your Claude subscription instead, run OmniRoute as a proxy, sign in with your ' +
      'Claude account on OmniRoute, then add OmniRoute as a provider here.';
    act(() =>
      handlers.get('auth.oauth.providers')?.({
        type: 'auth.oauth.providers',
        payload: {
          providers: [
            {
              id: 'claude',
              providerId: 'anthropic-oauth',
              label: 'Claude',
              description: 'Pro / Max → anthropic-oauth',
              notes: ['This login is for extra usage.', claudeNote],
              aliases: [],
              interactionTypes: ['browser'],
            },
            {
              id: 'openrouter',
              providerId: 'openrouter',
              label: 'OpenRouter',
              aliases: [],
              interactionTypes: ['browser'],
            },
          ],
        },
      }),
    );
    // Each note renders as its own paragraph rather than one truncated line.
    expect(screen.getByText('This login is for extra usage.')).toBeTruthy();
    expect(screen.getByText(claudeNote)).toBeTruthy();
    // A strategy without notes renders no guidance block at all.
    expect(screen.getAllByText('settings:oauth.signIn')).toHaveLength(2);
  });

  it('prefers translated guidance over the registry English fallback', () => {
    const handlers = new Map<string, (message: WSServerMessage) => void>();
    const ws = {
      on: (type: string, fn: (message: WSServerMessage) => void) => {
        handlers.set(type, fn);
        return () => handlers.delete(type);
      },
      listOAuthProviders: vi.fn(),
      startOAuth: vi.fn(),
      cancelOAuth: vi.fn(),
    } as unknown as WrongStackWebSocketClient;
    i18nOverrides['settings:oauth.guidance.claude'] = 'Erster Absatz.\n\nZweiter Absatz.';
    render(<OAuthLoginSection ws={ws} />);
    act(() =>
      handlers.get('auth.oauth.providers')?.({
        type: 'auth.oauth.providers',
        payload: {
          providers: [
            {
              id: 'claude',
              providerId: 'anthropic-oauth',
              label: 'Claude',
              notes: ['registry english fallback'],
              aliases: [],
              interactionTypes: ['browser'],
            },
          ],
        },
      }),
    );
    expect(screen.getByText('Erster Absatz.')).toBeTruthy();
    expect(screen.getByText('Zweiter Absatz.')).toBeTruthy();
    expect(screen.queryByText('registry english fallback')).toBeNull();
  });
});
