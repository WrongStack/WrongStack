// @vitest-environment jsdom

import '@testing-library/jest-dom/vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TokenGate } from '../src/hq/components/hq/token-gate';
import { clearHqToken, resolveHqToken } from '../src/hq/data/auth/index';
import { useHqStore } from '../src/hq/data/store';

const fetchHq = vi.fn<(path: string, init?: RequestInit) => Promise<Response>>();

beforeEach(() => {
  clearHqToken();
  useHqStore.setState(useHqStore.getInitialState(), true);
  fetchHq.mockReset();
  vi.stubGlobal('fetch', fetchHq);
});

afterEach(() => {
  cleanup();
  clearHqToken();
  vi.unstubAllGlobals();
});

describe('TokenGate', () => {
  it('submits one request for repeated Enter and stores a replacement token only after success', async () => {
    let finishFirst!: (response: Response) => void;
    const first = new Promise<Response>((resolve) => {
      finishFirst = resolve;
    });
    const upgrade = vi
      .fn<() => Promise<Response>>()
      .mockReturnValueOnce(first)
      .mockResolvedValueOnce(Response.json({ loggedIn: true }));
    fetchHq.mockImplementation(async (path) => {
      if (path === '/api/auth/status') {
        return Response.json({ tokenMode: true, passwordMode: true, loggedIn: false });
      }
      if (path === '/api/auth/upgrade') return upgrade();
      throw new Error(`Unexpected HQ request ${path}`);
    });
    const authenticated = vi.fn();
    await act(async () => {
      render(<TokenGate hadToken onAuthenticated={authenticated} />);
    });
    expect(screen.getByRole('tab', { name: 'Browser token' })).toHaveAttribute(
      'aria-selected',
      'true',
    );
    const input = screen.getByLabelText('Browser token', { selector: 'input' });
    expect(input).toHaveFocus();
    expect(screen.getByRole('button', { name: 'Connect' })).toBeDisabled();
    fireEvent.change(input, { target: { value: 'fixture-rejected' } });
    act(() => {
      fireEvent.keyDown(input, { key: 'Enter' });
      fireEvent.keyDown(input, { key: 'Enter' });
    });
    expect(upgrade).toHaveBeenCalledOnce();
    expect(screen.getByRole('button', { name: 'Connecting…' })).toBeDisabled();

    await act(async () => {
      finishFirst(Response.json({ error: 'Token expired' }, { status: 401 }));
    });
    expect(screen.getByRole('alert')).toHaveTextContent('Token expired');
    expect(resolveHqToken()).toBeNull();
    expect(authenticated).not.toHaveBeenCalled();

    fireEvent.change(input, { target: { value: 'https://hq.invalid/?token=fixture-replacement' } });
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Connect' }));
    });
    expect(authenticated).toHaveBeenCalledOnce();
    expect(resolveHqToken()).toBe('fixture-replacement');
    expect(screen.queryByRole('alert')).toBeNull();
    expect(fetchHq.mock.calls.filter(([path]) => path === '/api/auth/upgrade')).toEqual([
      [
        '/api/auth/upgrade',
        expect.objectContaining({
          method: 'POST',
          headers: { Authorization: 'Bearer fixture-rejected' },
        }),
      ],
      [
        '/api/auth/upgrade',
        expect.objectContaining({
          method: 'POST',
          headers: { Authorization: 'Bearer fixture-replacement' },
        }),
      ],
    ]);
  });

  it.each([
    { surface: 'desktop', passwordOnly: false, path: '/api/login' },
    { surface: 'mobile', passwordOnly: true, path: '/api/mobile/login' },
  ])(
    'routes $surface password, authenticator and recovery requests to the matching endpoints',
    async ({ passwordOnly, path }) => {
      const login = vi
        .fn<() => Promise<Response>>()
        .mockResolvedValueOnce(
          Response.json({ error: { message: 'Incorrect password' } }, { status: 401 }),
        )
        .mockResolvedValueOnce(Response.json({ loggedIn: false, totpRequired: true }));
      const verify = vi
        .fn<() => Promise<Response>>()
        .mockResolvedValueOnce(Response.json({ error: 'Code expired' }, { status: 401 }))
        .mockResolvedValueOnce(
          Response.json({ error: 'Recovery code already used' }, { status: 401 }),
        );
      fetchHq.mockImplementation(async (request) => {
        if (request === '/api/auth/status') {
          return Response.json({ tokenMode: true, passwordMode: true, loggedIn: false });
        }
        if (request === path) return login();
        if (request === `${path}/verify`) return verify();
        throw new Error(`Unexpected HQ request ${request}`);
      });

      await act(async () => {
        render(<TokenGate hadToken={false} passwordOnly={passwordOnly} />);
      });
      const password = screen.getByLabelText('Password', { selector: 'input' });
      expect(password).toHaveFocus();
      const tokenTab = screen.queryByRole('tab', { name: 'Browser token' });
      if (passwordOnly) expect(tokenTab).toBeNull();
      else
        expect(screen.getByRole('tab', { name: 'Password' })).toHaveAttribute(
          'aria-selected',
          'true',
        );

      fireEvent.change(password, { target: { value: 'fixture-wrong-password' } });
      await act(async () => {
        fireEvent.keyDown(password, { key: 'Enter' });
      });
      expect(screen.getByRole('alert')).toHaveTextContent('Incorrect password');
      fireEvent.change(password, { target: { value: 'fixture-correct-password' } });
      await act(async () => {
        fireEvent.click(screen.getByRole('button', { name: 'Log in' }));
      });
      const code = screen.getByRole('textbox', { name: 'Authenticator code' });
      expect(code).toHaveFocus();
      expect(screen.getByRole('button', { name: 'Verify' })).toBeDisabled();

      fireEvent.change(code, { target: { value: '12 34 56' } });
      await act(async () => {
        fireEvent.keyDown(code, { key: 'Enter' });
      });
      expect(screen.getByRole('alert')).toHaveTextContent('Code expired');
      fireEvent.change(code, { target: { value: '  fixture-recovery  ' } });
      await act(async () => {
        fireEvent.click(screen.getByRole('button', { name: 'Verify' }));
      });
      expect(screen.getByRole('alert')).toHaveTextContent('Recovery code already used');
      expect(
        fetchHq.mock.calls
          .filter(([, init]) => init?.method === 'POST')
          .map(([route, init]) => [route, JSON.parse(String(init?.body))]),
      ).toEqual([
        [path, { password: 'fixture-wrong-password' }],
        [path, { password: 'fixture-correct-password' }],
        [`${path}/verify`, { code: '123456' }],
        [`${path}/verify`, { recoveryCode: 'fixture-recovery' }],
      ]);

      fireEvent.click(screen.getByRole('button', { name: /Back to password/ }));
      expect(screen.getByLabelText('Password', { selector: 'input' })).toHaveFocus();
      expect(screen.queryByRole('textbox', { name: 'Authenticator code' })).toBeNull();
      expect(screen.queryByRole('alert')).toBeNull();
      expect(resolveHqToken()).toBeNull();
    },
  );

  it('reports an unavailable auth status before displaying any login controls', async () => {
    fetchHq.mockResolvedValueOnce(Response.json({ error: 'Offline' }, { status: 503 }));
    render(<TokenGate hadToken={false} />);
    expect(screen.getByText('Checking auth mode…')).toBeVisible();
    expect(await screen.findByRole('alert')).toHaveTextContent('Could not load HQ auth status.');
    expect(screen.queryByLabelText('Password')).toBeNull();
    expect(screen.queryByLabelText('Browser token')).toBeNull();
    expect(fetchHq.mock.calls.map(([path]) => path)).toEqual(['/api/auth/status']);
  });
});
