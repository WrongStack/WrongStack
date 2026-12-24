// @vitest-environment jsdom

import '@testing-library/jest-dom/vitest';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import type { HqVaultDeviceRecord, HqVaultProfileMeta, HqVaultUploadMeta } from '@wrongstack/hq';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { VaultView } from '../src/features/vault/vault-view';
import { useHqStore } from '../src/hq/data/store';
import type { VaultSignIn, VaultSignInStrategy, VaultStatus } from '../src/hq/data/vault-api';
import { T0 } from './hq/fixtures/hq';

const fetchHq = vi.fn<(path: string, init?: RequestInit) => Promise<Response>>();

const profile: HqVaultProfileMeta = {
  id: 'ops-provider',
  type: 'fixture-provider',
  version: 1,
  activeKey: 'primary',
  createdAt: T0,
  updatedAt: T0,
  deviceIds: ['device-1'],
  keys: [
    {
      id: 'key-1',
      label: 'primary',
      hint: 'a1b2',
      authMethod: 'api_key',
      version: 1,
      createdAt: T0,
      updatedAt: T0,
    },
  ],
};

const device: HqVaultDeviceRecord = {
  id: 'device-1',
  hostname: 'build-box',
  status: 'approved',
  encPublic: 'fixture-enc-public',
  signPublic: 'fixture-sign-public',
  fingerprint: 'fixture-fingerprint',
  enrolledAt: T0,
};

const unlocked = (): VaultStatus => ({
  state: 'unsealed',
  passwordConfigured: true,
  secureChannel: true,
  elevatedUntil: new Date(Date.now() + 600_000).toISOString(),
});

function vaultRead(path: string, status: VaultStatus, saved: HqVaultProfileMeta): Response {
  switch (path) {
    case '/api/vault/status':
      return Response.json(status);
    case '/api/vault/profiles':
      return Response.json({ profiles: [saved] });
    case '/api/vault/devices':
      return Response.json({ devices: [device] });
    case '/api/vault/uploads':
      return Response.json({ uploads: [] });
    case '/api/vault/audit?limit=80':
      return Response.json({ entries: [] });
    default:
      throw new Error(`Unexpected HQ request ${path}`);
  }
}

