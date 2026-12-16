// @vitest-environment jsdom

import '@testing-library/jest-dom/vitest';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import type {
  HqMailboxEventPayload,
  HqMailboxMessageSummary,
  HqProjectRecord,
  HqSnapshot,
} from '@wrongstack/hq';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { HqShell } from '../src/components/shell';
import { MailboxView } from '../src/features/mailbox/mailbox-view';
import { resetHqLocalPrefs } from '../src/hq/data/local-prefs';
import { useHqStore } from '../src/hq/data/store';
import { event, snapshot, T0 } from './hq/fixtures/hq';

const navigation = vi.hoisted(() => ({
  pathname: '/work/mailbox/',
  params: new URLSearchParams(),
  router: { push: vi.fn(), replace: vi.fn() },
}));

vi.mock('next/navigation', () => ({
  usePathname: () => navigation.pathname,
  useSearchParams: () => navigation.params,
  useRouter: () => navigation.router,
}));

const fetchHq = vi.fn<(path: string, init?: RequestInit) => Promise<Response>>();

beforeEach(() => {
  navigation.pathname = '/work/mailbox/';
  navigation.params = new URLSearchParams();
  vi.clearAllMocks();
  useHqStore.setState(useHqStore.getInitialState(), true);
  resetHqLocalPrefs();
  fetchHq.mockReset();
  vi.stubGlobal('fetch', fetchHq);
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('HQ shell', () => {
  const scrollTo = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'scrollTo');
  const title = document.title;
  const rootStyle = document.documentElement.getAttribute('style') ?? '';
  const rootClass = document.documentElement.className;

  beforeEach(() => {
    vi.stubGlobal('matchMedia', (media: string) => ({
      matches: media.startsWith('(max-width:'),
      media,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    }));
    Object.defineProperty(HTMLElement.prototype, 'scrollTo', {
      configurable: true,
      value: vi.fn(),
    });
  });

  afterEach(() => {
    if (scrollTo === undefined) Reflect.deleteProperty(HTMLElement.prototype, 'scrollTo');
    else Object.defineProperty(HTMLElement.prototype, 'scrollTo', scrollTo);
    document.title = title;
    document.documentElement.className = rootClass;
    document.documentElement.style.cssText = rootStyle;
  });

  it('opens and closes the narrow navigation and keeps route shortcuts out of text inputs', async () => {
    fetchHq.mockImplementation(async (path) => {
      if (path === '/api/alerts') return Response.json({ active: [] });
      if (path === '/api/system/update') return Response.json({});
      throw new Error(`Unexpected HQ request ${path}`);
    });

    await act(async () => {
      render(
        <HqShell>
          <input aria-label="Draft" />
        </HqShell>,
      );
    });
    expect(screen.getByRole('main', { name: 'Mailbox' })).toBeVisible();
    expect(document.title).toBe('Mailbox · Work · HQ');
    expect(screen.getByRole('link', { name: 'Mailbox' })).toHaveAttribute('aria-current', 'page');
    fireEvent.click(screen.getByRole('button', { name: 'Open navigation' }));
    const rail = screen.getByRole('complementary', { name: 'HQ sections' });
    expect(within(rail).getByRole('link', { name: 'Work' })).toHaveAttribute(
      'aria-current',
      'page',
    );
    fireEvent.click(screen.getByRole('button', { name: 'Close navigation' }));
    expect(screen.queryByRole('button', { name: 'Close navigation' })).toBeNull();

    fireEvent.keyDown(screen.getByRole('textbox', { name: 'Draft' }), { key: '2', altKey: true });
    expect(navigation.router.push).not.toHaveBeenCalled();
    fireEvent.keyDown(window, { key: '2', altKey: true });
    expect(navigation.router.push).toHaveBeenLastCalledWith('/fleet/');
    act(() => useHqStore.getState().setActiveView('settings'));
    expect(navigation.router.push).toHaveBeenLastCalledWith('/system/security/');

    fireEvent.keyDown(window, { key: 'k', ctrlKey: true });
    expect(screen.getByRole('dialog', { name: 'HQ command palette' })).toBeVisible();
  });

  it('wraps the palette selection, filters by search terms and navigates to the selected view', async () => {
    fetchHq.mockImplementation(async (path) => {
      if (path === '/api/alerts') return Response.json({ active: [] });
      if (path === '/api/system/update') return Response.json({});
      throw new Error(`Unexpected HQ request ${path}`);
    });
    await act(async () =>
      render(
        <HqShell>
          <p>HQ workspace</p>
        </HqShell>,
      ),
    );

    fireEvent.keyDown(window, { key: 'k', metaKey: true });
    const palette = within(screen.getByRole('dialog', { name: 'HQ command palette' }));
    const input = palette.getByRole('combobox', { name: 'Search HQ views' });
    expect(input).toHaveFocus();
    const options = palette.getAllByRole('option');
    expect(options[0]).toHaveAttribute('aria-selected', 'true');
    fireEvent.keyDown(input, { key: 'ArrowUp' });
    expect(options.at(-1)).toHaveAttribute('aria-selected', 'true');
    expect(input).toHaveAttribute('aria-activedescendant', options.at(-1)?.id);
    fireEvent.keyDown(input, { key: 'ArrowDown' });
    expect(options[0]).toHaveAttribute('aria-selected', 'true');

    fireEvent.change(input, { target: { value: '  ENCRYPTED providers ' } });
    const vault = palette.getByRole('option', { name: /Providers/ });
    expect(palette.getAllByRole('option')).toEqual([vault]);
    expect(input).toHaveAttribute('aria-activedescendant', vault.id);
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(navigation.router.push).toHaveBeenCalledExactlyOnceWith('/system/providers/');
    expect(screen.queryByRole('dialog', { name: 'HQ command palette' })).toBeNull();
  });

  it('ignores Enter with no palette results, resets on reopen and supports pointer selection', async () => {
    fetchHq.mockImplementation(async (path) => {
      if (path === '/api/alerts') return Response.json({ active: [] });
      if (path === '/api/system/update') return Response.json({});
      throw new Error(`Unexpected HQ request ${path}`);
    });
    await act(async () =>
      render(
        <HqShell>
          <p>HQ workspace</p>
        </HqShell>,
      ),
    );

    fireEvent.keyDown(window, { key: 'k', ctrlKey: true });
    const input = screen.getByRole('combobox', { name: 'Search HQ views' });
    fireEvent.change(input, { target: { value: 'no-such-hq-surface' } });
    expect(screen.getByText('No surface matches “no-such-hq-surface”.')).toBeVisible();
    expect(input).not.toHaveAttribute('aria-activedescendant');
    fireEvent.keyDown(input, { key: 'ArrowUp' });
    fireEvent.keyDown(input, { key: 'ArrowDown' });
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(screen.getByRole('dialog', { name: 'HQ command palette' })).toBeVisible();
    expect(navigation.router.push).not.toHaveBeenCalled();
    fireEvent.keyDown(input, { key: 'Escape' });
    expect(screen.queryByRole('dialog', { name: 'HQ command palette' })).toBeNull();

    fireEvent.keyDown(window, { key: 'k', ctrlKey: true });
    expect(screen.getByRole('combobox', { name: 'Search HQ views' })).toHaveValue('');
    const option = screen.getByRole('option', { name: /Work · Mailbox/ });
    fireEvent.mouseEnter(option);
    expect(option).toHaveAttribute('aria-selected', 'true');
    fireEvent.click(option);
    expect(navigation.router.push).toHaveBeenCalledExactlyOnceWith('/work/mailbox/');
    expect(screen.queryByRole('dialog', { name: 'HQ command palette' })).toBeNull();
  });

  it('unmounts the protected view when an HQ request reports that the credential expired', async () => {
    fetchHq.mockImplementation(async (path) => {
      if (path === '/api/alerts') return Response.json({}, { status: 401 });
      if (path === '/api/system/update') return Response.json({});
      if (path === '/api/auth/status') {
        return Response.json({ passwordMode: true, tokenMode: false, loggedIn: false });
      }
      throw new Error(`Unexpected HQ request ${path}`);
    });

    render(
      <HqShell>
        <p>Protected workspace</p>
      </HqShell>,
    );
    expect(screen.getByText('Protected workspace')).toBeVisible();

    expect(await screen.findByRole('button', { name: 'Log in' })).toBeDisabled();
    expect(screen.queryByText('Protected workspace')).toBeNull();
    expect(screen.queryByRole('main', { name: 'Mailbox' })).toBeNull();
  });
});

function mailboxSnapshot(): HqSnapshot {
  const project: HqProjectRecord = {
    projectId: 'project-1',
    projectName: 'Project One',
    projectRootDisplay: '/tmp/project',
    machineIds: [],
    activeClients: 0,
    activeSessions: 0,
    activeSubagents: 0,
    totalCostUsd: 0,
    lastActivityAt: T0,
    status: 'idle',
  };
  return {
    ...snapshot(),
    projects: [{ ...project, projectId: 'project-0', projectName: 'Other project' }, project],
  };
}

function mailEvent(
  overrides: Partial<HqMailboxMessageSummary> = {},
  action: HqMailboxEventPayload['action'] = 'message.sent',
) {
  const message: HqMailboxMessageSummary = {
    mailId: 'mail-review',
    messageId: 'message-review',
    from: 'reviewer',
    to: 'leader',
    type: 'ask',
    subject: 'Review checklist',
    priority: 'high',
    timestamp: T0,
    completed: false,
    hasBody: true,
    bodyPreview: 'Check the release notes.',
    scope: 'project',
    ...overrides,
  };
  return {
    ...event(`event-${message.mailId}-${action}`, { type: 'mailbox.event' }),
    payload: { mailboxId: 'project-1:mailbox', action, message },
  };
}

describe('Mailbox', () => {
  beforeEach(() => {
    useHqStore.setState({ snapshot: mailboxSnapshot() });
  });

  it('hydrates a revisioned page on reconnect without event history and rejects a delayed send', async () => {
    const meta = {
      projectId: 'project-1',
      machineId: 'A',
      mailboxId: 'project-1:mailbox',
      revision: 4,
      scope: 'project' as const,
      messageCount: 1,
      unreadCount: 0,
      incompleteCount: 0,
      highPriorityCount: 0,
      onlineAgentCount: 0,
      lastActivityAt: T0,
    };
    navigation.params = new URLSearchParams('mail=mail-review');
    const mail = mailEvent();
    const payload = {
      ...meta,
      agents: [],
      messages: [{ ...mail.payload.message, completed: true, readCount: 1 }],
      totals: { messages: 1, unread: 0, incomplete: 0, highPriority: 0, onlineAgents: 0 },
    };
    let unavailable = true;
    fetchHq.mockImplementation(async (path) =>
      path === '/api/projects/project-1'
        ? unavailable
          ? new Response(null, { status: 503 })
          : Response.json({ mailboxes: [payload] })
        : Response.json({ events: [] }),
    );
    useHqStore.setState({
      snapshot: { ...mailboxSnapshot(), mailboxes: [meta] },
      events: [],
      connected: false,
    });
    render(<MailboxView />);
    expect(await screen.findByText('Mailbox details unavailable')).toBeVisible();
    unavailable = false;
    act(() => useHqStore.setState({ connected: true }));
    const article = within(await screen.findByRole('article', { name: 'Review checklist' }));
    expect(article.getByRole('button', { name: 'Reopen' })).toBeVisible();
    act(() =>
      useHqStore
        .getState()
        .applyEvent({ ...mail, payload: { ...mail.payload, machineId: 'A', revision: 2 } }),
    );
    expect(article.getByRole('button', { name: 'Reopen' })).toBeVisible();
    const reopened = mailEvent({ readCount: 1 }, 'message.updated');
    act(() =>
      useHqStore.getState().applyEvent({
        ...reopened,
        seq: 5,
        payload: { ...reopened.payload, machineId: 'A', revision: 5 },
      }),
    );
    expect(article.getByRole('button', { name: 'Acknowledge for me' })).toBeVisible();
    const empty = {
      ...payload,
      revision: 6,
      messages: [],
      totals: { ...payload.totals, messages: 0 },
    };
    act(() =>
      useHqStore
        .getState()
        .applyEvent(event('cleared', { type: 'mailbox.snapshot', seq: 7, payload: empty })),
    );
    expect(screen.queryByRole('article')).toBeNull();
    act(() =>
      useHqStore
        .getState()
        .applyEvent(event('stale', { type: 'mailbox.snapshot', seq: 8, payload })),
    );
    expect(screen.queryByRole('article')).toBeNull();
  });

  it('marks a message read, acknowledges it, and reopens it using the original project route', async () => {
    navigation.params = new URLSearchParams('mail=mail-review');
    const route = '/api/mailbox/messages/mail-review/action';
    const summary: Partial<HqMailboxMessageSummary> = {
      audience: 'leaders',
      replyTo: 'message-original',
      bodyPreview: '**Check the release notes.**',
      task: { taskId: 'review', agentName: 'Reviewer', status: 'in_progress' },
    };
    fetchHq.mockImplementation(async (path, init) => {
      if (path === '/api/events?type=mailbox.event&limit=300') {
        return Response.json({ events: [mailEvent(summary)] });
      }
      if (path === route && init?.method === 'POST') {
        return Response.json({ changed: true, message: null });
      }
      throw new Error(`Unexpected HQ request ${path}`);
    });

    render(<MailboxView />);
    const article = within(await screen.findByRole('article', { name: 'Review checklist' }));
    expect(article.getByText('leaders only')).toBeVisible();
    expect(article.getByText(/unread · waiting for an answer/)).toBeVisible();
    expect(article.getByText('Check the release notes.')).toHaveProperty('tagName', 'STRONG');
    expect(article.getByText(/^Task/)).toHaveTextContent(/Task review · Reviewer · in progress/);
    expect(article.getByText(/message-review · reply to message-original/)).toBeVisible();

    fireEvent.click(article.getByRole('button', { name: 'Mark read' }));
    expect(await article.findByRole('status')).toHaveTextContent('Marked as read.');
    act(() =>
      useHqStore.getState().applyEvent(mailEvent({ ...summary, readCount: 1 }, 'message.read')),
    );
    expect(article.queryByRole('button', { name: 'Mark read' })).toBeNull();
    expect(article.getByText(/^read · waiting/)).toBeVisible();
    fireEvent.click(article.getByRole('button', { name: 'Acknowledge for me' }));
    expect(
      await article.findByText(
        'Your acknowledgement was recorded. Recipient completion is separate.',
      ),
    ).toBeVisible();
    act(() =>
      useHqStore.getState().applyEvent(
        mailEvent(
          {
            ...summary,
            readCount: 1,
            completed: true,
            completedBy: 'hq-operator',
            outcomePreview: '**Review complete.**',
          },
          'message.completed',
        ),
      ),
    );
    expect(article.getByText('done by hq-operator')).toBeVisible();
    expect(article.getByRole('heading', { name: 'Outcome' })).toBeVisible();
    expect(article.getByText('Review complete.')).toBeVisible();

    fireEvent.click(article.getByRole('button', { name: 'Reopen' }));
    expect(await article.findByText('Reopened.')).toBeVisible();
    act(() =>
      useHqStore.getState().applyEvent(mailEvent({ ...summary, readCount: 0 }, 'message.updated')),
    );
    expect(article.getByRole('button', { name: 'Acknowledge for me' })).toBeEnabled();
    expect(article.queryByRole('heading', { name: 'Outcome' })).toBeNull();
    expect(
      fetchHq.mock.calls
        .filter(([path, init]) => path === route && init?.method === 'POST')
        .map(([, init]) => JSON.parse(String(init?.body))),
    ).toEqual(
      ['mark-read', 'acknowledge', 'reopen'].map((action) => ({
        mailId: 'mail-review',
        readerId: 'hq-operator',
        projectId: 'project-1',
        action,
      })),
    );
  });

  it('keeps a failed delete visible and restores a soft-deleted message on request', async () => {
    const route = '/api/mailbox/messages/mail-review/action';
    let attempts = 0;
    fetchHq.mockImplementation(async (path, init) => {
      if (path === '/api/events?type=mailbox.event&limit=300') {
        return Response.json({ events: [mailEvent({ bodyPreview: ' ', hasBody: true })] });
      }
      if (path === route && init?.method === 'POST') {
        if (++attempts === 1) {
          return Response.json({ error: 'Mailbox write unavailable' }, { status: 503 });
        }
        return Response.json({ changed: true, message: null });
      }
      throw new Error(`Unexpected HQ request ${path}`);
    });

    render(<MailboxView />);
    const article = within(await screen.findByRole('article', { name: 'Review checklist' }));
    expect(article.getByText('The body was too long to stream to HQ.')).toBeVisible();
    fireEvent.click(article.getByRole('button', { name: 'Delete' }));
    expect(await article.findByRole('status')).toHaveTextContent('Mailbox write unavailable');
    expect(article.queryByRole('button', { name: 'Restore' })).toBeNull();
    expect(article.getByRole('button', { name: 'Reply' })).toBeEnabled();
    fireEvent.click(article.getByRole('button', { name: 'Delete' }));
    expect(await article.findByRole('button', { name: 'Restore' })).toBeEnabled();
    expect(article.getByText('deleted')).toBeVisible();
    expect(article.queryByRole('button', { name: 'Reply' })).toBeNull();

    fireEvent.click(article.getByRole('button', { name: 'Restore' }));
    expect(await article.findByText('Restored.')).toBeVisible();
    expect(article.getByRole('button', { name: 'Reply' })).toBeEnabled();
    expect(article.queryByText('deleted')).toBeNull();
    expect(
      fetchHq.mock.calls
        .filter(([path]) => path === route)
        .map(([, init]) => JSON.parse(String(init?.body)).action),
    ).toEqual(['soft-delete', 'soft-delete', 'restore']);
  });

  it('combines live and archived messages and keeps completed mail behind the Done filter', async () => {
    useHqStore.setState({
      events: [
        mailEvent({
          mailId: 'mail-done',
          messageId: 'message-done',
          subject: 'Archived checklist',
          completed: true,
          priority: 'normal',
        }),
      ],
    });
    fetchHq.mockResolvedValueOnce(Response.json({ events: [mailEvent()] }));

    const view = render(<MailboxView />);
    const review = await screen.findByRole('button', { name: /Review checklist/ });
    expect(screen.queryByRole('button', { name: /Archived checklist/ })).toBeNull();
    fireEvent.click(screen.getByRole('checkbox', { name: 'Show done' }));
    expect(screen.getByRole('button', { name: /Archived checklist/ })).toBeVisible();
    fireEvent.change(screen.getByRole('combobox', { name: 'Priority' }), {
      target: { value: 'high' },
    });
    expect(screen.queryByRole('button', { name: /Archived checklist/ })).toBeNull();
    expect(review).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: 'Clear' }));
    expect(screen.getByRole('checkbox', { name: 'Show done' })).toBeChecked();
    fireEvent.click(screen.getByRole('button', { name: /Archived checklist/ }));

    expect(navigation.router.replace).toHaveBeenLastCalledWith('/work/mailbox/?mail=mail-done', {
      scroll: false,
    });
    navigation.params = new URLSearchParams('mail=mail-done');
    view.rerender(<MailboxView />);
    expect(screen.getByRole('article', { name: 'Archived checklist' })).toBeVisible();
    expect(screen.getByRole('button', { name: /Archived checklist/ })).toHaveAttribute(
      'aria-current',
      'true',
    );
    expect(fetchHq.mock.calls.map(([path]) => path)).toEqual([
      '/api/events?type=mailbox.event&limit=300',
    ]);
  });

  it('prefills a reply, preserves it on delivery failure, and sends it to the original project', async () => {
    navigation.params = new URLSearchParams('mail=mail-review');
    fetchHq
      .mockResolvedValueOnce(Response.json({ events: [mailEvent()] }))
      .mockResolvedValueOnce(Response.json({ error: 'Mailbox unavailable' }, { status: 503 }))
      .mockResolvedValueOnce(Response.json({ delivered: true, to: 'reviewer', type: 'result' }));

    const view = render(<MailboxView />);
    const detail = await screen.findByRole('article', { name: 'Review checklist' });
    expect(within(detail).getByText('Check the release notes.')).toBeVisible();
    fireEvent.click(within(detail).getByRole('button', { name: 'Reply' }));
    expect(navigation.router.replace).toHaveBeenCalledWith(
      '/work/mailbox/?compose=1&reply=mail-review',
      { scroll: false },
    );
    navigation.params = new URLSearchParams('compose=1&reply=mail-review');
    view.rerender(<MailboxView />);

    const reply = within(screen.getByRole('form', { name: 'Reply' }));
    expect(reply.getByLabelText('Project')).toHaveValue('project-1');
    expect(reply.getByLabelText('To')).toHaveValue('reviewer');
    expect(reply.getByLabelText('Subject')).toHaveValue('Re: Review checklist');
    const send = reply.getByRole('button', { name: 'Send' });
    const message = reply.getByRole('textbox', { name: 'Message' });
    expect(send).toBeDisabled();
    fireEvent.change(message, { target: { value: 'Release notes reviewed.' } });
    fireEvent.click(send);
    expect(await reply.findByRole('status')).toHaveTextContent('Mailbox unavailable');
    expect(message).toHaveValue('Release notes reviewed.');
    fireEvent.click(send);

    expect(await reply.findByRole('status')).toHaveTextContent(
      'Accepted by the mailbox for reviewer. Recipient processing is pending.',
    );
    expect(message).toHaveValue('');
    const { idempotencyKey } = JSON.parse(String(fetchHq.mock.calls[1]?.[1]?.body));
    expect(idempotencyKey).toMatch(/^\d+(?:-\d+){3}$/);
    expect(fetchHq.mock.calls.slice(1)).toEqual(
      Array.from({ length: 2 }, () => [
        '/api/mailbox-send',
        expect.objectContaining({
          method: 'POST',
          body: JSON.stringify({
            idempotencyKey,
            projectId: 'project-1',
            type: 'result',
            to: 'reviewer',
            subject: 'Re: Review checklist',
            body: 'Release notes reviewed.',
            priority: 'high',
            audience: 'all',
          }),
        }),
      ]),
    );
    fireEvent.click(reply.getByRole('button', { name: 'Close composer' }));
    expect(navigation.router.replace).toHaveBeenLastCalledWith('/work/mailbox/?mail=mail-review', {
      scroll: false,
    });
  });
});
