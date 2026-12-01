// @vitest-environment jsdom

import '@testing-library/jest-dom/vitest';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AddMachineButton, ConnectMachineSteps } from '../src/components/connect-machine';
import { useHqStore } from '../src/hq/data/store';

const route = '/api/machine-tokens';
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

describe('Create a machine token', () => {
  it('creates a time-limited token with remote shell off by default and clears it when the dialog closes', async () => {
    const expiresAt = '2026-10-12T12:00:00.000Z';
    const token = 'fixture-token-once';
    let respond!: (response: Response) => void;
    const pending = new Promise<Response>((resolve) => {
      respond = resolve;
    });
    fetchHq.mockImplementation(async (path, init) => {
      if (path === route && init?.method === 'POST') return pending;
      throw new Error(`Unexpected HQ request ${path}`);
    });
    const writeText = vi.fn(async (_value: string) => {});
    vi.stubGlobal(
      'navigator',
      Object.create(window.navigator, { clipboard: { value: { writeText } } }),
    );

    render(<AddMachineButton />);
    const add = screen.getByRole('button', { name: 'Add a machine' });
    fireEvent.click(add);
    const dialog = within(screen.getByRole('dialog', { name: 'Add a machine' }));
    const name = dialog.getByLabelText('Machine name');
    const expires = dialog.getByLabelText('Expires after');
    const shell = dialog.getByRole('checkbox', { name: /^Let HQ run shell commands/ });
    const create = dialog.getByRole('button', { name: 'Create a token' });
    expect(expires).toHaveValue('90');
    expect(shell).not.toBeChecked();
    fireEvent.change(name, { target: { value: '  ' } });
    expect(create).toBeDisabled();
    expect(fetchHq).not.toHaveBeenCalled();
    fireEvent.change(name, { target: { value: '  Test machine  ' } });
    fireEvent.click(create);
    const creating = dialog.getByRole('button', { name: 'Creating…' });
    expect(creating).toBeDisabled();
    fireEvent.click(creating);
    const payload = { label: 'Test machine', ttlDays: 90, allowShell: false };
    expect(fetchHq).toHaveBeenCalledExactlyOnceWith(
      route,
      expect.objectContaining({ method: 'POST', body: JSON.stringify(payload) }),
    );
    await act(async () =>
      respond(
        Response.json({
          id: 'fixture-id',
          label: 'Test machine',
          token,
          capabilities: ['control.receive'],
          expiresAt,
        }),
      ),
    );

    const receipt = dialog.getByRole('status');
    expect(receipt).toHaveTextContent(
      `Token for Test machine created, valid until ${new Date(expiresAt).toLocaleDateString()}`,
    );
    expect(receipt).not.toHaveTextContent('with remote shell');
    expect(dialog.queryByLabelText('Machine name')).toBeNull();
    const command = dialog.getByText(/^\/hq set .*fixture-token-once$/).textContent;
    await act(async () =>
      fireEvent.click(dialog.getAllByRole('button', { name: 'Copy command' })[0]!),
    );
    expect(writeText).toHaveBeenCalledExactlyOnceWith(command);
    fireEvent.click(dialog.getByRole('button', { name: 'Close' }));
    fireEvent.click(add);
    const reopened = within(screen.getByRole('dialog', { name: 'Add a machine' }));
    expect(reopened.getByLabelText('Machine name')).toHaveValue('');
    expect(reopened.queryByText(/fixture-token-once/)).toBeNull();
    expect(fetchHq).toHaveBeenCalledTimes(1);
  });

  it('retains explicit expiry and capability choices after a failed request and submits them on retry', async () => {
    const token = 'fixture-token-retry';
    let attempts = 0;
    fetchHq.mockImplementation(async (path, init) => {
      if (path !== route || init?.method !== 'POST')
        throw new Error(`Unexpected HQ request ${path}`);
      if (++attempts === 1)
        return Response.json({ error: 'Could not create token' }, { status: 503 });
      return Response.json({
        id: 'fixture-retry-id',
        label: 'Build machine',
        token,
        capabilities: ['control.receive', 'control.execute'],
      });
    });

    render(<ConnectMachineSteps />);
    const name = screen.getByLabelText('Machine name');
    const expires = screen.getByLabelText('Expires after');
    const shell = screen.getByRole('checkbox', { name: /^Let HQ run shell commands/ });
    const create = screen.getByRole('button', { name: 'Create a token' });
    fireEvent.change(name, { target: { value: 'Build machine' } });
    fireEvent.change(expires, { target: { value: '0' } });
    fireEvent.click(shell);
    fireEvent.click(create);
    expect(await screen.findByRole('alert')).toHaveTextContent('Could not create token');
    expect(name).toHaveValue('Build machine');
    expect(expires).toHaveValue('0');
    expect(shell).toBeChecked();
    expect(screen.queryByText(/fixture-token-retry/)).toBeNull();
    fireEvent.click(create);
    expect(await screen.findByRole('status')).toHaveTextContent(
      'with no expiry, with remote shell',
    );
    expect(screen.queryByRole('alert')).toBeNull();
    const payload = { label: 'Build machine', ttlDays: 0, allowShell: true };
    expect(fetchHq.mock.calls.map(([, init]) => JSON.parse(String(init?.body)))).toEqual([
      payload,
      payload,
    ]);
  });
});
