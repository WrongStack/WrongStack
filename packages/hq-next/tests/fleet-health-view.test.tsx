// @vitest-environment jsdom

import '@testing-library/jest-dom/vitest';
import { act, cleanup, render, screen, within } from '@testing-library/react';
import type { HqHealthPoint, HqMachineRecord, HqSnapshot } from '@wrongstack/hq';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import HealthPage from '../src/app/(desk)/fleet/health/page';
import { FleetHealthView } from '../src/features/machines/fleet-health-view';
import { resetHqLocalPrefs } from '../src/hq/data/local-prefs';
import { useHqStore } from '../src/hq/data/store';
import { setFleetScope } from '../src/lib/use-scope';
import { snapshot, snapshotWithClient, T0 } from './hq/fixtures/hq';

const fetchHq = vi.fn<(path: string) => Promise<Response>>();
const fetchHealth = vi.fn<() => Promise<Response>>();
const GiB = 1024 ** 3;
const refreshMs = 5 * 60_000;

const health: NonNullable<HqMachineRecord['health']> = {
  platform: 'linux',
  arch: 'x64',
  cpuCount: 4,
  memTotalBytes: 16 * GiB,
  memAvailableBytes: 8 * GiB,
  osUptimeSec: 3600,
  processRssBytes: GiB,
  diskTotalBytes: 100 * GiB,
  diskFreeBytes: 8 * GiB,
  reportedAt: T0,
};

function fleet(): HqSnapshot {
  const client = snapshotWithClient('client-1').clients[0]!;
  return {
    ...snapshot(),
    clients: [
      { ...client, hostname: 'lab' },
      { ...client, clientId: 'client-2', machineId: 'machine-2', hostname: 'desk' },
    ],
    machines: [
      {
        machineId: 'machine-1',
        hostname: 'lab',
        clientCount: 1,
        sessionCount: 0,
        agentCount: 0,
        projectIds: ['project-1'],
        lastActivityAt: T0,
        health,
        healthProblems: ['disk'],
      },
    ],
  };
}

function overview(key: string, from: number, to: number, memory: number): Response {
  const points: HqHealthPoint[] = Array.from({ length: 9 }, (_, i) => ({
    key,
    at: new Date(Date.parse(T0) - (8 - i) * 6 * 3_600_000).toISOString(),
    memUsedPct: memory + i,
    diskFreeBytes: (from + ((to - from) * i) / 8) * GiB,
    diskTotalBytes: 100 * GiB,
    cpuCount: 4,
  }));
  return Response.json({ machines: [{ key, points }] });
}

