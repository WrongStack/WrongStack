import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { OAuthLoginSection } from '@/components/SettingsPanel/OAuthLoginSection';
import type { WrongStackWebSocketClient } from '@/lib/ws-client';
import type { WSServerMessage } from '@/types';

vi.mock('@/i18n', () => {
  const t = (key: string) => key;
  return { useAppTranslation: () => ({ t }), i18n: { t } };
});
afterEach(cleanup);

it('keeps an alias draft while another sign-in completes', () => {
  const handlers = new Map<string, (message: WSServerMessage) => void>();
  const startOAuth = vi.fn(
    (_kind: string, _provider: string | undefined, _attempt: string) => true,
  );
  const ws = {
    on: (type: string, handler: (message: WSServerMessage) => void) => {
      handlers.set(type, handler);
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
        providers: ['first', 'second'].map((id) => ({
          id,
          providerId: id,
          label: id,
          interactionTypes: ['browser' as const],
        })),
      },
    }),
  );
  fireEvent.click(screen.getAllByRole('button', { name: 'settings:oauth.signIn' })[0]!);
  const firstAttempt = startOAuth.mock.calls[0]![2];
  fireEvent.click(screen.getByRole('button', { name: 'settings:oauth.newAccount' }));
  fireEvent.change(screen.getByRole('textbox'), { target: { value: 'second-custom' } });
  expect(screen.getByDisplayValue('second-custom')).toBeTruthy();
  const receive = (attemptId: string) => {
    act(() =>
      handlers.get('auth.oauth.status')?.({
        type: 'auth.oauth.status',
        payload: { kind: 'first', phase: 'success', providerId: 'first', attemptId },
      }),
    );
  };
  receive('stale-attempt');
  expect(screen.getByDisplayValue('second-custom')).toBeTruthy();
  receive(firstAttempt);
  const actual = (screen.queryByRole('textbox') as HTMLInputElement | null)?.value;
  expect(actual).toBe('second-custom');
  fireEvent.keyDown(screen.getByRole('textbox'), { key: 'Enter' });
  expect(startOAuth.mock.calls[1]?.slice(0, 2)).toEqual(['second', 'second-custom']);
  expect(screen.queryByRole('textbox')).toBeNull();
});
