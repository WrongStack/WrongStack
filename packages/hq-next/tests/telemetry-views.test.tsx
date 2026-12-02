// @vitest-environment jsdom

import '@testing-library/jest-dom/vitest';
import { Blob as NodeBlob } from 'node:buffer';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import type {
  HqBrainEventPayload,
  HqMcpServerHealth,
  HqProjectRecord,
  HqSessionHistoryEntry,
} from '@wrongstack/hq';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BrainView } from '../src/features/brain/brain-view';
import { McpView } from '../src/features/mcp/mcp-view';
import { SessionsView } from '../src/features/telemetry/sessions-view';
import { resetHqLocalPrefs } from '../src/hq/data/local-prefs';
import { useHqStore } from '../src/hq/data/store';
import { setFleetScope } from '../src/lib/use-scope';
import { event, snapshotWithClient, T0 } from './hq/fixtures/hq';

const navigation = vi.hoisted(() => ({
  pathname: '/telemetry/brain/',
  params: new URLSearchParams(),
  router: { replace: vi.fn() },
}));

vi.mock('next/navigation', () => ({
  useRouter: () => navigation.router,
  usePathname: () => navigation.pathname,
  useSearchParams: () => navigation.params,
}));

const fetchHq = vi.fn<(path: string, init?: RequestInit) => Promise<Response>>();

function project(projectId: string, projectName: string): HqProjectRecord {
  return {
    projectId,
    projectName,
    projectRootDisplay: '/tmp/project',
    machineIds: ['machine-1'],
    activeClients: 1,
    activeSessions: 0,
    activeSubagents: 0,
    totalCostUsd: 0,
    lastActivityAt: T0,
    status: 'idle',
  };
}

