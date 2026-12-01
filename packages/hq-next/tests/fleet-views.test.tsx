// @vitest-environment jsdom

import '@testing-library/jest-dom/vitest';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import type { HqProjectRecord, HqSessionHistoryEntry, HqSnapshot } from '@wrongstack/hq';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MobileShell } from '../src/components/mobile-shell';
import { MachinesView } from '../src/features/machines/machines-view';
import { MobileFleetView } from '../src/features/machines/mobile-fleet-view';
import { ProjectsView } from '../src/features/projects/projects-view';
import { resetHqLocalPrefs } from '../src/hq/data/local-prefs';
import { useHqStore } from '../src/hq/data/store';
import { setFleetScope } from '../src/lib/use-scope';
import { commandEntry, liveSnapshot, snapshotWithClient, T0 } from './hq/fixtures/hq';

const navigation = vi.hoisted(() => ({
  pathname: '/fleet/projects/',
  params: new URLSearchParams(),
  router: { push: vi.fn(), replace: vi.fn() },
}));

vi.mock('next/navigation', () => ({
  useRouter: () => navigation.router,
  usePathname: () => navigation.pathname,
  useSearchParams: () => navigation.params,
}));

const fetchHq = vi.fn<(path: string, init?: RequestInit) => Promise<Response>>();

const project: HqProjectRecord = {
  projectId: 'project-1',
  projectName: 'Delivery',
  projectRootDisplay: '/tmp/delivery',
  machineIds: ['machine-1', 'machine-2'],
  activeClients: 2,
  activeSessions: 1,
  activeSubagents: 1,
  totalCostUsd: 1.25,
  lastActivityAt: T0,
  status: 'active',
};

function fleetSnapshot(): HqSnapshot {
  const live = liveSnapshot('session-1', ['reviewer']);
  const client = snapshotWithClient('client-1').clients[0]!;
  return {
    ...live,
    hqVersion: '1.3.0',
    clients: [
      { ...client, hostname: 'desk', version: '1.3.0', capabilities: ['session.start'] },
      {
        ...client,
        clientId: 'client-2',
        machineId: 'machine-2',
        hostname: 'lab',
        version: '1.2.0',
        capabilities: ['session.start'],
      },
    ],
    projects: [project],
    machineLabels: { 'host:desk': ['daily'], 'host:lab': ['build'] },
    offlineMachines: [
      {
        key: 'host:retired',
        hostname: 'retired',
        machineIds: ['machine-retired'],
        projects: [{ projectId: 'project-archive', projectName: 'Archive' }],
        firstSeenAt: T0,
        lastSeenAt: T0,
        lastVersion: '1.0.0',
      },
    ],
  };
}

function attentionResponse(path: string): Response | undefined {
  if (path === '/api/alerts') return Response.json({ active: [] });
  if (path.startsWith('/api/events?type=')) return Response.json({ events: [] });
  return undefined;
}