beforeEach(() => {
  useHqStore.setState(useHqStore.getInitialState(), true);
  resetHqLocalPrefs();
  fetchHealth.mockReset();
  fetchHq.mockReset();
  fetchHq.mockImplementation(async (path) => {
    if (path === '/api/machines/health-overview') return fetchHealth();
    if (path === '/api/alerts') return Response.json({ active: [] });
    if (path.startsWith('/api/events?type=')) return Response.json({ events: [] });
    throw new Error(`Unexpected HQ request ${path}`);
  });
  vi.stubGlobal('fetch', fetchHq);
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('Fleet Health', () => {
  it('distinguishes loading from an empty fleet, then shows disk outlook and filters rows by scope', async () => {
    fetchHealth.mockResolvedValueOnce(overview('host:lab', 30, 10, 40));
    await act(async () => {
      render(<HealthPage />);
    });
    expect(useHqStore.getState().activeView).toBe('health');
    expect(screen.getByText('Waiting for fleet data…')).toBeVisible();
    act(() => useHqStore.setState({ snapshot: snapshot() }));
    expect(screen.getByRole('heading', { name: 'No machine has reported yet' })).toBeVisible();
    act(() => useHqStore.setState({ snapshot: fleet() }));

    expect(screen.getByRole('heading', { name: '1 machine fills up within a week' })).toBeVisible();
    const table = within(screen.getByRole('table'));
    const lab = within(table.getByRole('row', { name: /lab, online/ }));
    expect(lab.getByRole('link', { name: 'lab, online' }).getAttribute('href')).toMatch(
      /^\/fleet\/machines\/?\?machine=host%3Alab$/,
    );
    expect(lab.getByRole('cell', { name: /^8 GB\s*·\s*8%$/ })).toBeVisible();
    expect(lab.getByRole('cell', { name: '44% · 48%' })).toBeVisible();
    expect(lab.getByText(/low on disk space/)).toBeVisible();
    expect(table.getByRole('row', { name: /desk, online.*No reading yet/ })).toBeVisible();
    expect(table.getAllByRole('row')[1]).toHaveTextContent('lab');

    act(() => setFleetScope({ kind: 'machine', id: 'host:desk' }));
    expect(screen.getByRole('heading', { name: 'No disk is filling up' })).toBeVisible();
    expect(table.queryByRole('row', { name: /lab, online/ })).toBeNull();
    expect(table.getByRole('link', { name: 'desk, online' })).toBeVisible();
    expect(fetchHealth).toHaveBeenCalledOnce();
  });

  it('keeps the most recent forecast when an older polling response arrives late', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    let finishOlder!: (response: Response) => void;
    const older = new Promise<Response>((resolve) => {
      finishOlder = resolve;
    });
    fetchHealth
      .mockResolvedValueOnce(overview('host:lab', 20, 20, 20))
      .mockReturnValueOnce(older)
      .mockResolvedValueOnce(overview('host:lab', 30, 10, 40));
    useHqStore.setState({ snapshot: fleet() });

    render(<FleetHealthView />);
    expect(await screen.findByRole('cell', { name: '24% · 28%' })).toBeVisible();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(refreshMs);
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(refreshMs);
    });
    expect(screen.getByRole('heading', { name: '1 machine fills up within a week' })).toBeVisible();

    await act(async () => finishOlder(overview('host:lab', 20, 20, 30)));

    expect(screen.getByRole('heading', { name: '1 machine fills up within a week' })).toBeVisible();
    expect(screen.getByRole('cell', { name: '44% · 48%' })).toBeVisible();
    expect(screen.queryByRole('cell', { name: '34% · 38%' })).toBeNull();
  });

  it('can show a slow response while the next poll is still pending', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    let finishFirst!: (response: Response) => void;
    let finishSecond!: (response: Response) => void;
    fetchHealth
      .mockReturnValueOnce(
        new Promise((resolve) => {
          finishFirst = resolve;
        }),
      )
      .mockReturnValueOnce(
        new Promise((resolve) => {
          finishSecond = resolve;
        }),
      );
    useHqStore.setState({ snapshot: fleet() });

    render(<FleetHealthView />);
    expect(screen.getByText('Not enough history yet')).toBeVisible();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(refreshMs);
    });
    expect(fetchHealth).toHaveBeenCalledTimes(2);
    await act(async () => finishFirst(overview('host:lab', 20, 20, 20)));
    expect(screen.getByRole('cell', { name: '24% · 28%' })).toBeVisible();
    await act(async () => finishSecond(overview('host:lab', 30, 10, 40)));
    expect(screen.getByRole('cell', { name: '44% · 48%' })).toBeVisible();
  });

  it('describes current-only readings on initial failure and marks cached history after a later failure', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    fetchHealth
      .mockResolvedValueOnce(Response.json({ error: 'History unavailable' }, { status: 503 }))
      .mockResolvedValueOnce(overview('host:lab', 30, 10, 40))
      .mockResolvedValueOnce(Response.json({ error: 'Refresh unavailable' }, { status: 503 }));
    useHqStore.setState({ snapshot: fleet() });

    render(<FleetHealthView />);
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Showing the current readings only.',
    );
    expect(screen.getByRole('cell', { name: /^8 GB\s*·\s*8%$/ })).toBeVisible();
    expect(screen.queryByRole('cell', { name: '44% · 48%' })).toBeNull();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(refreshMs);
    });
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.getByRole('cell', { name: '44% · 48%' })).toBeVisible();

    await act(async () => {
      await vi.advanceTimersByTimeAsync(refreshMs);
    });
    expect(screen.getByRole('alert')).toHaveTextContent(
      'Showing the last loaded history and current readings.',
    );
    expect(screen.getByRole('cell', { name: '44% · 48%' })).toBeVisible();
    expect(screen.getByRole('cell', { name: /^8 GB\s*·\s*8%$/ })).toBeVisible();
  });
});
