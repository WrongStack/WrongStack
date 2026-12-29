import { act, fireEvent, render, screen } from '@testing-library/react';
import type { AgentWatchEntry } from '@wrongstack/webui-protocol';
import { beforeEach, describe, expect, it, vi } from 'vitest';

type Message = { type: string; payload?: unknown };

const sends: Message[] = [];
const client = {
  isConnected: true,
  on: () => () => undefined,
  send(message: Message) {
    sends.push(message);
  },
  withSession: (payload: Record<string, unknown>) => ({ ...payload, sessionId: 's1' }),
};
const confirm = vi.fn(async () => true);

vi.mock('@/hooks/useWebSocket', () => ({ useWebSocket: () => ({ client }) }));
vi.mock('../../src/components/ConfirmModal', () => ({ confirmModal: () => confirm() }));
vi.mock('@/stores', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/stores')>()),
  useActiveSessionId: () => 's1',
}));

const { useConfigStore } = await import('@/stores');
const { useAgentWatchStore } = await import('../../src/stores/agent-watch-store.js');
const { handleAgentWatchNotice, handleAgentWatchSnapshot } = await import(
  '../../src/hooks/ws-handlers/agent-watch-handlers.js'
);
const { AgentWatchStrip } = await import('../../src/components/ChatView/AgentWatchStrip.js');
const { AgentWatchNoticeRow } = await import(
  '../../src/components/ChatView/AgentWatchNoticeRow.js'
);
const { chatLane } = await import('../../src/stores/chat-lanes.js');

const sent = (type: string) => sends.filter((m) => m.type === type);

function snapshot(entries: AgentWatchEntry[]) {
  act(() => {
    handleAgentWatchSnapshot({ type: 'agent_watch.snapshot', payload: { entries } } as never);
  });
}

const watch: AgentWatchEntry = {
  kind: 'watch',
  id: 'pw-3',
  sessionId: 's1',
  label: 'dev server state',
  command: 'tail -f app.log',
  filter: 'READY|ERROR',
  until: Date.now() + 125_000,
};
const timer: AgentWatchEntry = {
  kind: 'timer',
  id: 'wk-2',
  sessionId: 's1',
  label: 'check the deploy',
  until: Date.now() + 45_000,
  everyS: 300,
  fires: 2,
};

beforeEach(() => {
  sends.length = 0;
  confirm.mockClear();
  useConfigStore.setState({ wsConnected: true });
  useAgentWatchStore.setState({ entries: [], notices: {} });
});

describe('AgentWatchStrip', () => {
  it('asks for the set on connect and shows nothing while the agent watches nothing', () => {
    const { container } = render(<AgentWatchStrip />);
    expect(sent('agent_watch.list')).toEqual([
      { type: 'agent_watch.list', payload: { sessionId: 's1' } },
    ]);
    // Another tab's watch is not this tab's.
    snapshot([{ ...watch, sessionId: 's2' }]);
    expect(container.innerHTML).toBe('');
  });

  it('shows a chip per watch and timer of this tab, with the time left', () => {
    render(<AgentWatchStrip />);
    snapshot([timer, watch, { ...watch, id: 'pw-9', sessionId: 's2', label: 'other tab' }]);
    const chips = screen.getAllByRole('button', { expanded: false });
    expect(chips.map((c) => c.getAttribute('aria-label'))).toEqual([
      'Watch: dev server state, 2m left',
      'Timer: check the deploy, next in 45s',
    ]);
    expect(screen.queryByText('other tab')).toBeNull();
  });

  it('opens a watch with its notices, and stops it for the user after confirmation', async () => {
    render(<AgentWatchStrip />);
    snapshot([watch]);
    act(() => {
      handleAgentWatchNotice({
        type: 'agent_watch.notice',
        payload: {
          sessionId: 's1',
          source: 'watch',
          handle: 'pw-3',
          title: 'process_watch pw-3 (dev server state): 1 new line.',
          body: 'READY on :5173',
          ts: Date.now(),
        },
      } as never);
    });
    fireEvent.click(screen.getByRole('button', { name: /Watch: dev server state/ }));
    const panel = screen.getByTestId('agent-watch-panel');
    expect(panel.textContent).toContain('tail -f app.log');
    expect(panel.textContent).toContain('Lines matching READY|ERROR');
    expect(panel.textContent).toContain('READY on :5173');

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /^Stop$/ }));
    });
    expect(confirm).toHaveBeenCalledOnce();
    expect(sent('agent_watch.stop')).toEqual([
      { type: 'agent_watch.stop', payload: { kind: 'watch', id: 'pw-3', sessionId: 's1' } },
    ]);

    // The ended watch leaves the strip with the next snapshot.
    snapshot([]);
    expect(screen.queryByTestId('agent-watch-strip')).toBeNull();
  });
});

describe('agent watch notices in the transcript', () => {
  it('prints a notice as a row in its own session, not a system bubble', () => {
    act(() => {
      handleAgentWatchNotice({
        type: 'agent_watch.notice',
        payload: {
          sessionId: 's1',
          source: 'timer',
          handle: 'wk-2',
          title: 'session_wakeup wk-2 fired (run 3), scheduled 15m ago.',
          body: 'prompt: check the deploy',
          ts: Date.now(),
        },
      } as never);
    });
    const last = chatLane('s1').messages.at(-1);
    expect(last).toMatchObject({
      role: 'system',
      content: 'session_wakeup wk-2 fired (run 3), scheduled 15m ago.',
      agentWatchNotice: { source: 'timer', handle: 'wk-2' },
    });
    expect(useAgentWatchStore.getState().notices['s1']?.at(-1)?.handle).toBe('wk-2');
  });

  it.each(['watch', 'timer', 'process', 'host'] as const)('names a %s as the source', (source) => {
    const notice = { sessionId: 's1', source, handle: 'h-1', title: 'told', ts: 1 };
    const { container } = render(<AgentWatchNoticeRow notice={notice} />);
    expect(container.textContent).toContain(`${source} h-1`);
  });

  it('drops a malformed notice', () => {
    const before = useAgentWatchStore.getState().notices['s1']?.length ?? 0;
    handleAgentWatchNotice({ type: 'agent_watch.notice', payload: { source: 'x' } } as never);
    expect(useAgentWatchStore.getState().notices['s1']?.length ?? 0).toBe(before);
  });

  it('folds long output under the row', () => {
    const body = Array.from({ length: 7 }, (_, i) => `line ${i + 1}`).join('\n');
    render(
      <AgentWatchNoticeRow
        notice={{
          sessionId: 's1',
          source: 'watch',
          handle: 'pw-3',
          title: 'process_watch pw-3 (logs): 7 new lines.',
          body,
          ts: Date.now(),
        }}
      />,
    );
    const row = screen.getByTestId('agent-watch-notice');
    expect(row.textContent).toContain('watch pw-3');
    expect(row.textContent).toContain('line 3');
    expect(row.textContent).not.toContain('line 4');
    fireEvent.click(screen.getByRole('button', { name: /Show 4 more lines/ }));
    expect(row.textContent).toContain('line 7');
  });
});
