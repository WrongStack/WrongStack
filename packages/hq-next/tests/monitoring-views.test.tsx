// @vitest-environment jsdom

import '@testing-library/jest-dom/vitest';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import type { HqAlert } from '@wrongstack/hq';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AlertsView } from '../src/features/alerts/alerts-view';
import { OverviewView } from '../src/features/overview/overview-view';
import { resetHqLocalPrefs } from '../src/hq/data/local-prefs';
import { useHqStore } from '../src/hq/data/store';
import { liveSnapshot, snapshot, snapshotWithClient, T0 } from './hq/fixtures/hq';

const navigation = vi.hoisted(() => ({
  pathname: '/inbox/alerts/',
  params: new URLSearchParams(),
  router: { push: vi.fn(), replace: vi.fn() },
}));

vi.mock('next/navigation', () => ({
  useRouter: () => navigation.router,
  usePathname: () => navigation.pathname,
  useSearchParams: () => navigation.params,
}));

const fetchHq = vi.fn<(path: string, init?: RequestInit) => Promise<Response>>();

beforeEach(() => {
  navigation.params = new URLSearchParams();
  vi.clearAllMocks();
  useHqStore.setState(useHqStore.getInitialState(), true);
  resetHqLocalPrefs();
  fetchHq.mockReset();
  vi.stubGlobal('fetch', fetchHq);
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('Overview', () => {
  beforeEach(() => {
    fetchHq.mockImplementation(async (path) => {
      if (path === '/api/alerts') return Response.json({ active: [] });
      if (path.startsWith('/api/events?type=')) return Response.json({ events: [] });
      if (path === '/api/system/health') {
        return Response.json({
          status: 'degraded',
          uptime: { serverTime: T0, eventLogSize: 0 },
          stores: { events: 'ok', timeseries: 'degraded', kanban: 'ok' },
          connections: { total: 1, active: 1, stale: 0 },
        });
      }
      if (path === '/api/health/mailbox') return Response.json({ gatewayCount: 0, gateways: [] });
      throw new Error(`Unexpected HQ request ${path}`);
    });
  });

  it('shows first-machine setup when connected to an empty fleet', async () => {
    useHqStore.setState({ connected: true, snapshot: snapshot() });

    await act(async () => {
      render(<OverviewView />);
    });

    expect(screen.getByRole('heading', { name: 'No machine is connected yet' })).toBeVisible();
    expect(screen.getByRole('heading', { name: 'Connect your first machine' })).toBeVisible();
    expect(screen.queryByRole('heading', { name: 'Running now' })).toBeNull();
  });

  it('opens the exact agent or session selected and keeps the last snapshot on reconnect', async () => {
    const live = liveSnapshot('session-1', ['reviewer', 'builder']);
    const session = live.liveSessions![0]!;
    useHqStore.setState({
      connected: true,
      snapshot: {
        ...live,
        clients: snapshotWithClient('client-1').clients,
        liveSessions: [
          {
            ...session,
            agents: session.agents.map((agent) => ({
              ...agent,
              status: agent.id === 'reviewer' ? 'error' : 'running',
            })),
          },
        ],
      },
    });

    render(<OverviewView />);
    expect(screen.getByRole('heading', { name: '1 thing needs you' })).toBeVisible();
    expect(await screen.findByText('Degraded: timeseries store')).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: /agent-reviewer stopped with an error/ }));
    expect(useHqStore.getState()).toMatchObject({
      selectedSessionId: 'session-1',
      selectedAgentId: 'reviewer',
    });
    expect(navigation.router.push).toHaveBeenLastCalledWith('/fleet/console/');

    const running = screen.getByRole('article');
    fireEvent.click(within(running).getByRole('button', { name: /agent-builder/ }));
    expect(useHqStore.getState()).toMatchObject({
      selectedSessionId: 'session-1',
      selectedAgentId: 'builder',
    });
    fireEvent.click(within(running).getByRole('button', { name: /Project 1/ }));
    expect(useHqStore.getState()).toMatchObject({
      selectedSessionId: 'session-1',
      selectedAgentId: null,
    });
    expect(navigation.router.push).toHaveBeenCalledTimes(3);

    act(() => useHqStore.setState({ connected: false }));
    expect(screen.getByRole('heading', { name: 'Reconnecting to HQ' })).toBeVisible();
    expect(within(running).getByRole('button', { name: /agent-builder/ })).toBeVisible();
  });
});