beforeEach(() => {
  navigation.pathname = '/telemetry/brain/';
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
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function historyEntry(overrides: Partial<HqSessionHistoryEntry> = {}): HqSessionHistoryEntry {
  return {
    sessionId: 'session-ok',
    projectId: 'project-1',
    projectName: 'Delivery',
    machineKey: 'host:desk',
    hostname: 'desk',
    clientKind: 'cli',
    startedAt: T0,
    lastActivityAt: T0,
    endedAt: T0,
    outcome: 'ended',
    lastStatus: 'idle',
    costUsd: 1,
    tokensIn: 100,
    tokensOut: 200,
    toolCalls: 2,
    agents: 1,
    models: ['fixture-model'],
    ...overrides,
  };
}

const otherSession = historyEntry({
  sessionId: 'session-other',
  projectId: 'project-2',
  projectName: 'Support',
  hostname: 'lab',
  machineKey: 'host:lab',
});

describe('Sessions', () => {
  beforeEach(() => {
    const snapshot = snapshotWithClient('client-1');
    useHqStore.setState({
      snapshot: {
        ...snapshot,
        projects: [project('project-1', 'Delivery'), project('project-2', 'Support')],
        machineLabels: { 'host:desk': ['release'], 'host:lab': ['support'] },
      },
    });
  });

  it('hides the old scope and its CSV while a new project history is loading or has failed', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    let finishScoped!: (response: Response) => void;
    const pending = new Promise<Response>((resolve) => {
      finishScoped = resolve;
    });
    fetchHq
      .mockResolvedValueOnce(Response.json({ sessions: [historyEntry(), otherSession] }))
      .mockReturnValueOnce(pending)
      .mockResolvedValueOnce(Response.json({ sessions: [historyEntry()] }));

    render(<SessionsView />);
    expect(await screen.findByText('Support')).toBeVisible();
    expect(screen.getByRole('button', { name: /Download these 2 sessions as CSV/ })).toBeVisible();

    act(() => setFleetScope({ kind: 'project', id: 'project-1' }));
    expect(screen.getByText('Reading the session history…')).toBeVisible();
    expect(screen.queryByText('Support')).toBeNull();
    expect(screen.queryByRole('button', { name: /Download/ })).toBeNull();

    await act(async () =>
      finishScoped(Response.json({ error: 'History unavailable' }, { status: 503 })),
    );
    expect(
      screen.getByText(/The session history could not be read: .*History unavailable/),
    ).toBeVisible();
    expect(screen.queryByText('Support')).toBeNull();
    expect(screen.queryByRole('button', { name: /Download/ })).toBeNull();

    await act(async () => {
      await vi.advanceTimersByTimeAsync(30_000);
    });
    expect(screen.getByText('Delivery')).toBeVisible();
    expect(screen.queryByText('Support')).toBeNull();
    expect(fetchHq.mock.calls.map(([path]) => path)).toEqual([
      '/api/sessions/history?limit=500',
      '/api/sessions/history?projectId=project-1&limit=500',
      '/api/sessions/history?projectId=project-1&limit=500',
    ]);
  });

  it('keeps a poll that outlasts the interval, and never runs two at once', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    let finishSlow!: (response: Response) => void;
    const slow = new Promise<Response>((resolve) => {
      finishSlow = resolve;
    });
    const never = new Promise<Response>(() => {});
    fetchHq
      .mockResolvedValueOnce(Response.json({ sessions: [historyEntry()] }))
      .mockReturnValueOnce(slow)
      .mockReturnValueOnce(never);

    render(<SessionsView />);
    expect(await screen.findByText('desk')).toBeVisible();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(30_000);
    });
    // A tick arrives while the first poll is still out. It must neither abandon that poll (the
    // old per-tick sequence invalidated it, so every slow reply was dropped) nor start a
    // competing request whose arrival would make this one stale.
    await act(async () => {
      await vi.advanceTimersByTimeAsync(30_000);
    });
    expect(fetchHq).toHaveBeenCalledTimes(2);

    await act(async () =>
      finishSlow(Response.json({ sessions: [historyEntry({ hostname: 'slow-desk' })] })),
    );
    expect(screen.getByText('slow-desk')).toBeVisible();
  });

  it('retries after a poll that never answers instead of freezing the panel', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    const never = new Promise<Response>(() => {});
    fetchHq
      .mockResolvedValueOnce(Response.json({ sessions: [historyEntry()] }))
      .mockReturnValueOnce(never)
      .mockResolvedValueOnce(
        Response.json({ sessions: [historyEntry({ hostname: 'recovered-desk' })] }),
      );

    render(<SessionsView />);
    expect(await screen.findByText('desk')).toBeVisible();
    // Tick 1 starts the hung poll, tick 2 waits on it, tick 3 treats it as hung and retries.
    await act(async () => {
      await vi.advanceTimersByTimeAsync(30_000);
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(30_000);
    });
    expect(fetchHq).toHaveBeenCalledTimes(2);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(30_000);
    });
    expect(fetchHq).toHaveBeenCalledTimes(3);
    expect(screen.getByText('recovered-desk')).toBeVisible();
  });

  it('cancels a poll it gives up on instead of leaking the connection', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    const never = new Promise<Response>(() => {});
    fetchHq
      .mockResolvedValueOnce(Response.json({ sessions: [historyEntry()] }))
      .mockReturnValueOnce(never)
      .mockResolvedValueOnce(
        Response.json({ sessions: [historyEntry({ hostname: 'recovered-desk' })] }),
      );

    render(<SessionsView />);
    expect(await screen.findByText('desk')).toBeVisible();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(30_000);
    });
    const hungSignal = fetchHq.mock.calls.at(-1)?.[1]?.signal;
    expect(hungSignal?.aborted).toBe(false);

    // Tick 2 waits on the hung poll; tick 3 gives up on it. The abandoned request must be
    // cancelled, or every retry leaves another socket open against a hung endpoint.
    await act(async () => {
      await vi.advanceTimersByTimeAsync(30_000);
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(30_000);
    });
    expect(hungSignal?.aborted).toBe(true);
    expect(screen.getByText('recovered-desk')).toBeVisible();
  });

  it('exports only the lost sessions shown under a label scope and releases the download URL', async () => {
    setFleetScope({ kind: 'label', id: 'release' });
    const lost = historyEntry({
      sessionId: 'session-lost',
      outcome: 'lost',
      hostname: 'lost-desk',
    });
    fetchHq.mockResolvedValueOnce(
      Response.json({ sessions: [historyEntry(), lost, otherSession] }),
    );
    const createUrl = vi.fn<typeof URL.createObjectURL>(() => 'blob:history-fixture');
    const revokeUrl = vi.fn();
    vi.stubGlobal('Blob', NodeBlob);
    vi.stubGlobal(
      'URL',
      class extends URL {
        static override createObjectURL = createUrl;
        static override revokeObjectURL = revokeUrl;
      },
    );
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});

    render(<SessionsView />);
    expect(await screen.findByText('lost-desk')).toBeVisible();
    expect(screen.getByText('desk')).toBeVisible();
    expect(screen.queryByText('Support')).toBeNull();
    fireEvent.click(screen.getByRole('checkbox', { name: 'Only sessions HQ lost' }));
    expect(screen.queryByText('desk')).toBeNull();
    expect(
      screen
        .getByRole('link', { name: 'Open the transcript of Delivery on lost-desk' })
        .getAttribute('href'),
    ).toMatch(/^\/fleet\/console\/?\?session=session-lost$/);

    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    fireEvent.click(screen.getByRole('button', { name: 'Download this session as CSV' }));
    expect(click).toHaveBeenCalledOnce();
    expect(click.mock.instances[0]).toHaveAttribute(
      'download',
      expect.stringMatching(/^wrongstack-hq-sessions-\d{4}-\d{2}-\d{2}\.csv$/),
    );
    const payload = createUrl.mock.calls[0]?.[0];
    if (!(payload instanceof Blob)) throw new Error('Expected the CSV download to use a Blob');
    expect(payload.type).toBe('text/csv;charset=utf-8');
    const csv = await payload.text();
    expect(csv.trimEnd().split('\r\n')).toHaveLength(2);
    expect(csv).toContain('session-lost');
    expect(csv).not.toContain('session-ok');
    expect(csv).not.toContain('session-other');
    await vi.runOnlyPendingTimersAsync();
    expect(revokeUrl).toHaveBeenCalledExactlyOnceWith('blob:history-fixture');
  });

  it('lets the operator clear the lost-only filter when the current history has no lost sessions', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    fetchHq
      .mockResolvedValueOnce(Response.json({ sessions: [historyEntry({ outcome: 'lost' })] }))
      .mockResolvedValueOnce(
        Response.json({ sessions: [historyEntry({ hostname: 'finished-desk' })] }),
      );
    render(<SessionsView />);
    const filter = await screen.findByRole('checkbox', { name: 'Only sessions HQ lost' });
    fireEvent.click(filter);
    expect(filter).toBeChecked();

    await act(async () => {
      await vi.advanceTimersByTimeAsync(30_000);
    });

    expect(screen.getByRole('checkbox', { name: 'Only sessions HQ lost' })).toBeChecked();
    expect(screen.getByText('No lost sessions in this scope.')).toBeVisible();
    expect(screen.queryByText('finished-desk')).toBeNull();
    fireEvent.click(filter);
    expect(screen.getByText('finished-desk')).toBeVisible();
  });
});