beforeEach(() => {
  useHqStore.setState(useHqStore.getInitialState(), true);
  fetchHq.mockReset();
  vi.stubGlobal('fetch', fetchHq);
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('Vault lock', () => {
  it('explains why provider management is unavailable before an HQ password is configured', async () => {
    const status: VaultStatus = {
      state: 'unavailable',
      passwordConfigured: false,
      secureChannel: true,
    };
    fetchHq.mockImplementation(async (path) => vaultRead(path, status, profile));
    render(<VaultView />);

    expect(await screen.findByText('Set an HQ password first')).toBeVisible();
    expect(screen.queryByRole('tablist', { name: 'Providers' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Unlock to edit' })).toBeNull();
    expect(fetchHq.mock.calls.map(([path]) => path)).toEqual(['/api/vault/status']);
  });

  it.each([{ totpEnabled: false }, { totpEnabled: true }])(
    'restores write controls after confirmation with two-factor sign-in $totpEnabled',
    async ({ totpEnabled }) => {
      const password = 'fixture-hq-password';
      let status: VaultStatus = {
        state: 'unsealed',
        passwordConfigured: true,
        secureChannel: true,
        totpEnabled,
      };
      let attempts = 0;
      fetchHq.mockImplementation(async (path, init) => {
        if (path === '/api/vault/elevate' && init?.method === 'POST') {
          if (++attempts === 1) {
            return Response.json(
              {
                error: {
                  code: 'INVALID_CREDENTIALS',
                  message: 'Password or authenticator code is wrong.',
                },
              },
              { status: 403 },
            );
          }
          status = { ...unlocked(), totpEnabled };
          return Response.json({ elevatedUntil: status.elevatedUntil });
        }
        return vaultRead(path, status, profile);
      });

      render(<VaultView />);
      const unlock = await screen.findByRole('button', { name: 'Unlock to edit' });
      const card = within(await screen.findByRole('article', { name: profile.id }));
      expect(card.queryByRole('button', { name: 'Edit' })).toBeNull();
      const dialogElement = screen.getByRole('dialog', { hidden: true }) as HTMLDialogElement;
      // jsdom omits these native dialog methods. Keep the actual dialog element and form.
      dialogElement.showModal = () => {
        dialogElement.open = true;
      };
      dialogElement.close = () => {
        dialogElement.open = false;
      };
      fireEvent.click(unlock);
      const dialog = within(screen.getByRole('dialog', { name: 'Unlock provider changes' }));
      fireEvent.click(dialog.getByRole('button', { name: 'Cancel' }));
      expect(dialogElement.open).toBe(false);
      expect(attempts).toBe(0);
      fireEvent.click(unlock);
      const submit = dialog.getByRole('button', { name: 'Unlock for 10 minutes' });
      const input = dialog.getByLabelText('HQ password');
      expect(submit).toBeDisabled();
      fireEvent.change(input, { target: { value: password } });
      if (totpEnabled) {
        const code = dialog.getByLabelText('Authenticator code');
        fireEvent.change(code, { target: { value: '12x34' } });
        expect(code).toHaveValue('1234');
        expect(submit).toBeDisabled();
        fireEvent.change(code, { target: { value: '123456' } });
      } else {
        expect(dialog.queryByLabelText('Authenticator code')).toBeNull();
      }
      expect(submit).toBeEnabled();
      fireEvent.click(submit);
      expect(await dialog.findByRole('alert')).toHaveTextContent(
        'Password or authenticator code is wrong.',
      );
      expect(useHqStore.getState().authRequired).toBe(false);
      expect(card.queryByRole('button', { name: 'Edit' })).toBeNull();
      expect(submit).toBeEnabled();
      fireEvent.click(submit);

      expect(await screen.findByText(/Unlocked · 10 more minutes/)).toBeVisible();
      expect(card.getByRole('button', { name: 'Edit' })).toBeEnabled();
      expect(screen.queryByRole('dialog')).toBeNull();
      const payload = { password, ...(totpEnabled ? { code: '123456' } : {}) };
      expect(
        fetchHq.mock.calls
          .filter(([path, init]) => path === '/api/vault/elevate' && init?.method === 'POST')
          .map(([, init]) => JSON.parse(String(init?.body))),
      ).toEqual([payload, payload]);
    },
  );

  it('unseals after a failed passphrase attempt and still requires separate write confirmation', async () => {
    let status: VaultStatus = { state: 'sealed', passwordConfigured: true, secureChannel: true };
    const passphrase = 'fixture-vault-passphrase';
    const route = '/api/vault/unseal';
    let attempts = 0;
    fetchHq.mockImplementation(async (path, init) => {
      if (path === route && init?.method === 'POST') {
        if (++attempts === 1) {
          return Response.json(
            { error: { code: 'VAULT_WRONG_PASSPHRASE', message: 'Wrong vault passphrase.' } },
            { status: 403 },
          );
        }
        status = { ...status, state: 'unsealed' };
        return Response.json({ state: status.state });
      }
      return vaultRead(path, status, profile);
    });

    render(<VaultView />);
    expect(await screen.findByText('The vault is sealed')).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Unlock to edit' })).toBeNull();
    const unseal = screen.getByRole('button', { name: 'Unseal' });
    expect(unseal).toBeDisabled();
    const input = screen.getByLabelText('Vault passphrase');
    fireEvent.change(input, { target: { value: passphrase } });
    fireEvent.click(unseal);
    expect(await screen.findByRole('alert')).toHaveTextContent('Wrong vault passphrase.');
    expect(unseal).toBeEnabled();
    expect(input).toHaveValue(passphrase);
    fireEvent.click(unseal);

    expect(await screen.findByRole('button', { name: 'Unlock to edit' })).toBeVisible();
    expect(screen.queryByLabelText('Vault passphrase')).toBeNull();
    const card = within(await screen.findByRole('article', { name: profile.id }));
    expect(card.queryByRole('button', { name: 'Edit' })).toBeNull();
    expect(
      fetchHq.mock.calls
        .filter(([, init]) => init?.method === 'POST')
        .map(([path, init]) => [path, JSON.parse(String(init?.body))]),
    ).toEqual([
      [route, { passphrase }],
      [route, { passphrase }],
    ]);
  });
});

describe('Vault subscription sign-in', () => {
  const strategy: VaultSignInStrategy = {
    id: 'chatgpt',
    providerId: profile.type,
    label: 'Fixture subscription',
    description: 'Sign in with a subscription account.',
    interactionTypes: ['browser', 'device_code'],
  };
  const start = '/api/vault/oauth';
  const attemptPath = `${start}/attempt-1`;
  const browserAttempt: VaultSignIn = {
    attemptId: 'attempt-1',
    strategyId: strategy.id,
    providerId: strategy.providerId,
    profileId: profile.id,
    phase: 'awaiting_browser',
    authorizeUrl: 'https://provider.example.test/authorize',
    bound: false,
  };

  async function openSignIn(): Promise<ReturnType<typeof within>> {
    fireEvent.click(await screen.findByRole('tab', { name: 'Sign in' }));
    return within(await screen.findByTestId('vault-signin-card'));
  }

  it('validates aliases and keeps a browser sign-in saved after an earlier poll returns', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    const status = unlocked();
    const pending = { ...browserAttempt, bound: true };
    let resolveStalePoll!: (response: Response) => void;
    const stalePoll = {
      promise: new Promise<Response>((resolve) => {
        resolveStalePoll = resolve;
      }),
      resolve: (response: Response) => resolveStalePoll(response),
    };
    const callback = 'https://callback.example.test/complete?code=fixture-code';
    const expectedStart = { strategyId: strategy.id, profileId: profile.id };
    const saved = { ...profile, keys: [{ ...profile.keys[0]!, hint: 'c3d4' }] };
    let activeProfile = profile;
    let submissions = 0;
    fetchHq.mockImplementation(async (path, init) => {
      if (path === `${start}/strategies`) return Response.json({ strategies: [strategy] });
      if (path === start && init?.method === 'POST') return Response.json(pending);
      if (path === attemptPath) return stalePoll.promise;
      if (path === `${attemptPath}/code` && init?.method === 'POST') {
        if (++submissions === 1) {
          return Response.json({ error: 'Could not exchange code' }, { status: 503 });
        }
        activeProfile = saved;
        return Response.json({
          ...browserAttempt,
          phase: 'success',
          message: 'Subscription saved.',
        });
      }
      return vaultRead(path, status, activeProfile);
    });

    render(<VaultView />);
    const card = await openSignIn();
    expect(card.getByText('Saved: ops-provider')).toBeVisible();
    fireEvent.click(card.getByRole('button', { name: 'Sign in' }));
    const alias = card.getByLabelText('Account name (optional)');
    const submit = card.getByRole('button', { name: 'Sign in to Fixture subscription' });
    fireEvent.change(alias, { target: { value: 'bad alias' } });
    fireEvent.click(submit);
    expect(card.getByRole('alert')).toHaveTextContent('Alias: letters, digits');
    expect(fetchHq.mock.calls.some(([path]) => path === start)).toBe(false);

    fireEvent.click(card.getByRole('button', { name: `Reconnect ${profile.id}` }));
    const link = await card.findByRole('link', {
      name: 'Open the Fixture subscription sign-in page',
    });
    expect(link).toHaveAttribute('href', browserAttempt.authorizeUrl);
    expect(fetchHq).toHaveBeenCalledWith(
      start,
      expect.objectContaining({ method: 'POST', body: JSON.stringify(expectedStart) }),
    );
    const finish = card.getByRole('button', { name: 'Finish sign-in' });
    fireEvent.click(finish);
    expect(submissions).toBe(0);
    const redirect = card.getByLabelText('Redirected address or code');
    await act(async () => vi.advanceTimersByTimeAsync(2000));
    expect(fetchHq.mock.calls.some(([path]) => path === attemptPath)).toBe(true);
    fireEvent.change(redirect, { target: { value: ` ${callback} ` } });
    fireEvent.click(finish);
    expect(await card.findByRole('alert')).toHaveTextContent('Could not exchange code');
    expect(redirect).toHaveValue(` ${callback} `);
    fireEvent.click(finish);

    expect(await card.findByRole('status')).toHaveTextContent('Subscription saved.');
    await act(async () => stalePoll.resolve(Response.json(pending)));
    expect(card.getByRole('status')).toHaveTextContent('Subscription saved.');
    expect(card.queryByLabelText('Redirected address or code')).toBeNull();
    const codeRequest = [
      `${attemptPath}/code`,
      expect.objectContaining({ method: 'POST', body: JSON.stringify({ input: callback }) }),
    ];
    expect(fetchHq.mock.calls.filter(([path]) => path === `${attemptPath}/code`)).toEqual([
      codeRequest,
      codeRequest,
    ]);
    fireEvent.click(card.getByRole('button', { name: 'Close' }));
    expect(card.getByRole('button', { name: 'Sign in' })).toBeEnabled();
    fireEvent.click(screen.getByRole('tab', { name: /^Saved/ }));
    const savedCard = within(await screen.findByRole('article', { name: profile.id }));
    expect(await savedCard.findByText(/c3d4$/)).toBeVisible();
  });

  it('keeps waiting after a transient polling error and stops after device sign-in succeeds', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    const status = unlocked();
    const pending: VaultSignIn = {
      attemptId: browserAttempt.attemptId,
      strategyId: strategy.id,
      providerId: strategy.providerId,
      profileId: profile.id,
      phase: 'awaiting_code',
      verificationUri: 'https://provider.example.test/device',
      userCode: 'TEST-CODE',
    };
    let polls = 0;
    fetchHq.mockImplementation(async (path, init) => {
      if (path === `${start}/strategies`) return Response.json({ strategies: [strategy] });
      if (path === start && init?.method === 'POST') return Response.json(pending);
      if (path === attemptPath) {
        if (++polls === 1) return Response.json({ error: 'Try again' }, { status: 503 });
        return Response.json({
          ...pending,
          phase: polls === 2 ? 'exchanging' : 'success',
        });
      }
      return vaultRead(path, status, profile);
    });

    render(<VaultView />);
    const card = await openSignIn();
    fireEvent.click(card.getByRole('button', { name: 'Sign in' }));
    fireEvent.click(card.getByRole('button', { name: 'Sign in to Fixture subscription' }));
    expect(await card.findByRole('textbox', { name: 'Device code' })).toHaveValue('TEST-CODE');
    const clipboard = Object.getOwnPropertyDescriptor(navigator, 'clipboard');
    const execCommand = Object.getOwnPropertyDescriptor(document, 'execCommand');
    let selectedCode = '';
    const copy = vi.fn(() => {
      const field = document.activeElement as HTMLInputElement;
      selectedCode = field.value.slice(field.selectionStart!, field.selectionEnd!);
      return true;
    });
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: undefined });
    Object.defineProperty(document, 'execCommand', { configurable: true, value: copy });
    try {
      await act(async () => fireEvent.click(card.getByRole('button', { name: 'Copy code' })));
      expect(copy).toHaveBeenCalledExactlyOnceWith('copy');
      expect(selectedCode).toBe('TEST-CODE');
    } finally {
      if (clipboard) Object.defineProperty(navigator, 'clipboard', clipboard);
      else Reflect.deleteProperty(navigator, 'clipboard');
      if (execCommand) Object.defineProperty(document, 'execCommand', execCommand);
      else Reflect.deleteProperty(document, 'execCommand');
    }
    expect(card.getByRole('link')).toHaveAttribute('href', pending.verificationUri);
    expect(fetchHq).toHaveBeenCalledWith(
      start,
      expect.objectContaining({
        method: 'POST',
        body: JSON.stringify({ strategyId: strategy.id, profileId: strategy.providerId }),
      }),
    );
    await act(async () => vi.advanceTimersByTimeAsync(2000));
    expect(polls).toBe(1);
    expect(card.getByRole('textbox', { name: 'Device code' })).toHaveValue('TEST-CODE');
    await act(async () => vi.advanceTimersByTimeAsync(2000));
    expect(card.getByText('Finishing the sign-in…')).toBeVisible();
    await act(async () => vi.advanceTimersByTimeAsync(2000));
    expect(card.getByRole('status')).toHaveTextContent('Signed in.');
    await act(async () => vi.advanceTimersByTimeAsync(6000));
    expect(polls).toBe(3);
  });

  it('cancels a bound browser sign-in and stops polling after cancellation', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    const status = unlocked();
    const pending = { ...browserAttempt, bound: true };
    fetchHq.mockImplementation(async (path, init) => {
      if (path === `${start}/strategies`) return Response.json({ strategies: [strategy] });
      if (path === start && init?.method === 'POST') return Response.json(pending);
      if (path === attemptPath && init?.method === 'DELETE') {
        return Response.json({ ...pending, phase: 'error', message: 'Sign-in cancelled.' });
      }
      if (path === attemptPath) return Response.json(pending);
      return vaultRead(path, status, profile);
    });

    render(<VaultView />);
    const card = await openSignIn();
    fireEvent.click(card.getByRole('button', { name: 'Sign in' }));
    fireEvent.click(card.getByRole('button', { name: 'Sign in to Fixture subscription' }));
    const cancel = await card.findByRole('button', { name: 'Cancel sign-in' });
    expect(card.getByText(/HQ receives the answer itself/)).toBeVisible();
    await act(async () => vi.advanceTimersByTimeAsync(2000));
    fireEvent.click(cancel);
    expect(await card.findByRole('alert')).toHaveTextContent('Sign-in cancelled.');
    await act(async () => vi.advanceTimersByTimeAsync(6000));
    expect(
      fetchHq.mock.calls.filter(([path]) => path === attemptPath).map(([, init]) => init?.method),
    ).toEqual([undefined, 'DELETE']);
    fireEvent.click(card.getByRole('button', { name: 'Close' }));
    expect(card.getByRole('button', { name: 'Sign in' })).toBeEnabled();
  });

  it('explains a strategy load failure and offers no sign-in action', async () => {
    const status = unlocked();
    fetchHq.mockImplementation(async (path) => {
      if (path === `${start}/strategies`) {
        return Response.json({ error: 'Sign-in options unavailable' }, { status: 503 });
      }
      return vaultRead(path, status, profile);
    });

    render(<VaultView />);
    fireEvent.click(await screen.findByRole('tab', { name: 'Sign in' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Sign-in options unavailable');
    expect(screen.queryByRole('button', { name: 'Sign in' })).toBeNull();
    expect(fetchHq.mock.calls.some(([path]) => path === start)).toBe(false);
  });
});

describe('Vault devices', () => {
  it('creates a manual-approval enrollment, copies the command and clears it on Done', async () => {
    const identity = {
      hqId: 'fixture-hq',
      encPublic: 'fixture-hq-encryption',
      signPublic: 'fixture-hq-signing',
      fingerprint: 'ABCD-EFGH',
    };
    const status = { ...unlocked(), identity };
    const route = '/api/vault/enrollment-codes';
    const token = 'fixture-enrollment';
    const copy = vi.fn(async (_text: string) => {});
    vi.stubGlobal(
      'navigator',
      Object.create(window.navigator, { clipboard: { value: { writeText: copy } } }),
    );
    let attempts = 0;
    fetchHq.mockImplementation(async (path, init) => {
      if (path === route && init?.method === 'POST') {
        if (++attempts === 1) return Response.json({ error: 'Please retry' }, { status: 503 });
        return Response.json({
          enrollmentToken: token,
          expiresAt: status.elevatedUntil,
          hq: identity,
        });
      }
      return vaultRead(path, status, profile);
    });

    render(<VaultView />);
    fireEvent.click(await screen.findByRole('tab', { name: /^Devices/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Enroll a device' }));
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(attempts).toBe(0);
    fireEvent.click(screen.getByRole('button', { name: 'Enroll a device' }));
    const name = screen.getByLabelText('Device name (optional)');
    const approve = screen.getByRole('checkbox', { name: /^Approve it/ });
    expect(approve).toBeChecked();
    fireEvent.click(approve);
    fireEvent.change(name, { target: { value: '  Test laptop  ' } });
    const create = screen.getByRole('button', { name: 'Create enrollment code' });
    fireEvent.click(create);
    expect(await screen.findByRole('alert')).toHaveTextContent('Please retry');
    expect(name).toHaveValue('  Test laptop  ');
    expect(approve).not.toBeChecked();
    fireEvent.click(create);

    const enrollment = within(await screen.findByTestId('vault-enrollment'));
    const command = `wstack hq enroll ${window.location.origin} ${token}`;
    expect(enrollment.getByText(command)).toBeVisible();
    expect(enrollment.getByTitle('Compare with the device')).toHaveTextContent('ABCDEFGH');
    fireEvent.click(enrollment.getByRole('button', { name: 'Copy' }));
    expect(await enrollment.findByRole('button', { name: 'Copied' })).toBeVisible();
    expect(copy).toHaveBeenCalledExactlyOnceWith(command);
    await act(async () => fireEvent.click(enrollment.getByRole('button', { name: 'Done' })));
    expect(screen.queryByText(command)).toBeNull();
    expect(screen.getByRole('button', { name: 'Enroll a device' })).toBeEnabled();
    const payload = { label: 'Test laptop', autoApprove: false };
    expect(
      fetchHq.mock.calls
        .filter(([path, init]) => path === route && init?.method === 'POST')
        .map(([, init]) => JSON.parse(String(init?.body))),
    ).toEqual([payload, payload]);
  });

  it('approves a pending device and hides it only after confirmed revocation', async () => {
    const status = unlocked();
    let current: HqVaultDeviceRecord = { ...device, label: 'CI device', status: 'pending' };
    let saved = { ...profile, deviceIds: [] as string[] };
    const route = '/api/vault/devices/device-1';
    fetchHq.mockImplementation(async (path, init) => {
      if (path === '/api/vault/devices') return Response.json({ devices: [current] });
      if (path === `${route}/approve` && init?.method === 'POST') {
        current = { ...current, status: 'approved', lastFetchAt: T0 };
        saved = profile;
        return Response.json({ device: current });
      }
      if (path === `${route}/revoke` && init?.method === 'POST') {
        current = { ...current, status: 'revoked' };
        saved = { ...profile, deviceIds: [] };
        return Response.json({ device: current });
      }
      return vaultRead(path, status, saved);
    });

    render(<VaultView />);
    fireEvent.click(await screen.findByRole('tab', { name: /^Devices/ }));
    const row = within(within(await screen.findByTestId('vault-devices')).getByRole('listitem'));
    expect(row.getByText('CI device')).toBeVisible();
    expect(row.getByText('waiting for approval')).toBeVisible();
    expect(row.getByText('no providers yet')).toBeVisible();
    fireEvent.click(row.getByRole('button', { name: 'Approve' }));
    expect(await row.findByText('approved')).toBeVisible();
    expect(row.getByText(profile.id)).toBeVisible();
    expect(row.queryByText(/never fetched/)).toBeNull();

    fireEvent.click(row.getByRole('button', { name: 'Revoke' }));
    fireEvent.click(row.getByRole('button', { name: 'Keep' }));
    expect(row.queryByRole('button', { name: 'Revoke device' })).toBeNull();
    expect(fetchHq.mock.calls.some(([path]) => path === `${route}/revoke`)).toBe(false);
    fireEvent.click(row.getByRole('button', { name: 'Revoke' }));
    fireEvent.click(row.getByRole('button', { name: 'Revoke device' }));
    expect(await screen.findByText(/1 revoked device hidden/)).toBeVisible();
    expect(screen.queryByText('CI device')).toBeNull();
    expect(screen.getByText('No device enrolled yet.')).toBeVisible();
    expect(
      fetchHq.mock.calls.filter(([, init]) => init?.method === 'POST').map(([path]) => path),
    ).toEqual([`${route}/approve`, `${route}/revoke`]);
  });
});

describe('Vault uploads', () => {
  const route = '/api/vault/uploads';
  const upload: HqVaultUploadMeta = {
    id: 'fixture-upload-1',
    device: 'Review machine',
    deviceId: device.id,
    receivedAt: T0,
    expiresAt: '2026-07-21T12:00:00.000Z',
    localId: 'local-review',
    profile: {
      id: profile.id,
      type: profile.type,
      baseUrl: 'https://models.example.test/v1',
      models: ['alpha'],
    },
    keys: [{ label: 'primary', hint: 'c3d4' }],
    conflict: true,
  };

  it('approves a conflicting upload under a new alias with a memory-only grant', async () => {
    const status = unlocked();
    const created: HqVaultProfileMeta = {
      ...profile,
      ...upload.profile,
      id: 'review-provider',
      keys: profile.keys.map((key) => ({ ...key, hint: 'c3d4' })),
      leaseDeviceIds: [device.id],
    };
    const approveRoute = `${route}/${upload.id}/approve`;
    let approved = false;
    fetchHq.mockImplementation(async (path, init) => {
      if (path === route) return Response.json({ uploads: approved ? [] : [upload] });
      if (path === approveRoute && init?.method === 'POST') {
        approved = true;
        return Response.json({ profile: created });
      }
      if (path === '/api/vault/profiles' && approved) {
        return Response.json({ profiles: [profile, created] });
      }
      return vaultRead(path, status, profile);
    });

    render(<VaultView />);
    fireEvent.click(await screen.findByRole('tab', { name: /^Uploads/ }));
    const list = within(await screen.findByTestId('vault-uploads'));
    expect(list.getByText(/^from Review machine/)).toBeVisible();
    expect(
      list.getByText(/^https:\/\/models.example.test\/v1 · 1 model.*local-review/),
    ).toBeVisible();
    expect(list.getByText('c3d4')).toBeVisible();
    const alias = list.getByRole('textbox', { name: /Approve it under another id/ });
    const approve = list.getByRole('button', { name: 'Approve' });
    const memory = list.getByRole('switch', { name: 'Memory only' });
    expect(alias).toHaveValue('ops-provider-2');
    expect(memory).not.toBeChecked();
    fireEvent.change(alias, { target: { value: '  ' } });
    expect(approve).toBeDisabled();
    expect(fetchHq.mock.calls.some(([, init]) => init?.method === 'POST')).toBe(false);
    fireEvent.change(alias, { target: { value: ` ${created.id} ` } });
    fireEvent.click(memory);
    expect(memory).toBeChecked();
    fireEvent.click(approve);

    expect(await screen.findByText('Nothing is waiting.')).toBeVisible();
    expect(fetchHq.mock.calls.filter(([, init]) => init?.method === 'POST')).toEqual([
      [
        approveRoute,
        expect.objectContaining({ body: JSON.stringify({ profileId: created.id, lease: true }) }),
      ],
    ]);
    fireEvent.click(screen.getByRole('tab', { name: /^Saved/ }));
    expect(
      within(await screen.findByRole('article', { name: created.id })).getByText(/c3d4$/),
    ).toBeVisible();
  });

  it('keeps a locked upload read-only and retries a failed rejection after confirmation is restored', async () => {
    vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'] });
    let status: VaultStatus = { state: 'unsealed', passwordConfigured: true, secureChannel: true };
    const ordinaryUpload: HqVaultUploadMeta = {
      ...upload,
      profile: { id: 'local-review', type: 'local-review' },
      conflict: false,
    };
    const rejectRoute = `${route}/${ordinaryUpload.id}`;
    let attempts = 0;
    fetchHq.mockImplementation(async (path, init) => {
      if (path === route) return Response.json({ uploads: attempts < 2 ? [ordinaryUpload] : [] });
      if (path === rejectRoute && init?.method === 'DELETE') {
        if (++attempts === 1)
          return Response.json({ error: 'Could not reject upload' }, { status: 503 });
        return Response.json({ rejected: true });
      }
      return vaultRead(path, status, profile);
    });

    render(<VaultView />);
    fireEvent.click(await screen.findByRole('tab', { name: /^Uploads/ }));
    const list = within(await screen.findByTestId('vault-uploads'));
    expect(list.getByText('Default endpoint · 0 models')).toBeVisible();
    expect(list.queryByRole('button', { name: 'Reject' })).toBeNull();
    expect(list.queryByRole('button', { name: 'Approve' })).toBeNull();
    status = unlocked();
    await act(async () => vi.advanceTimersByTimeAsync(30_000));
    const reject = list.getByRole('button', { name: 'Reject' });
    fireEvent.click(reject);
    expect(await list.findByRole('alert')).toHaveTextContent('Could not reject upload');
    expect(reject).toBeEnabled();
    expect(list.getByText('c3d4')).toBeVisible();
    fireEvent.click(reject);

    expect(await screen.findByText('Nothing is waiting.')).toBeVisible();
    expect(
      fetchHq.mock.calls.filter(([, init]) => init?.method === 'DELETE').map(([path]) => path),
    ).toEqual([rejectRoute, rejectRoute]);
  });
});

describe('Provider vault', () => {
  it.each([
    { action: 'Edit', submit: 'Save changes', valueLabel: 'Endpoint' },
    { action: 'Add key', submit: 'Save key', valueLabel: 'API key' },
    { action: 'Replace', submit: 'Replace key', valueLabel: 'New value for primary' },
    { action: 'Remove ops-provider', submit: 'Remove provider', valueLabel: null },
    { action: 'Delete key primary', submit: 'Delete key', valueLabel: null },
  ])(
    'dismisses the open $action flow when the vault unlock expires',
    async ({ action, submit, valueLabel }) => {
      vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'] });
      let status: VaultStatus = {
        ...unlocked(),
        elevatedUntil: new Date(Date.now() + 20_000).toISOString(),
      };
      fetchHq.mockImplementation(async (path) => vaultRead(path, status, profile));

      await act(async () => {
        render(<VaultView />);
      });
      const saved = within(screen.getByRole('article', { name: 'ops-provider' }));
      fireEvent.click(saved.getByRole('button', { name: action }));
      expect(saved.getByRole('button', { name: submit })).toBeVisible();
      if (valueLabel !== null) {
        fireEvent.change(saved.getByLabelText(valueLabel), { target: { value: 'fixture-draft' } });
      }

      await act(async () => {
        await vi.advanceTimersByTimeAsync(30_000);
      });
      expect(screen.getByRole('button', { name: 'Unlock to edit' })).toBeVisible();
      expect(saved.queryByRole('button', { name: submit })).toBeNull();
      if (valueLabel !== null) expect(saved.queryByLabelText(valueLabel)).toBeNull();
      expect(fetchHq.mock.calls.every(([, init]) => init?.method === undefined)).toBe(true);

      status = unlocked();
      await act(async () => {
        await vi.advanceTimersByTimeAsync(30_000);
      });
      expect(saved.getByRole('button', { name: action })).toBeEnabled();
      expect(saved.queryByRole('button', { name: submit })).toBeNull();
      if (valueLabel !== null) {
        fireEvent.click(saved.getByRole('button', { name: action }));
        expect(saved.getByLabelText(valueLabel)).toHaveValue('');
      }
    },
  );

  it('retains the replacement draft on a failed save and refreshes the masked hint after retry', async () => {
    const status = unlocked();
    const secret = 'fixture-replacement-z9y8';
    const key = { ...profile.keys[0]!, version: 2, hint: 'z9y8' };
    const route = '/api/vault/profiles/ops-provider/keys';
    let attempts = 0;
    let saved = profile;
    fetchHq.mockImplementation(async (path, init) => {
      if (path === route && init?.method === 'POST') {
        if (++attempts === 1) {
          return Response.json({ error: 'Could not save this key' }, { status: 503 });
        }
        saved = { ...profile, keys: [key] };
        return Response.json({ key });
      }
      return vaultRead(path, status, saved);
    });

    await act(async () => {
      render(<VaultView />);
    });
    const card = within(screen.getByRole('article', { name: 'ops-provider' }));
    fireEvent.click(card.getByRole('button', { name: 'Replace' }));
    const input = card.getByLabelText('New value for primary');
    expect(input).toHaveAttribute('type', 'password');
    fireEvent.click(card.getByRole('button', { name: 'Replace key' }));
    expect(card.getByRole('alert')).toHaveTextContent('Paste the key.');
    expect(attempts).toBe(0);

    fireEvent.change(input, { target: { value: `  ${secret}  ` } });
    fireEvent.click(card.getByRole('button', { name: 'Replace key' }));
    expect(await card.findByRole('alert')).toHaveTextContent('Could not save this key');
    expect(input).toHaveValue(`  ${secret}  `);
    fireEvent.click(card.getByRole('button', { name: 'Replace key' }));
    expect(await card.findByText(/z9y8/)).toBeVisible();
    expect(card.queryByLabelText('New value for primary')).toBeNull();
    expect(card.queryByDisplayValue(secret)).toBeNull();
    expect(card.queryByText(/a1b2/)).toBeNull();
    expect(fetchHq.mock.calls.filter(([path]) => path === route)).toEqual(
      Array.from({ length: 2 }, () => [
        route,
        expect.objectContaining({
          method: 'POST',
          body: JSON.stringify({ label: 'primary', apiKey: secret }),
        }),
      ]),
    );
  });

  it('validates provider settings, saves the new endpoint and waits for explicit removal', async () => {
    const status = unlocked();
    const route = '/api/vault/profiles/ops-provider';
    const endpoint = 'https://provider.invalid/v1';
    let saved = profile;
    let removed = false;
    fetchHq.mockImplementation(async (path, init) => {
      if (path === route && init?.method === 'PATCH') {
        saved = { ...profile, baseUrl: endpoint, family: 'openai', models: ['alpha', 'beta'] };
        return Response.json({ profile: saved });
      }
      if (path === route && init?.method === 'DELETE') {
        removed = true;
        return Response.json({ deleted: true });
      }
      if (path === '/api/vault/profiles' && removed) return Response.json({ profiles: [] });
      return vaultRead(path, status, saved);
    });

    await act(async () => {
      render(<VaultView />);
    });
    const card = within(screen.getByRole('article', { name: 'ops-provider' }));
    fireEvent.click(card.getByRole('button', { name: 'Edit' }));
    const url = card.getByRole('textbox', { name: 'Endpoint' });
    fireEvent.change(url, { target: { value: 'provider.invalid' } });
    fireEvent.click(card.getByRole('button', { name: 'Save changes' }));
    expect(card.getByRole('alert')).toHaveTextContent(/Endpoint: an http\(s\) URL/);
    expect(fetchHq.mock.calls.some(([, init]) => init?.method === 'PATCH')).toBe(false);
    fireEvent.change(url, { target: { value: endpoint } });
    fireEvent.change(card.getByRole('combobox', { name: 'Speaks' }), {
      target: { value: 'openai' },
    });
    fireEvent.change(card.getByRole('textbox', { name: 'Models (optional)' }), {
      target: { value: 'alpha, beta' },
    });
    fireEvent.click(card.getByRole('button', { name: 'Save changes' }));
    expect(await card.findByText(/https:\/\/provider\.invalid\/v1 · 2 models/)).toBeVisible();
    expect(fetchHq.mock.calls).toContainEqual([
      route,
      expect.objectContaining({
        method: 'PATCH',
        body: JSON.stringify({ baseUrl: endpoint, family: 'openai', models: ['alpha', 'beta'] }),
      }),
    ]);

    fireEvent.click(card.getByRole('button', { name: 'Remove ops-provider' }));
    expect(card.getByText(/Remove ops-provider and its 1 key/)).toBeVisible();
    fireEvent.click(card.getByRole('button', { name: 'Keep' }));
    expect(fetchHq.mock.calls.some(([, init]) => init?.method === 'DELETE')).toBe(false);
    fireEvent.click(card.getByRole('button', { name: 'Remove ops-provider' }));
    fireEvent.click(card.getByRole('button', { name: 'Remove provider' }));
    expect(await screen.findByText('No provider on HQ yet')).toBeVisible();
    expect(screen.queryByRole('article', { name: 'ops-provider' })).toBeNull();
    expect(fetchHq.mock.calls.filter(([, init]) => init?.method === 'DELETE')).toEqual([
      [route, expect.objectContaining({ method: 'DELETE' })],
    ]);
  });

  it('clears the previously loaded profiles and edit controls when a refresh loses admin access', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    const status = unlocked();
    let allowed = true;
    fetchHq.mockImplementation(async (path) =>
      allowed
        ? vaultRead(path, status, profile)
        : Response.json({ error: 'Forbidden' }, { status: 403 }),
    );

    render(<VaultView />);
    const saved = await screen.findByRole('article', { name: 'ops-provider' });
    expect(within(saved).getByRole('button', { name: 'Edit' })).toBeVisible();
    expect(within(saved).getByText(/a1b2/)).toBeVisible();

    allowed = false;
    await act(async () => {
      await vi.advanceTimersByTimeAsync(30_000);
    });

    expect(screen.getByText(/Providers need an admin sign-in/)).toBeVisible();
    expect(screen.queryByRole('article', { name: 'ops-provider' })).toBeNull();
    expect(screen.queryByRole('tablist', { name: 'Providers' })).toBeNull();
    expect(screen.queryByText(/Unlocked/)).toBeNull();
    expect(fetchHq.mock.calls.filter(([path]) => path === '/api/vault/status')).toHaveLength(2);
  });

  it('loads the catalog again after a failure when its tab is reopened', async () => {
    let online = false;
    fetchHq.mockImplementation(async (path) => {
      if (path === '/api/vault/catalog') {
        if (!online) return Response.json({ error: 'HQ is restarting' }, { status: 503 });
        return Response.json({
          providers: [
            {
              id: 'relay',
              name: 'Relay',
              family: 'openai-compatible',
              apiBase: 'https://relay.example.test',
              envVars: [],
              models: [],
            },
          ],
        });
      }
      return vaultRead(path, unlocked(), profile);
    });
    render(<VaultView />);
    fireEvent.click(await screen.findByRole('tab', { name: 'Add provider' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('HQ is restarting');
    expect(screen.queryByText(/No provider matches/)).toBeNull();

    online = true;
    fireEvent.click(screen.getByRole('tab', { name: /^Saved/ }));
    fireEvent.click(screen.getByRole('tab', { name: 'Add provider' }));
    expect(await screen.findByRole('button', { name: 'Add Relay' })).toBeVisible();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('loads the catalog on demand and keeps a locked vault read-only while searching it', async () => {
    const status: VaultStatus = {
      state: 'unsealed',
      passwordConfigured: true,
      secureChannel: true,
    };
    fetchHq.mockImplementation(async (path) => {
      if (path === '/api/vault/catalog') {
        return Response.json({
          providers: [
            { id: 'atlas', name: 'Atlas API', family: 'openai', envVars: [], models: [] },
            { id: 'cinder', name: 'Cinder API', family: 'anthropic', envVars: [], models: [] },
          ],
        });
      }
      return vaultRead(path, status, profile);
    });

    render(<VaultView />);
    const saved = await screen.findByRole('article', { name: 'ops-provider' });
    expect(screen.getByRole('button', { name: 'Unlock to edit' })).toBeVisible();
    expect(within(saved).queryByRole('button', { name: 'Edit' })).toBeNull();
    expect(within(saved).getByRole('switch', { name: 'Memory only on build-box' })).toBeDisabled();
    expect(fetchHq.mock.calls.some(([path]) => path === '/api/vault/catalog')).toBe(false);

    fireEvent.click(screen.getByRole('tab', { name: 'Add provider' }));
    expect(await screen.findByText('Atlas API')).toBeVisible();
    expect(screen.getByText('Cinder API')).toBeVisible();
    fireEvent.change(screen.getByRole('searchbox', { name: 'Search providers' }), {
      target: { value: 'atlas' },
    });
    expect(screen.getByText('Atlas API')).toBeVisible();
    expect(screen.queryByText('Cinder API')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Add Atlas API' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Add custom' })).toBeNull();
    fireEvent.click(screen.getByRole('tab', { name: /^Saved/ }));
    fireEvent.click(screen.getByRole('tab', { name: 'Add provider' }));
    expect(screen.getByText('Atlas API')).toBeVisible();
    expect(fetchHq.mock.calls.filter(([path]) => path === '/api/vault/catalog')).toHaveLength(1);
  });

  it('refreshes the saved card from HQ after a memory-only device grant changes', async () => {
    const status = unlocked();
    let saved = profile;
    fetchHq.mockImplementation(async (path, init) => {
      if (path === '/api/vault/profiles/ops-provider/devices/device-1' && init?.method === 'PUT') {
        saved = { ...profile, leaseDeviceIds: ['device-1'] };
        return Response.json({ profile: saved });
      }
      return vaultRead(path, status, saved);
    });

    render(<VaultView />);
    const lease = await screen.findByRole('switch', { name: 'Memory only on build-box' });
    expect(lease).toHaveAttribute('aria-checked', 'false');
    await act(async () => {
      fireEvent.click(lease);
    });

    expect(lease).toHaveAttribute('aria-checked', 'true');
    expect(fetchHq.mock.calls).toContainEqual([
      '/api/vault/profiles/ops-provider/devices/device-1',
      expect.objectContaining({
        method: 'PUT',
        body: JSON.stringify({ granted: true, lease: true }),
      }),
    ]);
    expect(fetchHq.mock.calls.filter(([path]) => path === '/api/vault/profiles')).toHaveLength(2);
  });

  it('creates a provider from the catalog and displays only its saved key hint', async () => {
    const status = unlocked();
    const fixtureKey = 'fixture-provider-value-z9y8';
    const created: HqVaultProfileMeta = {
      ...profile,
      id: 'ops-atlas',
      type: 'atlas',
      keys: profile.keys.map((key) => ({ ...key, hint: 'z9y8' })),
    };
    let hasCreated = false;
    fetchHq.mockImplementation(async (path, init) => {
      if (path === '/api/vault/catalog') {
        return Response.json({
          providers: [
            { id: 'atlas', name: 'Atlas API', family: 'openai', envVars: [], models: [] },
          ],
        });
      }
      if (path === '/api/vault/profiles' && init?.method === 'POST') {
        hasCreated = true;
        return Response.json({ profile: created });
      }
      if (path === '/api/vault/profiles' && hasCreated) {
        return Response.json({ profiles: [profile, created] });
      }
      return vaultRead(path, status, profile);
    });

    render(<VaultView />);
    await screen.findByRole('article', { name: 'ops-provider' });
    fireEvent.click(screen.getByRole('tab', { name: 'Add provider' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Add Atlas API' }));
    const alias = screen.getByLabelText('Alias');
    const key = screen.getByLabelText('API key');
    const save = screen.getByRole('button', { name: 'Save Atlas API' });
    expect(key).toHaveAttribute('type', 'password');
    fireEvent.change(alias, { target: { value: 'ops-provider' } });
    fireEvent.change(key, { target: { value: fixtureKey } });
    fireEvent.click(save);
    expect(screen.getByRole('alert')).toHaveTextContent('already saved');
    expect(fetchHq.mock.calls.some(([, init]) => init?.method === 'POST')).toBe(false);

    fireEvent.change(alias, { target: { value: 'ops-atlas' } });
    fireEvent.change(screen.getByLabelText('Key name'), { target: { value: 'primary' } });
    fireEvent.click(save);

    const saved = await screen.findByRole('article', { name: 'ops-atlas' });
    expect(within(saved).getByText(/z9y8/)).toBeVisible();
    expect(screen.queryByDisplayValue(fixtureKey)).toBeNull();
    expect(screen.queryByText(fixtureKey)).toBeNull();
    expect(fetchHq.mock.calls).toContainEqual([
      '/api/vault/profiles',
      expect.objectContaining({
        method: 'POST',
        body: JSON.stringify({
          id: 'ops-atlas',
          type: 'atlas',
          apiKey: fixtureKey,
          keyLabel: 'primary',
        }),
      }),
    ]);
  });

  it.each([
    { label: 'without a key', key: '' },
    { label: 'with a key', key: 'fixture-gateway-key' },
  ])('can save a custom endpoint $label when the catalog is unavailable', async ({ key }) => {
    const status = unlocked();
    const baseUrl = 'https://gateway.example.test/v1';
    const created: HqVaultProfileMeta = {
      id: 'ops-gateway',
      type: 'ops-gateway',
      family: 'anthropic',
      version: 1,
      createdAt: T0,
      updatedAt: T0,
      baseUrl,
      models: ['alpha', 'beta'],
      deviceIds: [],
      keys: key ? [{ ...profile.keys[0]!, label: 'default' }] : [],
    };
    let saved = profile;
    fetchHq.mockImplementation(async (path, init) => {
      if (path === '/api/vault/catalog') {
        return Response.json({ error: 'Catalog unavailable' }, { status: 503 });
      }
      if (path === '/api/vault/profiles' && init?.method === 'POST') {
        saved = created;
        return Response.json({ profile: created });
      }
      return vaultRead(path, status, saved);
    });

    render(<VaultView />);
    fireEvent.click(await screen.findByRole('tab', { name: 'Add provider' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'The custom endpoint form still works.',
    );
    const add = screen.getByRole('button', { name: 'Add custom' });
    fireEvent.click(add);
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByLabelText('Endpoint')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Add custom' }));
    fireEvent.change(screen.getByLabelText('Alias'), { target: { value: ' ops-gateway ' } });
    const endpoint = screen.getByLabelText('Endpoint');
    const submit = screen.getByRole('button', { name: 'Save custom provider' });
    fireEvent.change(endpoint, { target: { value: 'gateway.invalid' } });
    fireEvent.click(submit);
    expect(screen.getByText(/^Endpoint: an http/)).toBeVisible();
    expect(fetchHq.mock.calls.some(([, init]) => init?.method === 'POST')).toBe(false);

    fireEvent.change(endpoint, { target: { value: ` ${baseUrl} ` } });
    fireEvent.change(screen.getByLabelText('Speaks'), { target: { value: 'anthropic' } });
    fireEvent.change(screen.getByLabelText(/^Models \(optional/), {
      target: { value: ' alpha, beta, alpha, ' },
    });
    fireEvent.change(screen.getByLabelText('Key name'), { target: { value: ' ' } });
    fireEvent.change(screen.getByLabelText('API key (optional for keyless servers)'), {
      target: { value: ` ${key} ` },
    });
    fireEvent.click(submit);

    expect(await screen.findByRole('article', { name: created.id })).toBeVisible();
    const creates = fetchHq.mock.calls
      .filter(([path, init]) => path === '/api/vault/profiles' && init?.method === 'POST')
      .map(([, init]) => JSON.parse(String(init?.body)));
    expect(creates).toEqual([
      {
        id: created.id,
        family: 'anthropic',
        baseUrl,
        models: ['alpha', 'beta'],
        ...(key ? { apiKey: key, keyLabel: 'default' } : {}),
      },
    ]);
  });

  it('expands a catalog family, searches by endpoint and opens subscription sign-in', async () => {
    const status = unlocked();
    const providers = Array.from({ length: 7 }, (_, index) => ({
      id: `relay-${index}`,
      name: `Relay ${index}`,
      apiBase: `https://relay-${index}.example.test/v1`,
      family: 'openai-compatible',
      envVars: [],
      models: [],
    }));
    fetchHq.mockImplementation(async (path) => {
      if (path === '/api/vault/catalog') {
        return Response.json({
          providers: [
            ...providers,
            {
              id: 'chatgpt',
              name: 'Chat subscription',
              family: 'openai-codex',
              envVars: [],
              models: [],
            },
          ],
        });
      }
      if (path === '/api/vault/oauth/strategies') {
        return Response.json({
          strategies: [
            {
              id: 'chatgpt',
              providerId: 'chatgpt',
              label: 'Chat account',
              interactionTypes: ['browser'],
            },
          ],
        });
      }
      return vaultRead(path, status, profile);
    });

    render(<VaultView />);
    fireEvent.click(await screen.findByRole('tab', { name: 'Add provider' }));
    const show = await screen.findByRole('button', { name: 'Show all 7' });
    expect(screen.queryByRole('button', { name: 'Add Relay 6' })).toBeNull();
    fireEvent.click(show);
    expect(screen.getByRole('button', { name: 'Add Relay 6' })).toBeVisible();
    const query = screen.getByRole('searchbox', { name: 'Search providers' });
    fireEvent.change(query, { target: { value: 'relay-6.example.test' } });
    const results = within(screen.getByRole('region', { name: 'Matches' }));
    expect(results.getByRole('button', { name: 'Add Relay 6' })).toBeVisible();
    expect(results.queryByRole('button', { name: 'Add Relay 0' })).toBeNull();
    fireEvent.change(query, { target: { value: 'chat subscription' } });
    fireEvent.click(results.getByRole('button', { name: 'Sign in' }));

    expect(await screen.findByText('Chat account')).toBeVisible();
    expect(screen.getByRole('tab', { name: 'Sign in' })).toHaveAttribute('aria-selected', 'true');
    expect(fetchHq.mock.calls.every(([, init]) => init?.method === undefined)).toBe(true);
  });
});
