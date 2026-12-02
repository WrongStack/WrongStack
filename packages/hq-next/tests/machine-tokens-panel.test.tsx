// @vitest-environment jsdom

import '@testing-library/jest-dom/vitest';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MachineTokensPanel } from '../src/features/machines/machine-tokens-panel';
import type { MachineTokenRow } from '../src/hq/data/api';
import { useHqStore } from '../src/hq/data/store';
import { T0 } from './hq/fixtures/hq';

const route = '/api/machine-tokens';
const now = Date.parse(T0);
const runner: MachineTokenRow = {
  id: 'fixture-runner',
  label: 'CI runner',
  createdAt: T0,
  expiresAt: '2026-07-14T11:30:00.000Z',
  lastUsedAt: '2026-07-14T11:29:00.000Z',
  capabilities: ['control.receive'],
  expired: true,
};
const fetchHq = vi.fn<(path: string, init?: RequestInit) => Promise<Response>>();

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

describe('Machine tokens', () => {
  it('distinguishes expired, unlimited and restricted tokens, and retries a confirmed revoke', async () => {
    const expiresAt = '2026-08-14T12:00:00.000Z';
    const defaultToken: MachineTokenRow = {
      id: 'fixture-legacy',
      createdAt: T0,
      capabilities: null,
      expired: false,
    };
    const limited: MachineTokenRow = {
      id: 'fixture-shell',
      label: 'Maintenance',
      createdAt: T0,
      expiresAt,
      capabilities: ['control.execute'],
      expired: false,
    };
    const revokePath = `${route}/${runner.id}`;
    let tokens = [runner, defaultToken, limited];
    let attempts = 0;
    fetchHq.mockImplementation(async (path, init) => {
      if (path === route) return Response.json({ tokenMode: true, tokens });
      if (path === revokePath && init?.method === 'DELETE') {
        if (++attempts === 1)
          return Response.json({ error: 'Could not revoke token' }, { status: 503 });
        tokens = [defaultToken, limited];
        return Response.json({ revoked: runner.id });
      }
      throw new Error(`Unexpected HQ request ${path}`);
    });

    render(<MachineTokensPanel now={now} />);
    const panel = within(await screen.findByRole('region', { name: 'Machine tokens' }));
    expect(panel.getByText(/^Every machine needs one of these/)).toBeVisible();
    const rows = panel.getAllByRole('listitem');
    const target = within(rows[0]!);
    expect(rows[0]).toHaveTextContent('CI runner');
    expect(rows[0]).toHaveTextContent(/Expired · used/);
    expect(target.queryByText('remote shell')).toBeNull();
    expect(rows[1]).toHaveTextContent('Unnamed');
    expect(rows[1]).toHaveTextContent('No expiry · never used');
    expect(rows[1]).toHaveTextContent('remote shell');
    expect(rows[2]).toHaveTextContent(`Expires ${new Date(expiresAt).toLocaleDateString()}`);
    expect(rows[2]).toHaveTextContent('remote shell');

    fireEvent.click(target.getByRole('button', { name: 'Revoke' }));
    fireEvent.click(target.getByRole('button', { name: 'Keep' }));
    expect(fetchHq.mock.calls.some(([, init]) => init?.method === 'DELETE')).toBe(false);
    fireEvent.click(target.getByRole('button', { name: 'Revoke' }));
    const revoke = target.getByRole('button', { name: 'Revoke CI runner' });
    fireEvent.click(revoke);
    expect(await target.findByRole('alert')).toHaveTextContent('Could not revoke token');
    expect(revoke).toBeEnabled();
    await act(async () => fireEvent.click(revoke));

    expect(panel.queryByText('CI runner')).toBeNull();
    expect(panel.getByText('Maintenance')).toBeVisible();
    expect(panel.getByText('Unnamed')).toBeVisible();
    expect(fetchHq.mock.calls.filter(([, init]) => init?.method === 'DELETE')).toEqual([
      [revokePath, expect.objectContaining({ method: 'DELETE' })],
      [revokePath, expect.objectContaining({ method: 'DELETE' })],
    ]);
  });

  it('keeps the panel hidden when an earlier refresh completes after a refused refresh', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    let complete!: (response: Response) => void;
    const slow = new Promise<Response>((resolve) => {
      complete = resolve;
    });
    fetchHq
      .mockResolvedValueOnce(Response.json({ tokenMode: true, tokens: [runner] }))
      .mockReturnValueOnce(slow)
      .mockResolvedValueOnce(Response.json({ error: 'Admin access required' }, { status: 403 }))
      .mockResolvedValueOnce(Response.json({ tokenMode: false, tokens: [] }));

    render(<MachineTokensPanel now={now} />);
    expect(await screen.findByText('CI runner')).toBeVisible();
    await act(async () => vi.advanceTimersByTimeAsync(60_000));
    expect(screen.queryByRole('region', { name: 'Machine tokens' })).toBeNull();
    await act(async () => complete(Response.json({ tokenMode: true, tokens: [runner] })));
    expect(screen.queryByRole('region', { name: 'Machine tokens' })).toBeNull();
    await act(async () => vi.advanceTimersByTimeAsync(30_000));
    expect(screen.getByText(/^HQ is open:/)).toBeVisible();
    expect(screen.getByText('No machine token yet.')).toBeVisible();
    expect(fetchHq.mock.calls.map(([path]) => path)).toEqual([route, route, route, route]);
  });
});
