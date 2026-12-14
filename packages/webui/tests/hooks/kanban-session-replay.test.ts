import { beforeEach, expect, it, vi } from 'vitest';
import { handleSessionStart } from '@/hooks/ws-handlers/session-replay-handlers';
import { useKanbanStore, useUIStore } from '@/stores';
import { useChatLanes } from '@/stores/chat-lanes';
import { useSessionLanes } from '@/stores/session-lanes';

const { send, switchRequested } = vi.hoisted(() => ({
  send: vi.fn(),
  switchRequested: vi.fn(() => false),
}));
vi.mock('@/lib/ws-client', () => ({
  getWSClient: () => ({
    send,
    listSavedProviders: vi.fn(),
    consumeRequestedSwitch: switchRequested,
  }),
}));

function announce(sessionId: string, withHistory = true) {
  handleSessionStart({
    type: 'session.start',
    payload: {
      sessionId,
      provider: 'local',
      model: 'fixture',
      replayMessages: withHistory ? [{ role: 'user', content: 'prior message' }] : [],
    },
  });
}

beforeEach(() => {
  useChatLanes.setState({ lanes: {}, activeSessionId: '__unbound__' });
  useSessionLanes.setState({ lanes: {}, activeSessionId: '__unbound__' });
  switchRequested.mockReturnValueOnce(true);
  announce('current', false);
  useUIStore.getState().setCurrentView('kanban');
  useKanbanStore.getState().setActiveBoardId('selected');
  send.mockClear();
});

it.each([true, false])(
  'keeps the active Kanban view and catches up on replay (history: %s)',
  (history) => {
    announce('current', history);
    expect(useUIStore.getState().currentView).toBe('kanban');
    expect(send).toHaveBeenCalledWith({
      type: 'kanban.get',
      payload: { sessionId: 'current', boardId: 'selected' },
    });
  },
);

it('does not refresh the foreground board for a background tab', () => {
  announce('other');
  expect(useUIStore.getState().currentView).toBe('kanban');
  expect(send).not.toHaveBeenCalledWith(expect.objectContaining({ type: 'kanban.get' }));
});

it('still opens chat on a requested session switch', () => {
  switchRequested.mockReturnValueOnce(true);
  announce('other');
  expect(useUIStore.getState().currentView).toBe('chat');
  expect(send).not.toHaveBeenCalledWith(expect.objectContaining({ type: 'kanban.get' }));
});
