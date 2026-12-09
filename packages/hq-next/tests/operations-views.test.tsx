// @vitest-environment jsdom

import '@testing-library/jest-dom/vitest';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import type { HqClientRecord, HqNotifySettingsView, HqSnapshot } from '@wrongstack/hq';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ConsoleView } from '../src/features/console/console-view';
import { ControlView } from '../src/features/control/control-view';
import { EventsView } from '../src/features/events/events-view';
import { NotificationsView } from '../src/features/notifications/notifications-view';
import { resetHqLocalPrefs } from '../src/hq/data/local-prefs';
import { useHqStore } from '../src/hq/data/store';
import { liveSnapshot, snapshotWithClient, T0 } from './hq/fixtures/hq';

const navigation = vi.hoisted(() => ({
  pathname: '/events',
  params: new URLSearchParams(),
  router: { replace: vi.fn() },
}));

vi.mock('next/navigation', () => ({
  usePathname: () => navigation.pathname,
  useSearchParams: () => navigation.params,
  useRouter: () => navigation.router,
}));

const fetchHq = vi.fn<(path: string, init?: RequestInit) => Promise<Response>>();
const originalScrollTo = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'scrollTo');

function commandRequests(): unknown[] {
  return fetchHq.mock.calls
    .filter(([path, init]) => path === '/api/command' && init?.method === 'POST')
    .map(([, init]) => JSON.parse(String(init?.body)));
}

function controlSnapshot(): HqSnapshot {
  const { clients } = snapshotWithClient('client-1');
  const active = liveSnapshot('session-1', ['leader', 'reviewer']);
  const client: HqClientRecord = {
    ...clients[0]!,
    capabilities: ['control.receive'],
  };
  return {
    ...active,
    clients: [client, { ...client, clientId: 'client-2', machineId: 'machine-2' }],
    liveSessions: [{ ...active.liveSessions![0]!, clientId: client.clientId }],
  };
}

beforeEach(() => {
  navigation.params = new URLSearchParams();
  navigation.pathname = '/events';
  navigation.router.replace.mockReset();
  useHqStore.setState(useHqStore.getInitialState(), true);
  resetHqLocalPrefs();
  fetchHq.mockReset();
  vi.stubGlobal('fetch', fetchHq);
});