beforeEach(() => {
  navigation.pathname = '/fleet/projects/';
  navigation.params = new URLSearchParams();
  vi.clearAllMocks();
  useHqStore.setState(useHqStore.getInitialState(), true);
  resetHqLocalPrefs();
  fetchHq.mockReset();
  vi.stubGlobal('fetch', fetchHq);
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function startSessionRequests(): unknown[] {
  return fetchHq.mock.calls
    .filter(([path, init]) => path === '/api/command' && init?.method === 'POST')
    .map(([, init]) => JSON.parse(String(init?.body)));
}

describe('Projects', () => {
  beforeEach(() => {
    useHqStore.setState({ snapshot: fleetSnapshot(), connected: true });
    navigation.params = new URLSearchParams('project=project-1');
  });

  it('keeps the reviewed machine fixed when it disconnects and requires a new review to change it', async () => {
    fetchHq.mockImplementation(async (path) => {
      if (path === '/api/auth/status') return Response.json({ capabilities: ['control.execute'] });
      if (path === '/api/sessions/history?projectId=project-1&limit=8') {
        return Response.json({ sessions: [] });
      }
      if (path === '/api/command') return Response.json({ commandId: 'start-1' });
      const response = attentionResponse(path);
      if (response !== undefined) return response;
      throw new Error(`Unexpected HQ request ${path}`);
    });

    await act(async () => {
      render(<ProjectsView />);
    });
    const project = within(screen.getByRole('region', { name: 'Delivery details' }));
    fireEvent.click(project.getByRole('button', { name: 'Start a session' }));
    const dialog = within(screen.getByRole('dialog', { name: 'Start a session in Delivery' }));
    fireEvent.change(dialog.getByRole('combobox', { name: 'Machine' }), {
      target: { value: 'client-2' },
    });
    fireEvent.change(dialog.getByRole('textbox', { name: 'What should the session do?' }), {
      target: { value: '  Summarize the release notes  ' },
    });
    fireEvent.click(dialog.getByRole('button', { name: 'Review' }));
    expect(dialog.getByText('lab · CLI')).toBeVisible();
    expect(dialog.getByText('Summarize the release notes')).toBeVisible();
    expect(startSessionRequests()).toEqual([]);

    const snapshot = fleetSnapshot();
    act(() =>
      useHqStore.setState({
        snapshot: {
          ...snapshot,
          clients: snapshot.clients.map((client) =>
            client.clientId === 'client-2' ? { ...client, connected: false } : client,
          ),
        },
      }),
    );

    expect(dialog.getByText('lab · CLI')).toBeVisible();
    expect(dialog.getByRole('alert')).toHaveTextContent(/reviewed machine is no longer available/i);
    const confirm = dialog.getByRole('button', { name: 'Start session' });
    expect(confirm).toBeDisabled();
    fireEvent.click(confirm);
    expect(startSessionRequests()).toEqual([]);

    fireEvent.click(dialog.getByRole('button', { name: 'Back' }));
    expect(dialog.getByRole('textbox', { name: 'What should the session do?' })).toHaveValue(
      '  Summarize the release notes  ',
    );
    fireEvent.click(dialog.getByRole('button', { name: 'Review' }));
    expect(dialog.getByText('desk · CLI')).toBeVisible();
    fireEvent.click(dialog.getByRole('button', { name: 'Start session' }));
    expect(await dialog.findByRole('status')).toHaveTextContent('Queued');
    expect(startSessionRequests()).toEqual([
      {
        clientId: 'client-1',
        type: 'start-session',
        payload: { prompt: 'Summarize the release notes' },
      },
    ]);

    act(() =>
      useHqStore.setState({
        snapshot: {
          ...snapshot,
          clients: snapshot.clients.map((client) =>
            client.clientId === 'client-1' ? { ...client, connected: false } : client,
          ),
        },
        commandStatuses: [
          commandEntry('start-1', {
            type: 'start-session',
            status: 'acked',
            ackStatus: 'completed',
            ackMessage: 'fixture session started',
          }),
        ],
      }),
    );
    expect(dialog.getByRole('status')).toHaveTextContent(
      'Started on desk: fixture session started.',
    );
  });

  it('switches to a remembered project without mixing its history with a late live-project response', async () => {
    let finishDelivery!: (response: Response) => void;
    const delivery = new Promise<Response>((resolve) => {
      finishDelivery = resolve;
    });
    const ended: HqSessionHistoryEntry = {
      sessionId: 'old-session',
      projectId: 'project-archive',
      projectName: 'Archive',
      machineKey: 'host:retired',
      hostname: 'retired-history',
      clientKind: 'cli',
      startedAt: T0,
      lastActivityAt: T0,
      endedAt: T0,
      outcome: 'lost',
      lastStatus: 'active',
      costUsd: 0.25,
      tokensIn: 100,
      tokensOut: 200,
      toolCalls: 1,
      agents: 1,
      models: [],
    };
    fetchHq.mockImplementation(async (path) => {
      if (path === '/api/auth/status') return Response.json({ capabilities: [] });
      if (path === '/api/sessions/history?projectId=project-1&limit=8') return delivery;
      if (path === '/api/sessions/history?projectId=project-archive&limit=8') {
        return Response.json({ sessions: [ended] });
      }
      const response = attentionResponse(path);
      if (response !== undefined) return response;
      throw new Error(`Unexpected HQ request ${path}`);
    });

    const view = render(<ProjectsView />);
    await screen.findByRole('region', { name: 'Delivery details' });
    await act(async () => {});
    const detail = within(screen.getByRole('region', { name: 'Delivery details' }));
    expect(detail.getByRole('link', { name: /CLI.*idle/ }).getAttribute('href')).toMatch(
      /^\/fleet\/console\/?\?session=session-1$/,
    );
    expect(detail.queryByRole('button', { name: 'Start a session' })).toBeNull();
    fireEvent.click(detail.getByRole('button', { name: 'Scope HQ to this project' }));
    expect(detail.getByRole('button', { name: 'HQ is scoped here' })).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: /^Archive/ }));
    expect(navigation.router.replace).toHaveBeenLastCalledWith(
      '/fleet/projects/?project=project-archive',
      { scroll: false },
    );
    navigation.params = new URLSearchParams('project=project-archive');
    view.rerender(<ProjectsView />);
    const archive = within(screen.getByRole('region', { name: 'Archive details' }));
    expect(await archive.findByText('retired-history')).toBeVisible();
    expect(archive.getByText('lost')).toBeVisible();
    expect(archive.queryByRole('link', { name: 'Kanban board' })).toBeNull();
    expect(archive.queryByRole('button', { name: /Scope HQ|Start a session/ })).toBeNull();
    await act(async () => {
      finishDelivery(Response.json({ sessions: [{ ...ended, hostname: 'late-live-history' }] }));
    });
    expect(archive.getByText('retired-history')).toBeVisible();
    expect(screen.queryByText('late-live-history')).toBeNull();
  });

  it('keeps a reopened start-session form fresh when a request from the closed dialog settles', async () => {
    let finishStart!: (response: Response) => void;
    const pending = new Promise<Response>((resolve) => {
      finishStart = resolve;
    });
    fetchHq.mockImplementation(async (path) => {
      if (path === '/api/auth/status') return Response.json({ capabilities: ['control.execute'] });
      if (path === '/api/sessions/history?projectId=project-1&limit=8') {
        return Response.json({ sessions: [] });
      }
      if (path === '/api/command') return pending;
      const response = attentionResponse(path);
      if (response !== undefined) return response;
      throw new Error(`Unexpected HQ request ${path}`);
    });

    await act(async () => {
      render(<ProjectsView />);
    });
    const start = screen.getByRole('button', { name: 'Start a session' });
    const dialogName = 'Start a session in Delivery';
    fireEvent.click(start);
    const first = within(screen.getByRole('dialog', { name: dialogName }));
    fireEvent.change(first.getByRole('textbox'), {
      target: { value: 'Summarize the release notes' },
    });
    fireEvent.click(first.getByRole('button', { name: 'Review' }));
    fireEvent.click(first.getByRole('button', { name: 'Start session' }));
    expect(first.getByRole('button', { name: 'Starting…' })).toBeDisabled();
    expect(startSessionRequests()).toHaveLength(1);
    fireEvent.click(first.getByRole('button', { name: 'Close' }));
    fireEvent.click(start);

    const reopened = within(screen.getByRole('dialog', { name: dialogName }));
    expect(reopened.getByRole('textbox')).toHaveValue('');
    await act(async () => finishStart(Response.json({ commandId: 'earlier-session' })));
    expect(reopened.getByRole('textbox')).toHaveValue('');
    expect(reopened.getByRole('button', { name: 'Review' })).toBeDisabled();
    expect(reopened.queryByRole('status')).toBeNull();
  });
});