function brainEvent(
  id: string,
  payload: Omit<HqBrainEventPayload, 'at'>,
  elapsedMs: number,
  projectId = 'project-1',
) {
  const at = Date.parse(T0) + elapsedMs;
  return event(id, {
    type: 'brain.event',
    sessionId: 'session/delivery',
    projectId,
    timestamp: new Date(at).toISOString(),
    payload: { ...payload, at },
  });
}

describe('Brain', () => {
  beforeEach(() => {
    useHqStore.setState({
      snapshot: {
        ...snapshotWithClient('client-1'),
        projects: [project('project-1', 'Delivery'), project('project-2', 'Support')],
      },
    });
  });

  it('updates the active filter when a backfilled decision is answered live', async () => {
    navigation.params = new URLSearchParams('show=waiting');
    setFleetScope({ kind: 'project', id: 'project-1' });
    fetchHq.mockResolvedValueOnce(
      Response.json({
        events: [
          brainEvent(
            'support',
            { kind: 'decision_requested', question: 'Review the support draft?' },
            3000,
            'project-2',
          ),
          brainEvent(
            'waiting',
            { kind: 'decision_ask_human', requestId: 'r1', pending: true, tier: 'policy' },
            2000,
          ),
          brainEvent(
            'request',
            {
              kind: 'decision_requested',
              requestId: 'r1',
              question: 'Review the release draft?',
              risk: 'high',
              source: 'autonomy',
            },
            1000,
          ),
        ],
      }),
    );

    const view = render(<BrainView />);
    expect(screen.getByRole('heading', { name: 'Loading the decision history…' })).toBeVisible();
    expect(await screen.findByText('Review the release draft?')).toBeVisible();
    expect(screen.getByRole('heading', { name: '1 decision waiting on a human' })).toBeVisible();
    expect(screen.getByRole('radio', { name: /^Waiting on a human/ })).toBeChecked();
    expect(screen.getByRole('link', { name: 'Open the run' }).getAttribute('href')).toMatch(
      /^\/fleet\/console\/?\?session=session%2Fdelivery$/,
    );

    act(() =>
      useHqStore.getState().applyEvent(
        brainEvent(
          'answered',
          {
            kind: 'human_answered',
            requestId: 'r1',
            detail: 'Proceed with draft review.',
          },
          4000,
        ),
      ),
    );

    expect(screen.getByRole('heading', { name: '1 decision, none waiting' })).toBeVisible();
    expect(screen.getByText('Nothing here in the loaded history.')).toBeVisible();
    fireEvent.click(screen.getByRole('radio', { name: /^Everything/ }));
    expect(navigation.router.replace).toHaveBeenLastCalledWith('/telemetry/brain/', {
      scroll: false,
    });
    navigation.params = new URLSearchParams();
    view.rerender(<BrainView />);
    expect(screen.getByText('A human answered')).toBeVisible();
    expect(screen.getByText(/Proceed with draft review/)).toBeVisible();
    expect(screen.getByText('3 steps')).toBeVisible();
    expect(screen.queryByText('Review the support draft?')).toBeNull();
    expect(fetchHq.mock.calls.map(([path]) => path)).toEqual([
      '/api/events?type=brain.event&limit=300',
    ]);
  });

  it('shows council integrity warnings and switches to intervention history through the URL', async () => {
    navigation.params = new URLSearchParams('show=model');
    fetchHq.mockResolvedValueOnce(
      Response.json({
        events: [
          brainEvent(
            'intervention',
            {
              kind: 'intervention',
              intervened: true,
              detail: 'Requested a final check.',
            },
            7000,
          ),
          brainEvent(
            'denied',
            {
              kind: 'decision_denied',
              requestId: 'r2',
              tier: 'council',
              decision: 'deny',
              detail: 'The review is incomplete.',
            },
            5500,
          ),
          brainEvent(
            'council',
            {
              kind: 'council_resolved',
              requestId: 'r2',
              resolution: 'majority',
              seatCount: 3,
              validVoteCount: 2,
              distinctTargetCount: 1,
              totalTokens: 123,
              rounds: 2,
              judgeLabel: 'reviewer',
              judgeIsVoter: true,
              warnings: ['Repeated model in panel.'],
            },
            5000,
          ),
          brainEvent(
            'request',
            {
              kind: 'decision_requested',
              requestId: 'r2',
              question: 'Close this review?',
              risk: 'critical',
            },
            2000,
          ),
        ],
      }),
    );

    const view = render(<BrainView />);
    expect(await screen.findByText('Close this review?')).toBeVisible();
    expect(screen.getByText('Denied')).toBeVisible();
    expect(screen.getByText(/Council: 2 of 3 seats voted.*after 2 rounds/)).toBeVisible();
    expect(screen.getByText(/Only 1 distinct model behind 2 votes/)).toBeVisible();
    expect(screen.getByText('The tie-breaker reviewer had already voted.')).toBeVisible();
    expect(screen.getByText('Repeated model in panel.')).toBeVisible();
    expect(screen.queryByText('Requested a final check.')).toBeNull();

    fireEvent.click(screen.getByRole('radio', { name: /^Interventions/ }));
    expect(navigation.router.replace).toHaveBeenLastCalledWith(
      '/telemetry/brain/?show=interventions',
      { scroll: false },
    );
    navigation.params = new URLSearchParams('show=interventions');
    view.rerender(<BrainView />);
    expect(screen.getByText('Stepped in and steered the run')).toBeVisible();
    expect(screen.getByText('Requested a final check.')).toBeVisible();
    expect(screen.queryByText('Close this review?')).toBeNull();
  });
});