afterEach(() => {
  cleanup();
  if (originalScrollTo === undefined) Reflect.deleteProperty(HTMLElement.prototype, 'scrollTo');
  else Object.defineProperty(HTMLElement.prototype, 'scrollTo', originalScrollTo);
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('Notifications', () => {
  it('explains a 403 and hides the channel and settings forms', async () => {
    fetchHq.mockResolvedValueOnce(
      Response.json({ error: 'Admin credential required' }, { status: 403 }),
    );

    render(<NotificationsView />);

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Notifications need an admin sign-in. Admin credential required',
    );
    expect(screen.queryByRole('region', { name: 'Add a channel' })).toBeNull();
    expect(screen.queryByRole('region', { name: 'Delivery settings' })).toBeNull();
    expect(fetchHq.mock.calls.map(([path]) => path)).toEqual(['/api/notify']);
  });

  it('keeps a channel on cancellation and refreshes the list after confirmed removal', async () => {
    const channel: HqNotifySettingsView['channels'][number] = {
      id: 'ops-push',
      name: 'Ops push',
      type: 'ntfy',
      maskedUrl: 'https://ntfy.sh/…',
      enabled: true,
      kinds: ['alert'],
      minSeverity: 'warn',
      machineLabels: [],
      delivered: 0,
      dropped: 0,
    };
    const settings: HqNotifySettingsView = { approvalDelaySeconds: 30, channels: [channel] };
    fetchHq.mockImplementation(async (path, init) => {
      if (path === '/api/notify') return Response.json(settings);
      if (path === '/api/alerts/settings') {
        return Response.json({
          thresholds: {},
          base: {},
          snoozes: {},
          spend24h: { totalUsd: 0, byProject: {}, byMachine: {} },
        });
      }
      if (path === '/api/notify/channels/ops-push' && init?.method === 'DELETE') {
        settings.channels = [];
        return Response.json({ removed: channel.id });
      }
      throw new Error(`Unexpected HQ request ${path}`);
    });

    render(<NotificationsView />);
    const channels = await screen.findByRole('region', { name: 'Channels' });
    expect(within(channels).getByText(channel.maskedUrl)).toBeVisible();
    fireEvent.click(within(channels).getByRole('button', { name: 'Remove' }));
    fireEvent.click(within(channels).getByRole('button', { name: 'Keep' }));
    expect(within(channels).queryByRole('button', { name: 'Remove Ops push' })).toBeNull();
    expect(fetchHq.mock.calls.filter(([, init]) => init?.method === 'DELETE')).toHaveLength(0);

    fireEvent.click(within(channels).getByRole('button', { name: 'Remove' }));
    fireEvent.click(within(channels).getByRole('button', { name: 'Remove Ops push' }));

    expect(await screen.findByText(/No channel yet/)).toBeVisible();
    expect(screen.queryByText('Ops push')).toBeNull();
    expect(fetchHq.mock.calls.filter(([, init]) => init?.method === 'DELETE')).toEqual([
      ['/api/notify/channels/ops-push', expect.objectContaining({ method: 'DELETE' })],
    ]);
  });
});

describe('Control', () => {
  beforeEach(() => {
    useHqStore.setState({ snapshot: controlSnapshot() });
    fetchHq.mockImplementation(async (path) => {
      if (path === '/api/commands?limit=30') return Response.json({ commands: [] });
      if (path === '/api/command') return Response.json({ commandId: 'command-1' });
      throw new Error(`Unexpected HQ request ${path}`);
    });
  });

  it('opens a locked review with Ctrl+Enter and sends the reviewed session on click', async () => {
    render(<ControlView />);
    const message = screen.getByRole('textbox', { name: 'Message' });
    fireEvent.click(screen.getByRole('radio', { name: /^Queue/ }));
    fireEvent.change(message, { target: { value: 'Review the draft after this run' } });
    fireEvent.keyDown(message, { key: 'Enter', ctrlKey: true });

    const review = screen.getByRole('region', { name: 'Review before sending' });
    expect(message).toBeDisabled();
    fireEvent.keyDown(message, { key: 'Enter', ctrlKey: true });
    expect(commandRequests()).toEqual([]);
    fireEvent.click(within(review).getByRole('button', { name: 'Send' }));

    expect(await screen.findByText(/Queued\. The command/)).toBeVisible();
    expect(commandRequests()).toEqual([
      {
        clientId: 'client-1',
        type: 'queue',
        payload: {
          sessionId: 'session-1',
          to: 'leader',
          subject: 'HQ queue',
          body: 'Review the draft after this run',
          priority: 'normal',
        },
      },
    ]);
  });

  it('requires the abort confirmation and blocks dispatch when the reviewed client disconnects', async () => {
    render(<ControlView />);
    fireEvent.click(screen.getByRole('radio', { name: /^Abort/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Review' }));
    const review = screen.getByRole('region', { name: 'Review before sending' });
    const send = within(review).getByRole('button', { name: 'Send' });
    const confirmation = within(review).getByRole('textbox', { name: 'Type ABORT to send this' });
    fireEvent.change(confirmation, { target: { value: 'abort' } });
    expect(send).toBeDisabled();
    fireEvent.change(confirmation, { target: { value: 'ABORT' } });
    expect(send).toBeEnabled();

    const snapshot = controlSnapshot();
    act(() =>
      useHqStore.setState({
        snapshot: {
          ...snapshot,
          clients: snapshot.clients.map((client) =>
            client.clientId === 'client-1' ? { ...client, connected: false } : client,
          ),
        },
      }),
    );

    expect(within(review).getByRole('alert')).toHaveTextContent('The target client disconnected.');
    expect(send).toBeDisabled();
    fireEvent.click(send);
    expect(commandRequests()).toEqual([]);
  });
});

describe('Events', () => {
  it('keeps the filtered timeline when an older request settles and exposes the event JSON', async () => {
    navigation.params = new URLSearchParams('since=all');
    let finishInitial!: (response: Response) => void;
    const initial = new Promise<Response>((resolve) => {
      finishInitial = resolve;
    });
    const events = [
      { type: 'session.snapshot', timestamp: T0, correlationId: 'run-1', payload: { count: 2 } },
      { type: 'session.snapshot', timestamp: T0, correlationId: 'run-1', payload: { count: 1 } },
    ];
    fetchHq.mockReturnValueOnce(initial).mockResolvedValueOnce(Response.json({ events, total: 2 }));

    const view = render(<EventsView />);
    expect(screen.getByRole('button', { name: 'Refresh events' })).toBeDisabled();
    fireEvent.change(screen.getByRole('combobox', { name: 'Event type' }), {
      target: { value: 'session.snapshot' },
    });
    expect(navigation.router.replace).toHaveBeenLastCalledWith(
      '/events?since=all&type=session.snapshot',
      { scroll: false },
    );
    navigation.params = new URLSearchParams('since=all&type=session.snapshot');
    view.rerender(<EventsView />);

    const chain = await screen.findByRole('button', { name: /2 events of one activity/ });
    expect(fetchHq.mock.calls.map(([path]) => path)).toEqual([
      '/api/events?limit=200',
      '/api/events?type=session.snapshot&limit=200',
    ]);
    fireEvent.click(chain);
    expect(chain).toHaveAttribute('aria-expanded', 'true');
    expect(
      screen.getByText(JSON.stringify({ count: 2 }, null, 2), {
        normalizer: (value) => value,
      }),
    ).toBeVisible();

    await act(async () =>
      finishInitial(
        Response.json({
          events: [{ type: 'fleet.event', timestamp: T0 }],
          total: 1,
        }),
      ),
    );

    expect(chain).toBeVisible();
    expect(chain).toHaveAttribute('aria-expanded', 'true');
    expect(screen.queryByRole('button', { name: /Fleet event/ })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Clear' }));
    expect(navigation.router.replace).toHaveBeenLastCalledWith('/events?since=all', {
      scroll: false,
    });
  });
});

describe('Console', () => {
  beforeEach(() => {
    navigation.pathname = '/console';
    navigation.params = new URLSearchParams('session=session-1&agent=reviewer');
    useHqStore.setState({ snapshot: controlSnapshot() });
    // Virtua scrolls to the latest receipt. jsdom has no element scroll method.
    Object.defineProperty(HTMLElement.prototype, 'scrollTo', {
      configurable: true,
      value: vi.fn(),
    });
    vi.stubGlobal(
      'ResizeObserver',
      class {
        observe() {}
        unobserve() {}
        disconnect() {}
      },
    );
    fetchHq.mockImplementation(async (path) => {
      if (path.startsWith('/api/sessions/session-1/agents/')) {
        return Response.json({ subagentId: 'reviewer', total: 0, entries: [] });
      }
      if (path === '/api/command') return Response.json({ commandId: 'command-1' });
      throw new Error(`Unexpected HQ request ${path}`);
    });
  });

  it('opens the linked agent and sends context without using the interrupt action', async () => {
    render(<ConsoleView />);
    expect(screen.getByRole('heading', { name: 'agent-reviewer' })).toBeVisible();
    expect(await screen.findByText('Nothing has been said in this conversation yet')).toBeVisible();
    expect(fetchHq.mock.calls.map(([path]) => path)).toContain(
      '/api/sessions/session-1/agents/reviewer/messages?full=1',
    );
    const message = screen.getByRole('textbox', { name: 'Message agent-reviewer' });
    expect(screen.getByRole('button', { name: 'Send' })).toBeDisabled();
    fireEvent.click(screen.getByRole('radio', { name: 'Add context' }));
    fireEvent.change(message, { target: { value: '  Context for the review  ' } });
    fireEvent.keyDown(message, { key: 'Enter', ctrlKey: true });

    expect(await screen.findByText('Queued for agent-reviewer.')).toBeVisible();
    expect(message).toHaveValue('');
    expect(commandRequests()).toEqual([
      {
        clientId: 'client-1',
        type: 'btw',
        payload: {
          sessionId: 'session-1',
          to: 'reviewer',
          subject: 'HQ btw',
          body: 'Context for the review',
          priority: 'normal',
        },
      },
    ]);
  });

  it('sends one message when Ctrl+Enter is repeated during a pending send', async () => {
    let finish!: () => void;
    const result = new Promise<void>((resolve) => {
      finish = resolve;
    });
    let command = 0;
    fetchHq.mockImplementation(async (path) => {
      if (path === '/api/command') {
        const commandId = `command-${++command}`;
        await result;
        return Response.json({ commandId });
      }
      if (path.startsWith('/api/sessions/session-1/agents/')) {
        return Response.json({ subagentId: 'reviewer', total: 0, entries: [] });
      }
      throw new Error(`Unexpected HQ request ${path}`);
    });

    render(<ConsoleView />);
    await screen.findByText('Nothing has been said in this conversation yet');
    const message = screen.getByRole('textbox', { name: 'Message agent-reviewer' });
    fireEvent.change(message, { target: { value: 'Review the draft' } });
    fireEvent.keyDown(message, { key: 'Enter', ctrlKey: true });
    expect(screen.getByRole('button', { name: 'Sending…' })).toBeDisabled();
    expect(commandRequests()).toHaveLength(1);
    fireEvent.keyDown(message, { key: 'Enter', ctrlKey: true, repeat: true });
    fireEvent.keyDown(message, { key: 'Enter', ctrlKey: true });
    const pendingCount = commandRequests().length;

    await act(async () => finish());
    expect(screen.getByText('Queued for agent-reviewer.')).toBeVisible();
    expect(message).toHaveValue('');
    expect(pendingCount).toBe(1);
    expect(commandRequests()).toHaveLength(1);
  });

  it('retries a failed mailbox delivery for the selected project and agent', async () => {
    const snapshot = controlSnapshot();
    useHqStore.setState({
      snapshot: {
        ...snapshot,
        clients: snapshot.clients.map((client) => ({
          ...client,
          capabilities: client.clientId === 'client-2' ? ['mailbox.serve'] : [],
        })),
      },
    });
    let attempts = 0;
    fetchHq.mockImplementation(async (path) => {
      if (path.startsWith('/api/sessions/session-1/agents/')) {
        return Response.json({ subagentId: 'reviewer', total: 0, entries: [] });
      }
      if (path === '/api/mailbox-send') {
        if (++attempts === 1)
          return Response.json({ error: 'Mailbox unavailable' }, { status: 503 });
        return Response.json({ delivered: true });
      }
      throw new Error(`Unexpected HQ request ${path}`);
    });

    render(<ConsoleView />);
    expect(await screen.findByText('Mailbox only')).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Interrupt' })).toBeNull();
    const message = screen.getByRole('textbox', { name: 'Message agent-reviewer' });
    fireEvent.click(screen.getByRole('radio', { name: 'Queue next' }));
    fireEvent.click(screen.getByRole('button', { name: 'Add a subject' }));
    fireEvent.change(screen.getByRole('textbox', { name: 'Message subject' }), {
      target: { value: '  Review notes  ' },
    });
    fireEvent.change(message, { target: { value: '  Check the comments  ' } });
    const send = screen.getByRole('button', { name: 'Send' });
    fireEvent.click(send);
    expect(await screen.findByText(/Mailbox unavailable/)).toBeVisible();
    expect(message).toHaveValue('  Check the comments  ');
    fireEvent.click(send);
    expect(
      await screen.findByText('Delivered to agent-reviewer through the mailbox.'),
    ).toBeVisible();
    expect(message).toHaveValue('');
    const payload = {
      projectId: 'project-1',
      sessionId: 'session-1',
      to: 'reviewer',
      type: 'queue',
      subject: 'Review notes',
      body: 'Check the comments',
      priority: 'normal',
    };
    expect(
      fetchHq.mock.calls
        .filter(([path, init]) => path === '/api/mailbox-send' && init?.method === 'POST')
        .map(([, init]) => JSON.parse(String(init?.body))),
    ).toEqual([payload, payload]);
    expect(commandRequests()).toEqual([]);
  });

  it('keeps a new conversation draft when the previous send completes', async () => {
    let finish!: (response: Response) => void;
    const result = new Promise<Response>((resolve) => {
      finish = resolve;
    });
    fetchHq.mockImplementation(async (path) => {
      if (path === '/api/command') return result;
      if (path.startsWith('/api/sessions/session-1')) {
        return Response.json({ subagentId: 'reviewer', total: 0, entries: [] });
      }
      throw new Error(`Unexpected HQ request ${path}`);
    });

    render(<ConsoleView />);
    await screen.findByText('Nothing has been said in this conversation yet');
    fireEvent.change(screen.getByRole('textbox', { name: 'Message agent-reviewer' }), {
      target: { value: 'Previous draft' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Send' }));
    expect(screen.getByRole('button', { name: 'Sending…' })).toBeDisabled();
    await act(async () => useHqStore.getState().selectAgent('session-1', 'leader'));
    const message = screen.getByRole('textbox', { name: 'Message agent-leader' });
    fireEvent.change(message, { target: { value: 'New draft' } });
    await act(async () => finish(Response.json({ commandId: 'command-1' })));

    expect(message).toHaveValue('New draft');
    expect(screen.getByRole('button', { name: 'Send' })).toBeEnabled();
    expect(screen.queryByText('Queued for agent-reviewer.')).toBeNull();
    expect(screen.queryByText('Previous draft')).toBeNull();
    expect(commandRequests()).toEqual([
      expect.objectContaining({
        payload: expect.objectContaining({ sessionId: 'session-1', to: 'reviewer' }),
      }),
    ]);
  });

  it('queues an interrupt for only the confirmed leader and fleet routes', async () => {
    vi.useFakeTimers({ toFake: ['requestAnimationFrame', 'cancelAnimationFrame'] });
    navigation.params = new URLSearchParams('session=session-1&agent=leader');
    let command = 0;
    fetchHq.mockImplementation(async (path) => {
      if (path === '/api/command') return Response.json({ commandId: `interrupt-${++command}` });
      if (path.startsWith('/api/sessions/session-1')) {
        return Response.json({ subagentId: 'leader', total: 0, entries: [] });
      }
      throw new Error(`Unexpected HQ request ${path}`);
    });

    render(<ConsoleView />);
    await screen.findByText('Nothing has been said in this conversation yet');
    fireEvent.click(screen.getByRole('button', { name: 'Interrupt' }));
    const dialog = within(screen.getByRole('alertdialog', { name: 'Interrupt agent-leader?' }));
    const include = dialog.getByRole('checkbox', { name: /Also interrupt every subagent/ });
    expect(include).not.toBeChecked();
    fireEvent.click(include);
    expect(commandRequests()).toEqual([]);
    fireEvent.click(dialog.getByRole('button', { name: 'Confirm interrupt' }));

    expect(
      await screen.findByText('Interrupt queued for the leader and every subagent.'),
    ).toBeVisible();
    await act(async () => vi.advanceTimersToNextFrame());
    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect(commandRequests()).toEqual(
      ['leader', 'fleet'].map((target) => ({
        clientId: 'client-1',
        type: 'abort',
        payload: { sessionId: 'session-1', target },
      })),
    );
  });

  it('closes an interrupt confirmation when canceled or when the conversation changes', async () => {
    render(<ConsoleView />);
    await screen.findByText('Nothing has been said in this conversation yet');

    const interrupt = screen.getByRole('button', { name: 'Interrupt' });
    fireEvent.click(interrupt);
    const dialog = screen.getByRole('alertdialog', { name: 'Interrupt agent-reviewer?' });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('alertdialog')).toBeNull();

    fireEvent.click(interrupt);
    expect(screen.getByRole('alertdialog')).toBeVisible();
    await act(async () => useHqStore.getState().selectAgent('session-1', 'leader'));

    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect(screen.getByRole('heading', { name: 'agent-leader' })).toBeVisible();
    expect(navigation.router.replace).toHaveBeenLastCalledWith(
      '/console?session=session-1&agent=leader',
      { scroll: false },
    );
    expect(commandRequests()).toEqual([]);
  });
});
