// @vitest-environment jsdom

import '@testing-library/jest-dom/vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import type { HqTimeseriesSample } from '@wrongstack/hq';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CostView } from '../src/features/telemetry/cost-view';
import { TrendsView } from '../src/features/telemetry/trends-view';
import { resetHqLocalPrefs } from '../src/hq/data/local-prefs';
import { useHqStore } from '../src/hq/data/store';
import { setFleetScope } from '../src/lib/use-scope';
import { snapshotWithClient, T0 } from './hq/fixtures/hq';

const navigation = vi.hoisted(() => ({
  params: new URLSearchParams(),
  router: { replace: vi.fn() },
}));

vi.mock('next/navigation', () => ({
  useRouter: () => navigation.router,
  usePathname: () => '/telemetry/trends/',
  useSearchParams: () => navigation.params,
}));

const fetchHq = vi.fn<(path: string) => Promise<Response>>();
const minute = 60_000;
const time = Date.parse(T0);
const sample = (overrides: Partial<HqTimeseriesSample> = {}): HqTimeseriesSample => ({
  ts: time,
  costUsd: 12.5,
  inputTokens: 200,
  outputTokens: 100,
  toolCalls: 7,
  byModel: { 'fleet-model': { costUsd: 12.5, inputTokens: 200, outputTokens: 100 } },
  ...overrides,
});