function mcpServer(overrides: Partial<HqMcpServerHealth> = {}): HqMcpServerHealth {
  return {
    name: 'search',
    clientId: 'client-1',
    projectId: 'project-1',
    connectionState: 'connected',
    healthState: 'healthy',
    consecutiveFailures: 0,
    failures: { transport: 0, protocol: 0, tool: 0 },
    reconnectCount: 0,
    wakeCount: 0,
    sleepCount: 0,
    restartCount: 0,
    connectionLatency: { count: 0 },
    discoveryLatency: { count: 0 },
    callLatency: { count: 0 },
    inFlightCalls: 0,
    peakInFlightCalls: 0,
    healthChecks: [],
    ...overrides,
  };
}

function mcpSnapshot() {
  const base = snapshotWithClient('client-1');
  const client = base.clients[0]!;
  return {
    ...base,
    clients: [
      { ...client, hostname: 'desk', pid: 41 },
      {
        ...client,
        clientId: 'client-2',
        hostname: 'lab',
        pid: 42,
        machineId: 'machine-2',
        projectId: 'project-2',
      },
    ],
    projects: [project('project-1', 'Delivery'), project('project-2', 'Support')],
    mcpServers: [
      mcpServer(),
      mcpServer({
        clientId: 'client-2',
        projectId: 'project-2',
        healthState: 'failed',
        connectionState: 'disconnected',
        consecutiveFailures: 3,
        lastFailureKind: 'transport',
        lastFailureAt: T0,
        failures: { transport: 3, protocol: 0, tool: 0 },
        callLatency: { count: 2, p50Ms: 300, p95Ms: 2500 },
        healthChecks: [{ name: 'call-latency-p95', passed: false, value: 2500, threshold: 1500 }],
      }),
    ],
  };
}