describe('Mobile HQ', () => {
  beforeEach(() => {
    navigation.pathname = '/mobile/fleet/';
    useHqStore.setState({ snapshot: fleetSnapshot(), connected: true });
  });

  it('keeps Fleet active on its project subroute and opens a machine in the mobile list', async () => {
    navigation.pathname = '/mobile/fleet/projects';
    fetchHq.mockImplementation(async (path) => machineResponses(path));

    const view = render(
      <MobileShell>
        <p>Fleet projects</p>
      </MobileShell>,
    );
    const tabs = within(screen.getByRole('navigation', { name: 'Sections' }));
    expect(tabs.getByRole('link', { name: 'Fleet' })).toHaveAttribute('aria-current', 'page');
    expect(tabs.getByRole('link', { name: 'Chat' }).getAttribute('href')).toMatch(
      /^\/mobile\/chat\/?$/,
    );
    expect(screen.getByRole('link', { name: 'Open the desktop dashboard' })).toHaveAttribute(
      'href',
      '/',
    );

    navigation.pathname = '/mobile/fleet/';
    view.rerender(
      <MobileShell>
        <MobileFleetView />
      </MobileShell>,
    );
    expect(screen.getByRole('link', { name: 'Projects' }).getAttribute('href')).toMatch(
      /^\/mobile\/fleet\/projects\/?$/,
    );
    const machines = within(screen.getByRole('list', { name: 'Machines' }));
    const lab = machines.getByRole('button', { name: /^lab/ });
    expect(lab).toHaveAttribute('aria-expanded', 'false');
    fireEvent.click(lab);
    expect(navigation.router.replace).toHaveBeenLastCalledWith(
      '/mobile/fleet/?machine=host%3Alab',
      { scroll: false },
    );
    navigation.params = new URLSearchParams('machine=host%3Alab');
    view.rerender(
      <MobileShell>
        <MobileFleetView />
      </MobileShell>,
    );
    expect(lab).toHaveAttribute('aria-expanded', 'true');
    expect(await screen.findByText('behind HQ')).toBeVisible();
    fireEvent.click(lab);
    expect(navigation.router.replace).toHaveBeenLastCalledWith('/mobile/fleet/', { scroll: false });
  });

  it('uses the phone scope and sends only counts in opted-in notifications', async () => {
    setFleetScope({ kind: 'machine', id: 'host:desk' });
    setFleetScope({ kind: 'machine', id: 'host:lab' }, 'mobile');
    const base = fleetSnapshot();
    const snapshot: HqSnapshot = {
      ...base,
      clients: base.clients.map((client) => ({ ...client, version: '1.3.0' })),
      offlineMachines: [],
      totals: { ...base.totals, unreadMailboxMessages: 3 },
    };
    useHqStore.setState({ snapshot });
    fetchHq.mockImplementation(async (path) => machineResponses(path));
    const requestPermission = vi.fn(async () => 'granted');
    const showNotification = vi.fn(async () => undefined);
    const register = vi.fn(async () => undefined);
    const serviceWorkerBefore = Object.getOwnPropertyDescriptor(navigator, 'serviceWorker');
    Object.defineProperty(navigator, 'serviceWorker', {
      configurable: true,
      value: { register, ready: Promise.resolve({ showNotification }) },
    });
    vi.stubGlobal('Notification', { permission: 'default', requestPermission });
    vi.stubGlobal('isSecureContext', true);
    vi.spyOn(document, 'hidden', 'get').mockReturnValue(true);

    try {
      await act(async () => {
        render(
          <MobileShell>
            <p>Private fleet details</p>
          </MobileShell>,
        );
      });
      expect(screen.getByRole('button', { name: /^Scope: lab/ })).toBeVisible();
      expect(screen.getByRole('link', { name: /^Mail\s*3\s*waiting$/ })).toBeVisible();
      expect(register).toHaveBeenCalledWith('/mobile-sw.js', { scope: '/mobile' });
      const enable = screen.getByRole('button', {
        name: 'Notify me when something needs me',
      });
      await act(async () => {
        fireEvent.click(enable);
      });
      expect(requestPermission).toHaveBeenCalledOnce();
      expect(screen.getByTitle('Notifications on')).toBeVisible();
      expect(showNotification).not.toHaveBeenCalled();

      const session = snapshot.liveSessions![0]!;
      await act(async () => {
        useHqStore.setState({
          snapshot: {
            ...snapshot,
            liveSessions: [
              {
                ...session,
                hostname: 'desk',
                agents: session.agents.map((agent) => ({ ...agent, status: 'error' })),
              },
            ],
          },
        });
      });
      expect(
        screen.getByRole('button', { name: /^Scope: lab, 1 need you outside it/ }),
      ).toBeVisible();
      expect(screen.getByRole('link', { name: /^Now\s*1\s*waiting$/ })).toBeVisible();
      expect(showNotification).toHaveBeenCalledExactlyOnceWith('WrongStack HQ needs you', {
        body: '2 items waiting',
        icon: '/wrongstack.svg',
        badge: '/wrongstack.svg',
        tag: 'wrongstack-hq-attention',
      });
    } finally {
      if (serviceWorkerBefore === undefined) Reflect.deleteProperty(navigator, 'serviceWorker');
      else Object.defineProperty(navigator, 'serviceWorker', serviceWorkerBefore);
    }
  });

  it('replaces protected mobile content with the password-only gate after session expiry', async () => {
    fetchHq.mockImplementation(async (path) => {
      if (path === '/api/alerts') return Response.json({}, { status: 401 });
      if (path === '/api/auth/status') {
        return Response.json({ passwordMode: false, tokenMode: true, loggedIn: false });
      }
      return machineResponses(path);
    });

    render(
      <MobileShell>
        <p>Mobile fleet workspace</p>
      </MobileShell>,
    );
    expect(screen.getByText('Mobile fleet workspace')).toBeVisible();
    expect(await screen.findByText('Mobile password required')).toBeVisible();
    expect(screen.queryByText('Mobile fleet workspace')).toBeNull();
    expect(screen.queryByRole('navigation', { name: 'Sections' })).toBeNull();
    expect(screen.queryByRole('button', { name: /Browser token/ })).toBeNull();
  });
});

