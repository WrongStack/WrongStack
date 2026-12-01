// @vitest-environment jsdom

import '@testing-library/jest-dom/vitest';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import type { UserInputRequest } from '@wrongstack/contracts/types';
import type {
  HqKanbanSnapshotPayload,
  HqProjectRecord,
  HqWorktreeEventPayload,
} from '@wrongstack/hq';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { InboxView } from '../src/features/inbox/inbox-view';
import { KanbanView } from '../src/features/kanban/kanban-view';
import { WorktreesView } from '../src/features/worktrees/worktrees-view';
import { resetHqLocalPrefs } from '../src/hq/data/local-prefs';
import { useHqStore } from '../src/hq/data/store';
import { useToastStore } from '../src/hq/data/toast-store';
import { setFleetScope } from '../src/lib/use-scope';
import { event, liveSnapshot, snapshot, snapshotWithClient, T0 } from './hq/fixtures/hq';

const navigation = vi.hoisted(() => ({
  pathname: '/',
  params: new URLSearchParams(),
  router: { push: vi.fn(), replace: vi.fn() },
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
    machineIds: [],
    activeClients: 0,
    activeSessions: 0,
    activeSubagents: 0,
    totalCostUsd: 0,
    lastActivityAt: T0,
    status: 'idle',
  };
}

beforeEach(() => {
  navigation.params = new URLSearchParams();
  vi.clearAllMocks();
  useHqStore.setState(useHqStore.getInitialState(), true);
  useToastStore.setState(useToastStore.getInitialState(), true);
  resetHqLocalPrefs();
  fetchHq.mockReset();
  vi.stubGlobal('fetch', fetchHq);
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

function boardPayload(projectId: string, title: string): HqKanbanSnapshotPayload {
  return {
    projectId,
    generatedAt: T0,
    tombstones: [],
    boards: [
      {
        boardId: 'board-1',
        revision: 1,
        updatedAt: T0,
        board: {
          id: 'board-1',
          title,
          columns: [{ id: 'todo', title: 'Todo', order: 0 }],
          tasks: [
            {
              id: 'task-docs',
              title: 'Publish release notes',
              columnId: 'todo',
              order: 1,
              priority: 'high',
              status: 'ready',
              dependsOn: ['task-review', 'task-missing'],
            },
            {
              id: 'task-review',
              title: 'Review release notes',
              columnId: 'todo',
              order: 0,
              priority: 'medium',
              status: 'in_progress',
            },
          ],
        },
      },
    ],
  };
}

describe('Kanban', () => {
  beforeEach(() => {
    navigation.pathname = '/work/';
    const { clients } = snapshotWithClient('client-ordinary');
    const client = clients[0]!;
    useHqStore.setState({
      snapshot: {
        ...liveSnapshot('session-1', ['reviewer']),
        projects: [project('project-1', 'Delivery'), project('project-2', 'Support')],
        clients: [
          { ...client, capabilities: ['control.receive'] },
          {
            ...client,
            clientId: 'client-director',
            capabilities: ['control.receive', 'kanban.dispatch'],
          },
        ],
      },
    });
  });

  it('shows task dependencies and requires confirmation before dispatching to the project Director', async () => {
    navigation.params = new URLSearchParams('project=project-1&board=board-1&task=task-docs');
    fetchHq.mockImplementation(async (path) => {
      if (path === '/api/projects/project-1/kanban') {
        return Response.json(boardPayload('project-1', 'Delivery board'));
      }
      if (path === '/api/command') return Response.json({ commandId: 'fixture-command' });
      throw new Error(`Unexpected HQ request ${path}`);
    });

    await act(async () => {
      render(<KanbanView />);
    });
    const task = within(screen.getByRole('dialog', { name: 'Publish release notes' }));
    expect(task.getByRole('button', { name: 'Close task' })).toHaveFocus();
    expect(task.getByRole('heading', { name: 'Waits on 2 of 2' })).toBeVisible();
    expect(task.getByRole('button', { name: /not on this board/ })).toBeDisabled();
    fireEvent.click(task.getByRole('button', { name: /Review release notes/ }));
    expect(navigation.router.replace).toHaveBeenLastCalledWith(
      '/work/?project=project-1&board=board-1&task=task-review',
      { scroll: false },
    );

    const start = task.getByRole('button', { name: /Start a worker on this task/ });
    fireEvent.click(start);
    expect(task.getByRole('alert')).toHaveTextContent('2 dependencies are not finished yet');
    fireEvent.click(task.getByRole('button', { name: 'Cancel' }));
    expect(task.queryByRole('alert')).toBeNull();
    expect(fetchHq.mock.calls.some(([path]) => path === '/api/command')).toBe(false);

    fireEvent.change(task.getByRole('textbox', { name: 'Comment recorded with the change' }), {
      target: { value: '  Queue the release notes  ' },
    });
    fireEvent.click(task.getByRole('button', { name: /Start a worker on this task/ }));
    fireEvent.click(task.getByRole('button', { name: 'Confirm: start worker' }));
    expect(await task.findByRole('status')).toHaveTextContent('Dispatch queued.');
    expect(fetchHq.mock.calls.filter(([path]) => path === '/api/command')).toEqual([
      [
        '/api/command',
        expect.objectContaining({
          method: 'POST',
          body: JSON.stringify({
            clientId: 'client-director',
            type: 'kanban-dispatch',
            payload: {
              boardId: 'board-1',
              taskId: 'task-docs',
              comment: 'Queue the release notes',
            },
          }),
        }),
      ],
    ]);
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(navigation.router.replace).toHaveBeenLastCalledWith(
      '/work/?project=project-1&board=board-1',
      { scroll: false },
    );
  });

  it('keeps the newly selected board when the former project responds late', async () => {
    navigation.params = new URLSearchParams('project=project-1&board=board-1&task=task-docs');
    let finishDelivery!: (response: Response) => void;
    const delivery = new Promise<Response>((resolve) => {
      finishDelivery = resolve;
    });
    fetchHq.mockImplementation(async (path) => {
      if (path === '/api/projects/project-1/kanban') return delivery;
      if (path === '/api/projects/project-2/kanban') {
        return Response.json(boardPayload('project-2', 'Support board'));
      }
      throw new Error(`Unexpected HQ request ${path}`);
    });

    const view = render(<KanbanView />);
    expect(screen.getByText('Loading boards…')).toBeVisible();
    fireEvent.change(screen.getByRole('combobox', { name: 'Project' }), {
      target: { value: 'project-2' },
    });
    expect(navigation.router.replace).toHaveBeenLastCalledWith('/work/?project=project-2', {
      scroll: false,
    });
    navigation.params = new URLSearchParams('project=project-2');
    view.rerender(<KanbanView />);
    expect(await screen.findByRole('heading', { name: 'Support board' })).toBeVisible();

    await act(async () =>
      finishDelivery(Response.json(boardPayload('project-1', 'Delivery board'))),
    );
    expect(screen.getByRole('heading', { name: 'Support board' })).toBeVisible();
    expect(screen.queryByRole('heading', { name: 'Delivery board' })).toBeNull();
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('routes moves and assignments to the control client and becomes read-only on disconnect', async () => {
    navigation.params = new URLSearchParams('task=task-docs');
    fetchHq.mockImplementation(async (path) => {
      if (path === '/api/projects/project-1/kanban') {
        return Response.json(boardPayload('project-1', 'Delivery board'));
      }
      if (path === '/api/command') return Response.json({ commandId: 'fixture-command' });
      throw new Error(`Unexpected HQ request ${path}`);
    });

    await act(async () => {
      render(<KanbanView />);
    });
    const task = within(screen.getByRole('dialog', { name: 'Publish release notes' }));
    const stage = task.getByRole('combobox', { name: 'Move to stage' });
    fireEvent.change(stage, { target: { value: 'backlog' } });
    expect(stage).toHaveValue('backlog');
    await act(async () => {
      fireEvent.click(task.getByRole('button', { name: 'Move' }));
    });
    expect(task.getByRole('status')).toHaveTextContent('Move queued.');
    expect(task.getByRole('combobox', { name: 'Assign to agent' })).toHaveValue(
      'session-1:reviewer',
    );
    await act(async () => {
      fireEvent.click(task.getByRole('button', { name: 'Assign' }));
    });
    expect(task.getByRole('status')).toHaveTextContent('Assign queued.');

    const requests = fetchHq.mock.calls
      .filter(([path, init]) => path === '/api/command' && init?.method === 'POST')
      .map(([, init]) => JSON.parse(String(init?.body)));
    const payload = { boardId: 'board-1', taskId: 'task-docs' };
    expect(requests).toEqual([
      {
        clientId: 'client-ordinary',
        type: 'kanban-transition',
        payload: { ...payload, to: 'backlog', comment: 'HQ: move “Publish release notes”' },
      },
      {
        clientId: 'client-ordinary',
        type: 'kanban-assign',
        payload: {
          ...payload,
          agentId: 'reviewer',
          assignee: 'agent-reviewer',
          comment: 'HQ: assign “Publish release notes”',
        },
      },
    ]);

    const snapshot = useHqStore.getState().snapshot!;
    act(() =>
      useHqStore.setState({
        snapshot: {
          ...snapshot,
          clients: snapshot.clients.map((client) => ({ ...client, connected: false })),
        },
      }),
    );
    expect(task.getByText(/Read only — no client of this project/)).toBeVisible();
    expect(task.queryByRole('button', { name: 'Move' })).toBeNull();
    expect(task.queryByRole('button', { name: /Start a worker/ })).toBeNull();
  });
});

function worktreeEvent(projectId: string, payload: HqWorktreeEventPayload, offsetMs = 0) {
  return event(`event-${payload.handleId}-${payload.kind}`, {
    type: 'worktree.event',
    projectId,
    timestamp: new Date(Date.parse(T0) + offsetMs).toISOString(),
    payload,
  });
}

const conflictLane = {
  handleId: 'branch-conflict',
  ownerId: 'agent-1',
  branch: 'wstack/ap/notes',
  baseBranch: 'main',
};
const runningLane = {
  handleId: 'branch-running',
  ownerId: 'agent-2',
  branch: 'wstack/ap/review',
  baseBranch: 'main',
};

describe('Worktrees', () => {
  beforeEach(() => {
    navigation.pathname = '/system/worktrees/';
    useHqStore.setState({
      snapshot: {
        ...snapshot(),
        projects: [project('project-1', 'Delivery'), project('project-2', 'Support')],
      },
    });
    fetchHq.mockImplementation(async (path) => {
      if (path === '/api/events?type=worktree.event&limit=500') {
        return Response.json({
          events: [
            worktreeEvent(
              'project-1',
              { ...conflictLane, kind: 'conflict', conflictFiles: ['notes.md'] },
              3000,
            ),
            worktreeEvent('project-1', { ...conflictLane, kind: 'allocated' }),
            worktreeEvent('project-2', { ...runningLane, kind: 'allocated' }),
          ],
        });
      }
      throw new Error(`Unexpected HQ request ${path}`);
    });
  });

  it('shows a conflict with its files and clears the old lane when changing projects', async () => {
    navigation.params = new URLSearchParams('project=project-1');
    const view = render(<WorktreesView />);
    const attention = within(await screen.findByRole('region', { name: 'Needs a person' }));
    fireEvent.click(attention.getByRole('button', { name: /Merge conflict/ }));
    expect(navigation.router.replace).toHaveBeenLastCalledWith(
      '/system/worktrees/?project=project-1&lane=branch-conflict',
      { scroll: false },
    );
    navigation.params = new URLSearchParams('project=project-1&lane=branch-conflict');
    view.rerender(<WorktreesView />);
    const detail = within(screen.getByRole('region', { name: 'wstack/ap/notes' }));
    expect(detail.getByText('Conflicts in notes.md.')).toBeVisible();
    expect(detail.getByText('Checkout created')).toBeVisible();

    fireEvent.change(screen.getByRole('combobox', { name: 'Project' }), {
      target: { value: 'project-2' },
    });
    expect(navigation.router.replace).toHaveBeenLastCalledWith(
      '/system/worktrees/?project=project-2',
      { scroll: false },
    );
    navigation.params = new URLSearchParams('project=project-2');
    view.rerender(<WorktreesView />);
    expect(screen.getByRole('region', { name: 'wstack/ap/review' })).toBeVisible();
    expect(screen.queryByRole('region', { name: 'Needs a person' })).toBeNull();
  });

  it('updates the elapsed time for a linked live worktree outside the project scope', async () => {
    vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'] });
    vi.setSystemTime(Date.parse(T0) + 10_000);
    setFleetScope({ kind: 'project', id: 'project-1' });
    navigation.params = new URLSearchParams('project=project-2&lane=branch-running');

    render(<WorktreesView />);
    const timeline = within(await screen.findByRole('region', { name: 'Timeline' }));
    expect(timeline.getByRole('button', { name: /review.*Running.*10s/ })).toBeVisible();
    expect(timeline.queryByRole('button', { name: /Merge conflict/ })).toBeNull();

    await act(async () => {
      await vi.advanceTimersByTimeAsync(5000);
    });

    expect(timeline.getByRole('button', { name: /review.*Running.*15s/ })).toHaveAttribute(
      'aria-current',
      'true',
    );
  });
});

const approvalRequest = () =>
  event('approval-request', {
    type: 'approval.requested',
    clientId: 'client-1',
    sessionId: 'session-approval',
    payload: {
      toolUseId: 'tool-1',
      toolName: 'read_notes',
      suggestedPattern: 'read_notes',
      deadlineAt: Date.now() + 60_000,
      destructive: false,
    },
  });

function inboxResponses(capabilities: readonly string[]): void {
  fetchHq.mockImplementation(async (path) => {
    if (path.startsWith('/api/events?type=approval.requested')) {
      return Response.json({ events: [approvalRequest()] });
    }
    if (path.startsWith('/api/events?type=')) return Response.json({ events: [] });
    if (path === '/api/alerts') return Response.json({ active: [] });
    if (path === '/api/auth/status') return Response.json({ capabilities });
    if (path === '/api/command') return Response.json({ commandId: 'fixture-approval' });
    throw new Error(`Unexpected HQ request ${path}`);
  });
}

describe('Inbox', () => {
  beforeEach(() => {
    navigation.pathname = '/inbox/';
    navigation.params = new URLSearchParams('item=approval%3Atool-1');
    const live = liveSnapshot('session-issue', ['reviewer']);
    const session = live.liveSessions![0]!;
    useHqStore.setState({
      connected: true,
      snapshot: {
        ...live,
        clients: snapshotWithClient('client-1').clients,
        liveSessions: [
          {
            ...session,
            agents: session.agents.map((agent) => ({ ...agent, status: 'error' })),
          },
        ],
      },
    });
  });

  it('submits answers from every tab, retains the draft on failure and clears the resolved request', async () => {
    const request: UserInputRequest = {
      id: 'release-input',
      title: 'Release checklist',
      submitLabel: 'Send decisions',
      tabs: [
        {
          id: 'scope',
          label: 'Scope',
          questions: [
            {
              id: 'target',
              prompt: 'Target',
              required: true,
              kind: 'single_select',
              recommendedOptionIds: ['staging'],
              recommendationReason: 'Start in the test environment.',
              options: [{ id: 'staging', label: 'Staging' }],
              allowCustomResponse: true,
            },
            {
              id: 'checks',
              prompt: 'Checks',
              kind: 'multi_select',
              recommendedOptionIds: ['unit'],
              options: [
                { id: 'unit', label: 'Unit' },
                { id: 'integration', label: 'Integration' },
              ],
              allowCustomResponse: true,
            },
          ],
        },
        {
          id: 'notes',
          label: 'Notes',
          questions: [
            {
              id: 'comment',
              prompt: 'Comment',
              kind: 'text',
              required: true,
              placeholder: 'Add a note',
            },
            { id: 'owner', prompt: 'Owner', kind: 'text', required: true },
            { id: 'window', prompt: 'Window', kind: 'text', recommendedText: 'After lunch' },
          ],
        },
      ],
    };
    navigation.params = new URLSearchParams('item=question%3Arelease-input');
    let respond!: (response: Response) => void;
    const first = new Promise<Response>((resolve) => {
      respond = resolve;
    });
    let attempts = 0;
    fetchHq.mockImplementation(async (path) => {
      if (path === '/api/events?type=user_input.requested&limit=200') {
        return Response.json({
          events: [
            event('release-question', {
              type: 'user_input.requested',
              sessionId: 'session-release',
              payload: { request },
            }),
          ],
        });
      }
      if (path.startsWith('/api/events?type=')) return Response.json({ events: [] });
      if (path === '/api/alerts') return Response.json({ active: [] });
      if (path === '/api/auth/status') return Response.json({ capabilities: [] });
      if (path === '/api/command') {
        return ++attempts === 1 ? first : Response.json({ commandId: 'fixture-answer' });
      }
      throw new Error(`Unexpected HQ request ${path}`);
    });

    render(<InboxView />);
    const submit = await screen.findByRole('button', { name: 'Send decisions' });
    expect(submit).toBeDisabled();
    const target = within(screen.getByRole('group', { name: /^Target/ }));
    expect(target.getByRole('radio', { name: /^Staging/ })).toBeChecked();
    expect(target.getByText('Start in the test environment.')).toBeVisible();
    fireEvent.focus(target.getByRole('textbox', { name: 'Custom answer' }));
    expect(target.getByRole('radio', { name: /^Staging/ })).not.toBeChecked();
    fireEvent.change(target.getByRole('textbox', { name: 'Custom answer' }), {
      target: { value: '  Test lab  ' },
    });
    const checks = within(screen.getByRole('group', { name: 'Checks' }));
    fireEvent.click(checks.getByRole('checkbox', { name: /^Unit/ }));
    fireEvent.click(checks.getByRole('checkbox', { name: 'Integration' }));
    fireEvent.click(checks.getByRole('checkbox', { name: 'Select custom answer' }));
    fireEvent.change(checks.getByRole('textbox', { name: 'Custom answer' }), {
      target: { value: '  Smoke  ' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Notes' }));
    expect(within(screen.getByRole('group', { name: 'Window' })).getByRole('textbox')).toHaveValue(
      'After lunch',
    );
    fireEvent.change(screen.getByPlaceholderText('Add a note'), {
      target: { value: '  Run tomorrow  ' },
    });
    expect(submit).toBeDisabled();
    const owner = within(screen.getByRole('group', { name: /^Owner/ }));
    const delegate = owner.getByRole('button', { name: /^You decide/ });
    fireEvent.click(delegate);
    expect(submit).toBeEnabled();
    fireEvent.click(delegate);
    expect(submit).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: 'Let model decide unanswered' }));
    expect(delegate).toHaveAttribute('aria-pressed', 'true');
    expect(submit).toBeEnabled();

    fireEvent.click(submit);
    expect(screen.getByRole('button', { name: 'Submitting…' })).toBeDisabled();
    await act(async () => respond(Response.json({ error: 'Queue unavailable' }, { status: 503 })));
    expect(submit).toBeEnabled();
    expect(screen.getByPlaceholderText('Add a note')).toHaveValue('  Run tomorrow  ');
    expect(useToastStore.getState().toasts).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ message: expect.stringContaining('Queue unavailable') }),
      ]),
    );
    await act(async () => fireEvent.click(submit));
    const response = {
      requestId: request.id,
      status: 'submitted',
      answers: [
        {
          questionId: 'target',
          selectedOptionIds: [],
          text: 'Test lab',
          delegated: false,
          usedRecommendation: false,
        },
        {
          questionId: 'checks',
          selectedOptionIds: ['integration'],
          text: 'Smoke',
          delegated: false,
          usedRecommendation: false,
        },
        {
          questionId: 'comment',
          selectedOptionIds: [],
          text: 'Run tomorrow',
          delegated: false,
          usedRecommendation: false,
        },
        { questionId: 'owner', selectedOptionIds: [], delegated: true, usedRecommendation: false },
        {
          questionId: 'window',
          selectedOptionIds: [],
          text: 'After lunch',
          delegated: false,
          usedRecommendation: true,
        },
      ],
    };
    const command = {
      clientId: 'client-1',
      type: 'answer-input',
      payload: { requestId: request.id, response, sessionId: 'session-release' },
    };
    expect(
      fetchHq.mock.calls
        .filter(([path, init]) => path === '/api/command' && init?.method === 'POST')
        .map(([, init]) => JSON.parse(String(init?.body))),
    ).toEqual([command, command]);

    act(() =>
      useHqStore.getState().applyEvent(
        event('release-answered', {
          type: 'user_input.resolved',
          payload: { requestId: request.id, response, source: 'user' },
        }),
      ),
    );
    expect(screen.queryByRole('heading', { name: request.title })).toBeNull();
  });

  it('sends a one-off refusal to the original session and opens the next issue after resolution', async () => {
    inboxResponses(['control.approve.once']);

    render(<InboxView />);
    const approval = within(await screen.findByRole('article', { name: 'read_notes' }));
    const decisions = within(screen.getByRole('region', { name: 'Decisions' }));
    expect(
      decisions.getByRole('button', { name: /read_notes is waiting for approval/ }),
    ).toHaveAttribute('aria-current', 'true');
    await act(async () => {
      fireEvent.click(approval.getByRole('button', { name: 'Refuse once' }));
    });
    expect(approval.queryByText(/Remember a decision/)).toBeNull();
    expect(fetchHq.mock.calls.filter(([path]) => path === '/api/command')).toEqual([
      [
        '/api/command',
        expect.objectContaining({
          method: 'POST',
          body: JSON.stringify({
            clientId: 'client-1',
            type: 'approve',
            payload: { toolUseId: 'tool-1', decision: 'no', sessionId: 'session-approval' },
          }),
        }),
      ],
    ]);
    expect(approval.getByRole('heading', { name: 'read_notes' })).toBeVisible();

    act(() =>
      useHqStore.getState().applyEvent(
        event('approval-resolved', {
          type: 'approval.resolved',
          payload: { toolUseId: 'tool-1', toolName: 'read_notes', decision: 'no', source: 'user' },
        }),
      ),
    );

    expect(screen.queryByRole('article', { name: 'read_notes' })).toBeNull();
    expect(
      screen.getByRole('heading', { name: 'agent-reviewer stopped with an error' }),
    ).toBeVisible();
    const issue = within(screen.getByRole('region', { name: 'Issues' }));
    const issueRow = issue.getByRole('button', { name: /agent-reviewer/ });
    expect(issueRow).toHaveAttribute('aria-current', 'true');
    fireEvent.click(issueRow);
    expect(navigation.router.replace).toHaveBeenLastCalledWith(
      '/inbox/?item=agent%3Asession-issue%3Areviewer',
      { scroll: false },
    );
    fireEvent.click(screen.getByRole('button', { name: 'Open conversation' }));
    expect(useHqStore.getState()).toMatchObject({
      selectedSessionId: 'session-issue',
      selectedAgentId: 'reviewer',
    });
    expect(navigation.router.push).toHaveBeenLastCalledWith('/fleet/console/');
  });

  it('shows pending decisions without answer controls to a read-only credential', async () => {
    inboxResponses([]);
    render(<InboxView />);

    const approval = within(await screen.findByRole('article', { name: 'read_notes' }));
    expect(await approval.findByText(/This login can watch prompts/)).toBeVisible();
    expect(approval.queryByRole('button', { name: 'Allow once' })).toBeNull();
    expect(approval.queryByRole('button', { name: 'Refuse once' })).toBeNull();
    expect(approval.queryByText(/Remember a decision/)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'All items' }));
    expect(navigation.router.replace).toHaveBeenLastCalledWith('/inbox/', { scroll: false });
    expect(fetchHq.mock.calls.some(([path]) => path === '/api/command')).toBe(false);
  });
});