describe('MCP', () => {
  beforeEach(() => {
    navigation.pathname = '/system/mcp/';
  });

  it('keeps same-name servers separate and shows measurements for the selected terminal', () => {
    useHqStore.setState({ snapshot: mcpSnapshot() });
    const view = render(<McpView />);
    expect(screen.getByRole('heading', { name: '1 MCP server failing' })).toBeVisible();
    const region = screen.getByRole('region', { name: 'search details' });
    const detail = within(region);
    expect(region).toHaveTextContent('lab · pid 42');
    expect(detail.getByText(/the connection broke \(3 times in a row\)/)).toBeVisible();
    expect(detail.getByText(/p50 300 ms · p95 2.5 s/)).toBeVisible();
    const limit = within(detail.getByRole('row', { name: /Over Tool calls \(p95\)/ }));
    expect(limit.getByRole('cell', { name: '2.5 s' })).toBeVisible();
    expect(limit.getByRole('cell', { name: '1.5 s' })).toBeVisible();
    const desk = screen.getByRole('button', { name: /search.*Healthy.*desk/ });
    fireEvent.click(desk);
    expect(navigation.router.replace).toHaveBeenLastCalledWith(
      '/system/mcp/?server=client-1%3Asearch',
      { scroll: false },
    );
    navigation.params = new URLSearchParams('server=client-1%3Asearch');
    view.rerender(<McpView />);
    expect(desk).toHaveAttribute('aria-current', 'true');
    expect(detail.getByText('desk · pid 41')).toBeVisible();
    expect(detail.getByText('None recorded.')).toBeVisible();
    expect(detail.queryByRole('table')).toBeNull();
  });

  it('reflects fleet updates and keeps the selected scope when a server recovers', () => {
    render(<McpView />);
    expect(screen.getByRole('heading', { name: 'Waiting for the fleet…' })).toBeVisible();
    const snapshot = mcpSnapshot();
    act(() => useHqStore.setState({ snapshot: { ...snapshot, mcpServers: [] } }));
    expect(screen.getByRole('heading', { name: 'No MCP server reported' })).toBeVisible();
    act(() => {
      setFleetScope({ kind: 'project', id: 'project-2' });
      useHqStore.setState({ snapshot });
    });
    expect(screen.getByRole('heading', { name: '1 MCP server failing' })).toBeVisible();
    expect(screen.queryByRole('button', { name: /search.*desk/ })).toBeNull();

    act(() =>
      useHqStore.setState({
        snapshot: {
          ...snapshot,
          mcpServers: snapshot.mcpServers.map((server) =>
            server.clientId === 'client-2'
              ? mcpServer({ clientId: 'client-2', projectId: 'project-2', lastSuccessAt: T0 })
              : server,
          ),
        },
      }),
    );
    expect(screen.getByRole('heading', { name: 'All MCP servers answering' })).toBeVisible();
    expect(screen.getByRole('button', { name: /search.*Healthy.*lab/ })).toHaveAttribute(
      'aria-current',
      'true',
    );
    expect(screen.queryByRole('button', { name: /search.*desk/ })).toBeNull();
  });
});