const firstFiredAt = Date.parse(T0);
const firing: HqAlert = {
  id: 'active-cost',
  ruleId: 'fleet-cost-threshold',
  severity: 'warn',
  message: 'Current spend is above threshold.',
  firstFiredAt,
  lastFiredAt: firstFiredAt + 60_000,
};
const pastCost = { ...firing, id: 'past-cost', message: 'Earlier spend warning.' };
const pastMachines: HqAlert = {
  ...firing,
  id: 'past-machines',
  ruleId: 'all-machines-stale',
  message: 'Earlier machine outage.',
};

describe('Alerts', () => {
  it('filters only past episodes and keeps the loaded list on a failed refresh', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    let failed = false;
    fetchHq.mockImplementation(async (path) => {
      if (path === '/api/alerts?limit=500') {
        return failed
          ? Response.json({ error: 'History temporarily unavailable' }, { status: 503 })
          : Response.json({ active: [firing], history: [firing, pastCost, pastMachines] });
      }
      if (path === '/api/alerts/settings') return Response.json({ snoozes: {} });
      throw new Error(`Unexpected HQ request ${path}`);
    });

    const view = render(<AlertsView />);
    expect(await screen.findByText(pastCost.message)).toBeVisible();
    expect(screen.getByText(pastMachines.message)).toBeVisible();
    fireEvent.click(screen.getByRole('radio', { name: /Every machine went quiet/ }));
    expect(navigation.router.replace).toHaveBeenLastCalledWith(
      '/inbox/alerts/?rule=all-machines-stale',
      { scroll: false },
    );
    navigation.params = new URLSearchParams('rule=all-machines-stale');
    view.rerender(<AlertsView />);

    expect(screen.queryByText(pastCost.message)).toBeNull();
    expect(screen.getByText(firing.message)).toBeVisible();
    expect(screen.getByText(pastMachines.message)).toBeVisible();

    failed = true;
    await act(async () => {
      await vi.advanceTimersByTimeAsync(15_000);
    });
    expect(screen.getByRole('alert')).toHaveTextContent('Showing what was loaded before.');
    expect(screen.getByText(pastMachines.message)).toBeVisible();
    expect(screen.getByText(firing.message)).toBeVisible();

    failed = false;
    await act(async () => {
      await vi.advanceTimersByTimeAsync(15_000);
    });
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.getByRole('radio', { name: /Every machine went quiet/ })).toBeChecked();
  });

  it('mutes and unmutes the selected rule while leaving its active episode visible', async () => {
    const snoozePath = '/api/alerts/rules/fleet-cost-threshold/snooze';
    const until = Date.now() + 3_600_000;
    let snoozes: Record<string, number> = {};
    fetchHq.mockImplementation(async (path, init) => {
      if (path === '/api/alerts?limit=500') return Response.json({ active: [firing], history: [] });
      if (path === '/api/alerts/settings') return Response.json({ snoozes });
      if (path === snoozePath && init?.method === 'POST') {
        snoozes = { [firing.ruleId]: until };
        return Response.json({ until });
      }
      if (path === snoozePath && init?.method === 'DELETE') {
        snoozes = {};
        return Response.json({ unsnoozed: true });
      }
      throw new Error(`Unexpected HQ request ${path}`);
    });

    render(<AlertsView />);
    const active = within(await screen.findByRole('region', { name: 'Firing now' }));
    fireEvent.click(active.getByRole('button', { name: '1 hour' }));
    const unmute = await active.findByRole('button', { name: 'Unmute' });
    expect(active.getByText(firing.message)).toBeVisible();
    expect(active.getByText(/Muted — no notifications until/)).toBeVisible();
    fireEvent.click(unmute);
    expect(await active.findByRole('button', { name: '1 hour' })).toBeEnabled();
    expect(active.getByText(firing.message)).toBeVisible();
    expect(fetchHq.mock.calls.filter(([path]) => path === snoozePath)).toEqual([
      [
        snoozePath,
        expect.objectContaining({ method: 'POST', body: JSON.stringify({ minutes: 60 }) }),
      ],
      [snoozePath, expect.objectContaining({ method: 'DELETE' })],
    ]);
  });
});