beforeEach(() => {
  const fleet = snapshotWithClient('client-1');
  useHqStore.setState(useHqStore.getInitialState(), true);
  useHqStore.setState({
    snapshot: {
      ...fleet,
      clients: fleet.clients.map((client) => ({ ...client, hostname: 'desk' })),
      machineLabels: { 'host:desk': ['release'], 'host:lab': ['support'] },
      projects: [
        {
          projectId: 'project-1',
          projectName: 'Delivery',
          projectRootDisplay: '/tmp/project',
          machineIds: ['machine-1'],
          activeClients: 1,
          activeSessions: 0,
          activeSubagents: 0,
          totalCostUsd: 0,
          lastActivityAt: T0,
          status: 'idle',
        },
      ],
    },
  });
  navigation.params = new URLSearchParams();
  navigation.router.replace.mockReset();
  resetHqLocalPrefs();
  fetchHq.mockReset();
  vi.stubGlobal('fetch', fetchHq);
  vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'] });
  vi.setSystemTime(time);
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('Trends', () => {
  it('clears the previous charts and breakdown when the newly scoped request is pending or fails', async () => {
    let finishScoped!: (response: Response) => void;
    const pending = new Promise<Response>((resolve) => {
      finishScoped = resolve;
    });
    fetchHq
      .mockResolvedValueOnce(Response.json({ samples: [sample()] }))
      .mockReturnValueOnce(pending)
      .mockResolvedValueOnce(
        Response.json({
          samples: [
            {
              ts: time,
              costUsd: 3.25,
              inputTokens: 30,
              outputTokens: 20,
              toolCalls: 2,
            },
          ],
        }),
      );

    render(<TrendsView />);
    expect(await screen.findByRole('img', { name: /^Cost: \$12\.50/ })).toBeVisible();
    expect(screen.getByText('fleet-model')).toBeVisible();
    act(() => setFleetScope({ kind: 'project', id: 'project-1' }));

    expect(screen.getByText(/Only Delivery\./)).toBeVisible();
    expect(screen.getByText('Loading the series…')).toBeVisible();
    expect(screen.queryByRole('img', { name: /^Cost:/ })).toBeNull();
    expect(screen.queryByText('fleet-model')).toBeNull();
    await act(async () =>
      finishScoped(Response.json({ error: 'History unavailable' }, { status: 503 })),
    );
    expect(screen.getByRole('alert')).toHaveTextContent('History unavailable');
    expect(screen.queryByRole('img', { name: /^Cost:/ })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Refresh trends' }));
    expect(await screen.findByRole('img', { name: /^Cost: \$3\.25/ })).toBeVisible();
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.queryByText('fleet-model')).toBeNull();
    expect(fetchHq.mock.calls.map(([path]) => path)).toEqual([
      '/api/trends/cost',
      '/api/trends/cost?projectId=project-1',
      '/api/trends/cost?projectId=project-1',
    ]);
  });

  it('keeps the successful window fixed when a poll crosses the bucket boundary and fails', async () => {
    navigation.params = new URLSearchParams('range=1h');
    vi.setSystemTime(time + 4 * minute + 50_000);
    fetchHq
      .mockResolvedValueOnce(Response.json({ samples: [sample({ ts: time - 55 * minute })] }))
      .mockResolvedValueOnce(Response.json({ error: 'History unavailable' }, { status: 503 }));

    render(<TrendsView />);
    expect(await screen.findByRole('img', { name: /^Cost: \$12\.50/ })).toBeVisible();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(30_000);
    });

    expect(screen.getByRole('alert')).toHaveTextContent('History unavailable');
    expect(screen.getByRole('img', { name: /^Cost: \$12\.50/ })).toBeVisible();
    expect(screen.queryByText(/No cost, token or tool activity/)).toBeNull();
  });

  it('extends the time window through the URL and sums only machines in the chosen label', async () => {
    setFleetScope({ kind: 'label', id: 'release' });
    navigation.params = new URLSearchParams('range=1h&view=chart');
    fetchHq.mockResolvedValueOnce(
      Response.json({
        samples: [
          sample({
            ts: time - 180 * minute,
            byMachine: {
              'host:desk': { costUsd: 2.5, inputTokens: 50, outputTokens: 25, toolCalls: 2 },
              'host:lab': { costUsd: 10, inputTokens: 150, outputTokens: 75, toolCalls: 5 },
            },
          }),
        ],
      }),
    );

    const view = render(<TrendsView />);
    expect(await screen.findByText(/The last recorded activity was/)).toBeVisible();
    expect(screen.getByRole('heading', { name: 'Last hour' })).toBeVisible();
    fireEvent.click(screen.getByRole('radio', { name: '6h' }));
    expect(navigation.router.replace).toHaveBeenLastCalledWith(
      '/telemetry/trends/?range=6h&view=chart',
      { scroll: false },
    );
    navigation.params = new URLSearchParams('range=6h&view=chart');
    view.rerender(<TrendsView />);
    expect(screen.getByRole('heading', { name: 'Last 6 hours' })).toBeVisible();
    expect(screen.getByRole('img', { name: /^Cost: \$2\.50/ })).toBeVisible();
    expect(screen.getByRole('img', { name: /^Tokens: 50 in · 25 out/ })).toBeVisible();
    expect(screen.getByRole('img', { name: /^Tool calls: 2/ })).toBeVisible();
    expect(screen.queryByText('fleet-model')).toBeNull();
    expect(fetchHq.mock.calls.map(([path]) => path)).toEqual(['/api/trends/cost']);
  });
});

it('keeps the Cost summary tied to the selected machine while using the shared series loader', async () => {
  let finishMachine!: (response: Response) => void;
  const pending = new Promise<Response>((resolve) => {
    finishMachine = resolve;
  });
  fetchHq
    .mockResolvedValueOnce(Response.json({ samples: [sample()] }))
    .mockReturnValueOnce(pending);

  render(<CostView />);
  expect(await screen.findByText(/\$12\.50 in the last 24 hours/)).toBeVisible();
  act(() => setFleetScope({ kind: 'machine', id: 'host:desk' }));
  expect(screen.getByText('Loading the last 24 hours…')).toBeVisible();
  expect(screen.queryByText(/\$12\.50 in the last 24 hours/)).toBeNull();

  await act(async () =>
    finishMachine(
      Response.json({
        samples: [{ ts: time, costUsd: 4, inputTokens: 60, outputTokens: 40, toolCalls: 2 }],
      }),
    ),
  );
  expect(screen.getByText(/\$4\.00 in the last 24 hours, 100 tokens/)).toBeVisible();
  expect(fetchHq.mock.calls.map(([path]) => path)).toEqual([
    '/api/trends/cost',
    '/api/trends/cost?machineKey=host%3Adesk',
  ]);
});
