import { beforeEach, describe, expect, it, vi } from 'vitest';
import { handleRunResult } from '@/hooks/ws-handlers/chat-run-result';
import { handleSessionStart } from '@/hooks/ws-handlers/session-replay-handlers';
import { buildBugHuntMessage } from '@/lib/bug-hunt-message';
import { useBugHuntRunStore } from '@/stores/bug-hunt-run-store';
import { useChatLanes } from '@/stores/chat-lanes';
import { useSessionLanes } from '@/stores/session-lanes';

const sendMessage = vi.hoisted(() => vi.fn(() => 'next-round'));
vi.mock('@/lib/ws-client', () => ({
  getWSClient: () => ({ send: vi.fn(), sendMessage, consumeRequestedSwitch: () => false }),
}));
vi.mock('@/lib/favicon', () => ({ setFaviconStatus: vi.fn() }));
vi.mock('@/lib/chime', () => ({ playCompletionChime: vi.fn() }));
vi.mock('@/lib/notify', () => ({
  ensureNotificationPermission: vi.fn(),
  notifyIfHidden: vi.fn(),
}));

const sessionId = 'replayed-hunt-session';
const huntPrompt = buildBugHuntMessage('Inspect WebUI request handling', {
  scope: 'packages/webui',
  currentRound: 1,
  maxBugs: 3,
});

function replayRunningSession(replayMessages: Array<{ role: string; content: string }>) {
  const payload = {
    sessionId,
    model: 'test-model',
    provider: 'test-provider',
    replayReason: 'redisplay',
    isRunning: true,
    replayMessages,
  };
  handleSessionStart({ type: 'session.start', payload });
}

function finishRun(requestId: string) {
  handleRunResult({
    type: 'run.result',
    payload: { sessionId, requestId, status: 'done', iterations: 1 },
  });
}

describe('bug hunt recovery from WebUI session replay', () => {
  beforeEach(() => {
    sendMessage.mockClear();
    useBugHuntRunStore.setState({ runs: {} });
    useChatLanes.setState({ lanes: {}, activeSessionId: '__unbound__' });
    useSessionLanes.setState({ lanes: {}, activeSessionId: '__unbound__' });
  });

  it('continues an active hunt when its prompt is the latest user turn', () => {
    replayRunningSession([
      { role: 'user', content: 'Show workspace status' },
      { role: 'user', content: huntPrompt },
      { role: 'assistant', content: 'Checking the completion handler' },
    ]);
    finishRun('hunt-round-one');

    expect(sendMessage).toHaveBeenCalledExactlyOnceWith(
      expect.stringContaining("This is round 2/3; we're continuing the bug hunt."),
      undefined,
      false,
      sessionId,
    );
  });

  it('does not continue a stopped hunt when a later ordinary prompt finishes', () => {
    replayRunningSession([
      { role: 'user', content: huntPrompt },
      { role: 'assistant', content: 'Round one finished' },
      { role: 'user', content: 'Show workspace status' },
    ]);
    finishRun('ordinary-prompt');

    expect(sendMessage).not.toHaveBeenCalled();
    expect(useBugHuntRunStore.getState().runs[sessionId]).toBeUndefined();
  });
});
