// @vitest-environment jsdom

import '@testing-library/jest-dom/vitest';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SecurityView } from '../src/features/security/security-view';
import { useHqStore } from '../src/hq/data/store';
import type { AuthStatus } from '../src/hq/views/settings/shared';

vi.mock('qrcode', () => ({
  default: { toDataURL: async () => 'data:image/png;base64,fixture' },
}));

const fetchHq = vi.fn<(path: string, init?: RequestInit) => Promise<Response>>();

beforeEach(() => {
  useHqStore.setState(useHqStore.getInitialState(), true);
  fetchHq.mockReset();
  vi.stubGlobal('fetch', fetchHq);
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('Security', () => {
  it('keeps the one-time recovery codes visible after the server enables two-factor sign-in', async () => {
    const status: AuthStatus = { tokenMode: true, passwordMode: true, loggedIn: true };
    const codes = ['fixture-code-1', 'fixture-code-2'];
    fetchHq.mockImplementation(async (path) => {
      switch (path) {
        case '/api/auth/status':
          return Response.json(status);
        case '/api/auth/sessions':
          return Response.json({ sessions: [] });
        case '/api/auth/audit':
          return Response.json({ entries: [] });
        case '/api/auth/totp/setup':
          return Response.json({ secret: 'FIXTURESECRET', uri: 'otpauth://totp/Fixture' });
        case '/api/auth/totp/enable':
          status.totpEnabled = true;
          status.recoveryCodesRemaining = codes.length;
          return Response.json({ enabled: true, recoveryCodes: codes });
        default:
          throw new Error(`Unexpected HQ request ${path}`);
      }
    });

    const view = render(<SecurityView />);
    fireEvent.click(await screen.findByRole('button', { name: 'Start 2FA enrollment' }));
    expect(await screen.findByText('FIXTURESECRET')).toBeVisible();
    expect(await screen.findByRole('img', { name: /Scan this QR code/ })).toBeVisible();
    const code = screen.getByRole('textbox', { name: 'Verification code' });
    const enable = screen.getByRole('button', { name: 'Confirm and enable 2FA' });
    fireEvent.change(code, { target: { value: '12x34' } });
    expect(enable).toBeDisabled();
    fireEvent.change(code, { target: { value: '123456' } });

    await act(async () => {
      fireEvent.click(enable);
    });

    expect(fetchHq.mock.calls).toContainEqual([
      '/api/auth/totp/enable',
      expect.objectContaining({ method: 'POST', body: JSON.stringify({ code: '123456' }) }),
    ]);
    for (const recoveryCode of codes) {
      expect(screen.getByText(recoveryCode)).toBeVisible();
    }
    expect(screen.getByRole('button', { name: "I've saved my recovery codes" })).toBeEnabled();
    expect(screen.queryByRole('button', { name: 'Disable 2FA' })).toBeNull();

    view.unmount();
    render(<SecurityView />);
    expect(await screen.findByRole('button', { name: 'Disable 2FA' })).toBeVisible();
    expect(screen.queryByText(codes[0]!)).toBeNull();
  });

  it('shows the server wait on a rate-limited password change and refreshes after a successful retry', async () => {
    const status: AuthStatus = { tokenMode: true, passwordMode: true, loggedIn: true };
    let attempts = 0;
    fetchHq.mockImplementation(async (path, init) => {
      if (path === '/api/auth/status') return Response.json(status);
      if (path === '/api/auth/sessions') return Response.json({ sessions: [] });
      if (path === '/api/auth/audit') return Response.json({ entries: [] });
      if (path === '/api/auth/password' && init?.method === 'POST') {
        if (++attempts === 1) {
          return Response.json(
            { error: 'Rate limited' },
            {
              status: 429,
              headers: { 'Retry-After': '12' },
            },
          );
        }
        return Response.json({ ok: true });
      }
      throw new Error(`Unexpected HQ request ${path}`);
    });

    render(<SecurityView />);
    const form = await screen.findByRole('region', { name: 'Change the password' });
    const save = within(form).getByRole('button', { name: 'Change password' });
    const current = within(form).getByLabelText('Current password');
    const next = within(form).getByLabelText('New password');
    const again = within(form).getByLabelText('New password again');
    fireEvent.change(current, { target: { value: 'fixture-current-password' } });
    fireEvent.change(next, { target: { value: 'fixture-new-password' } });
    fireEvent.change(again, { target: { value: 'fixture-mismatch' } });
    expect(save).toBeDisabled();
    fireEvent.change(again, { target: { value: 'fixture-new-password' } });
    fireEvent.click(save);

    expect(await within(form).findByRole('alert')).toHaveTextContent('Try again in 12 seconds.');
    expect(save).toBeEnabled();
    expect(next).toHaveValue('fixture-new-password');
    await act(async () => {
      fireEvent.click(save);
    });

    expect(within(form).getByText(/Password changed/)).toBeVisible();
    expect(current).toHaveValue('');
    expect(next).toHaveValue('');
    expect(again).toHaveValue('');
    expect(fetchHq.mock.calls.filter(([path]) => path === '/api/auth/status')).toHaveLength(2);
  });

  it('keeps the disable form open when the server rejects the password', async () => {
    const status: AuthStatus = {
      tokenMode: true,
      passwordMode: true,
      loggedIn: true,
      totpEnabled: true,
    };
    fetchHq.mockImplementation(async (path) => {
      if (path === '/api/auth/status') return Response.json(status);
      if (path === '/api/auth/sessions') return Response.json({ sessions: [] });
      if (path === '/api/auth/audit') return Response.json({ entries: [] });
      if (path === '/api/auth/totp/disable') {
        return Response.json(
          {
            error: { code: 'BAD_PASSWORD', message: 'Current password is incorrect.' },
          },
          { status: 401 },
        );
      }
      throw new Error(`Unexpected HQ request ${path}`);
    });

    render(<SecurityView />);
    const section = await screen.findByRole('region', { name: 'Two-factor sign-in is on' });
    fireEvent.click(within(section).getByRole('button', { name: 'Disable 2FA' }));
    expect(within(section).getByRole('button', { name: 'Confirm disable' })).toBeDisabled();
    fireEvent.click(within(section).getByRole('button', { name: 'Cancel' }));
    expect(fetchHq.mock.calls.some(([path]) => path === '/api/auth/totp/disable')).toBe(false);

    fireEvent.click(within(section).getByRole('button', { name: 'Disable 2FA' }));
    fireEvent.change(within(section).getByLabelText('Current password'), {
      target: { value: 'fixture-password' },
    });
    fireEvent.click(within(section).getByRole('button', { name: 'Confirm disable' }));

    expect(await within(section).findByRole('alert')).toHaveTextContent(
      'Current password is incorrect.',
    );
    expect(within(section).getByRole('button', { name: 'Confirm disable' })).toBeEnabled();
    expect(useHqStore.getState().authRequired).toBe(false);
    expect(fetchHq.mock.calls).toContainEqual([
      '/api/auth/totp/disable',
      expect.objectContaining({
        method: 'POST',
        body: JSON.stringify({ password: 'fixture-password' }),
      }),
    ]);
  });
});

describe('Signed-in browsers', () => {
  const route = '/api/auth/sessions';
  const current = {
    id: 'current-browser',
    shortId: 'current',
    kind: 'password',
    current: true,
    ageMinutes: 144,
    idleMinutes: 20,
  };
  const recent = {
    id: 'recent/browser',
    shortId: 'recent',
    kind: 'password',
    ageMinutes: 20,
    idleMinutes: 0,
  };
  const old = {
    id: 'older-browser',
    shortId: 'older',
    kind: 'password',
    ageMinutes: 4320,
    idleMinutes: 22,
  };

  function mockSessions(
    read: () => Response,
    write: (path: string) => Response = (path) => {
      throw new Error(`Unexpected HQ write ${path}`);
    },
  ): void {
    fetchHq.mockImplementation(async (path, init) => {
      if (init?.method === 'DELETE') return write(path);
      if (path === '/api/auth/status') {
        return Response.json({ tokenMode: true, passwordMode: true, loggedIn: true });
      }
      if (path === '/api/auth/audit') return Response.json({ entries: [] });
      if (path === route) return read();
      throw new Error(`Unexpected HQ request ${path}`);
    });
  }

  it('sorts the current browser first and refreshes the list after revoking just one other browser', async () => {
    const revokePath = `${route}/recent%2Fbrowser`;
    let rows = [old, recent, current];
    let attempts = 0;
    mockSessions(
      () => Response.json({ sessions: rows }),
      (path) => {
        expect(path).toBe(revokePath);
        if (++attempts === 1) return Response.json({ error: 'Try again' }, { status: 503 });
        rows = [old, current];
        return Response.json({ revoked: recent.id });
      },
    );

    render(<SecurityView />);
    const section = within(await screen.findByRole('region', { name: 'Signed-in browsers' }));
    const items = await section.findAllByRole('listitem');
    expect(items).toHaveLength(3);
    expect(items[0]).toHaveTextContent('This browser');
    expect(items[0]).toHaveTextContent('started 2 h ago');
    expect(items[1]).toHaveTextContent('Browser recent');
    expect(items[1]).toHaveTextContent('active now');
    expect(items[2]).toHaveTextContent('Browser older');
    expect(items[2]).toHaveTextContent('started 3 days ago');

    fireEvent.click(within(items[1]!).getByRole('button', { name: 'Revoke' }));
    const prompt = within(section.getByRole('alert'));
    expect(
      prompt.getByText('Browser recent will be signed out at its next request.'),
    ).toBeVisible();
    fireEvent.click(prompt.getByRole('button', { name: 'Cancel' }));
    expect(fetchHq.mock.calls.some(([, init]) => init?.method === 'DELETE')).toBe(false);
    fireEvent.click(within(items[1]!).getByRole('button', { name: 'Revoke' }));
    const retryPrompt = within(section.getByRole('alert'));
    const revoke = retryPrompt.getByRole('button', { name: 'Revoke' });
    fireEvent.click(revoke);
    expect(await section.findByText('Try again')).toBeVisible();
    expect(revoke).toBeEnabled();
    expect(section.getByText('Browser recent')).toBeVisible();
    await act(async () => fireEvent.click(revoke));

    expect(section.queryByText('Browser recent')).toBeNull();
    expect(section.getByText('This browser')).toBeVisible();
    expect(section.getByText('Browser older')).toBeVisible();
    expect(section.queryByText('Try again')).toBeNull();
    expect(
      fetchHq.mock.calls.filter(([, init]) => init?.method === 'DELETE').map(([path]) => path),
    ).toEqual([revokePath, revokePath]);
  });

  it('warns about signing out this browser and confirms signing out every browser separately', async () => {
    mockSessions(
      () => Response.json({ sessions: [current, old] }),
      (path) => {
        expect(path).toBe(route);
        return Response.json({ error: 'Could not sign out browsers' }, { status: 503 });
      },
    );
    render(<SecurityView />);
    const section = within(await screen.findByRole('region', { name: 'Signed-in browsers' }));
    fireEvent.click(await section.findByRole('button', { name: 'Sign out' }));
    const own = within(section.getByRole('alert'));
    expect(
      own.getByText('This is the browser you are using: it will be signed out.'),
    ).toBeVisible();
    expect(own.getByRole('button', { name: 'Sign me out' })).toBeVisible();
    fireEvent.click(own.getByRole('button', { name: 'Cancel' }));
    fireEvent.click(section.getByRole('button', { name: 'Sign out everywhere…' }));
    const all = within(section.getByRole('alert'));
    expect(all.getByText(/^Every browser is signed out, this one included/)).toBeVisible();
    expect(fetchHq.mock.calls.some(([, init]) => init?.method === 'DELETE')).toBe(false);
    fireEvent.click(all.getByRole('button', { name: 'Sign out everywhere' }));
    expect(await section.findByText('Could not sign out browsers')).toBeVisible();
    expect(section.getByText('This browser')).toBeVisible();
    expect(section.getByText('Browser older')).toBeVisible();
    expect(fetchHq.mock.calls.filter(([, init]) => init?.method === 'DELETE')).toHaveLength(1);
  });

  it('shows a session loading failure without offering a revoke action', async () => {
    mockSessions(() => Response.json({ error: 'Session list unavailable' }, { status: 503 }));
    render(<SecurityView />);
    const section = within(await screen.findByRole('region', { name: 'Signed-in browsers' }));
    expect(await section.findByText('Session list unavailable')).toBeVisible();
    expect(section.queryByRole('button')).toBeNull();
  });
});