function machineResponses(path: string): Response {
  if (path === '/api/auth/status') return Response.json({ capabilities: ['control.enqueue'] });
  if (path === '/api/machine-tokens') return Response.json({ error: 'Forbidden' }, { status: 403 });
  const response = attentionResponse(path);
  if (response !== undefined) return response;
  throw new Error(`Unexpected HQ request ${path}`);
}

describe('Machines', () => {
  beforeEach(() => {
    navigation.pathname = '/fleet/machines/';
    useHqStore.setState({ snapshot: fleetSnapshot(), connected: true });
  });

  it('edits labels for the selected machine and clears its selection in other filter links', async () => {
    navigation.params = new URLSearchParams('label=build&machine=host%3Alab');
    const labelsPath = '/api/machines/host%3Alab/labels';
    fetchHq.mockImplementation(async (path, init) => {
      if (path === labelsPath && init?.method === 'PUT') {
        return Response.json({ key: 'host:lab', labels: ['build', 'ci'] });
      }
      return machineResponses(path);
    });

    await act(async () => {
      render(<MachinesView />);
    });
    expect(screen.getByRole('heading', { name: '1 of 1 build machine online' })).toBeVisible();
    const filter = within(screen.getByRole('navigation', { name: 'Filter machines by label' }));
    expect(filter.getByRole('link', { name: /build/ })).toHaveAttribute('aria-current', 'true');
    expect(filter.getByRole('link', { name: /daily/ }).getAttribute('href')).toMatch(
      /^\/fleet\/machines\/?\?label=daily$/,
    );
    const detail = within(screen.getByRole('region', { name: 'lab details' }));
    expect(detail.getByText('behind HQ')).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: 'Scope HQ to build machines' }));
    expect(screen.getByRole('button', { name: 'HQ is scoped to build machines' })).toBeDisabled();
    expect(screen.queryByRole('region', { name: 'Machine tokens' })).toBeNull();

    fireEvent.click(detail.getByRole('button', { name: /Edit labels/ }));
    const labels = detail.getByRole('textbox', { name: /Words separated/ });
    expect(labels).toHaveValue('build');
    fireEvent.change(labels, { target: { value: 'build, ci' } });
    await act(async () => {
      fireEvent.click(detail.getByRole('button', { name: 'Save labels' }));
    });
    expect(fetchHq.mock.calls).toContainEqual([
      labelsPath,
      expect.objectContaining({ method: 'PUT', body: JSON.stringify({ labels: ['build', 'ci'] }) }),
    ]);
    expect(detail.queryByRole('textbox', { name: /Words separated/ })).toBeNull();
    const snapshot = fleetSnapshot();
    act(() =>
      useHqStore.setState({
        snapshot: {
          ...snapshot,
          machineLabels: { ...snapshot.machineLabels, 'host:lab': ['build', 'ci'] },
        },
      }),
    );
    expect(detail.getByText('ci')).toBeVisible();
  });

  it('requires confirmation before forgetting a remembered machine and shows a server refusal', async () => {
    navigation.params = new URLSearchParams('machine=host%3Aretired');
    const forgetPath = '/api/machines/host%3Aretired';
    fetchHq.mockImplementation(async (path, init) => {
      if (path === forgetPath && init?.method === 'DELETE') {
        return Response.json({ error: 'This machine has reconnected.' }, { status: 409 });
      }
      return machineResponses(path);
    });

    await act(async () => {
      render(<MachinesView />);
    });
    const detail = within(screen.getByRole('region', { name: 'retired details' }));
    expect(detail.getByText('1.0.0')).toBeVisible();
    fireEvent.click(detail.getByRole('button', { name: 'Forget this machine' }));
    expect(detail.getByText(/Its events and spend history stay/)).toBeVisible();
    fireEvent.click(detail.getByRole('button', { name: 'Keep it' }));
    expect(fetchHq.mock.calls.some(([, init]) => init?.method === 'DELETE')).toBe(false);
    fireEvent.click(detail.getByRole('button', { name: 'Forget this machine' }));
    fireEvent.click(detail.getByRole('button', { name: 'Forget machine' }));
    expect(await detail.findByRole('alert')).toHaveTextContent('This machine has reconnected.');
    expect(detail.getByRole('button', { name: 'Forget machine' })).toBeEnabled();
    expect(fetchHq.mock.calls.filter(([, init]) => init?.method === 'DELETE')).toEqual([
      [forgetPath, expect.objectContaining({ method: 'DELETE' })],
    ]);
  });
});
