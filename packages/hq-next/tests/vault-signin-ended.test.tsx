// @vitest-environment jsdom

import '@testing-library/jest-dom/vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { SignInPanel } from '../src/features/vault/signin-panel';
import type { VaultSignIn, VaultSignInStrategy } from '../src/hq/data/vault-api';

const strategy: VaultSignInStrategy = {
  id: 'copilot',
  providerId: 'copilot',
  label: 'Copilot',
  interactionTypes: ['device_code'],
};
const waiting: VaultSignIn = {
  attemptId: 'attempt-1',
  strategyId: 'copilot',
  providerId: 'copilot',
  profileId: 'copilot',
  phase: 'awaiting_code',
  verificationUri: 'https://provider.example.test/device',
  userCode: 'ABCD-1234',
};
/** What HQ answers for an attempt it no longer holds: it expired, or HQ restarted. */
const gone = () =>
  Response.json(
    { error: { code: 'NOT_FOUND', message: 'No such sign-in; start a new one.' } },
    { status: 404 },
  );
const fetchHq = vi.fn<(path: string, init?: RequestInit) => Promise<Response>>();

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
  vi.stubGlobal('fetch', fetchHq);
  fetchHq.mockReset();
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

async function startSignIn(attempt: VaultSignIn = waiting): Promise<void> {
  render(
    <SignInPanel
      strategies={[strategy]}
      strategiesError={null}
      profiles={[]}
      canWrite
      onSaved={async () => {}}
    />,
  );
  fireEvent.click(screen.getByRole('button', { name: 'Sign in' }));
  fetchHq.mockResolvedValueOnce(Response.json(attempt));
  fireEvent.click(screen.getByRole('button', { name: 'Sign in to Copilot' }));
  await screen.findByRole('button', { name: 'Cancel sign-in' });
}

it('ends the wait when HQ no longer holds the sign-in', async () => {
  await startSignIn();
  fetchHq.mockImplementation(async () => gone());
  await act(async () => {
    await vi.advanceTimersByTimeAsync(2000);
  });
  expect(await screen.findByRole('alert')).toHaveTextContent('start a new one');
  expect(screen.queryByText('Waiting for the provider…')).toBeNull();
  const calls = fetchHq.mock.calls.length;
  await act(async () => {
    await vi.advanceTimersByTimeAsync(6000);
  });
  expect(fetchHq).toHaveBeenCalledTimes(calls);
  fireEvent.click(screen.getByRole('button', { name: 'Close' }));
  expect(screen.getByRole('button', { name: 'Sign in' })).toBeVisible();
});

it('lets the user leave a sign-in that HQ dropped before it was cancelled', async () => {
  await startSignIn({
    ...waiting,
    phase: 'awaiting_browser',
    bound: false,
    authorizeUrl: 'https://example.test/login',
  });
  expect(screen.getByLabelText('Redirected address or code')).toHaveAttribute('type', 'password');
  fetchHq.mockImplementation(async () => gone());
  fireEvent.click(screen.getByRole('button', { name: 'Cancel sign-in' }));
  expect(await screen.findByRole('button', { name: 'Close' })).toBeVisible();
});

it('keeps waiting through a failed poll that says nothing about the sign-in', async () => {
  await startSignIn();
  fetchHq.mockRejectedValue(new Error('offline'));
  await act(async () => {
    await vi.advanceTimersByTimeAsync(4000);
  });
  expect(screen.getByText('Waiting for the provider…')).toBeVisible();
  expect(screen.queryByRole('alert')).toBeNull();
});
