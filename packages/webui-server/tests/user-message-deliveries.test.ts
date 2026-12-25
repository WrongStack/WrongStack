import { describe, expect, it, vi } from 'vitest';
import { createConversationOperations } from '../src/server/conversation-operations.js';

type Sent = { type: string; payload: Record<string, unknown> };

/** One host with one live session whose runs finish only when released. */
function host() {
  let finish: () => void = () => undefined;
  const run = vi.fn(
    () =>
      new Promise((resolve) => {
        finish = () => resolve({ status: 'completed', iterations: 1, finalText: 'ok' });
      }),
  );
  let busy = false;
  let refuse = false;
  const routes = createConversationOperations({
    getAgent: () =>
      ({
        run,
        ctx: {
          provider: { id: 'provider', capabilities: { vision: true } },
          model: 'model',
          messages: [],
          meta: {},
          session: { id: 's1', append: vi.fn(async () => undefined) },
        },
        tools: { list: () => [] },
      }) as never,
    getSessionId: () => 's1',
    runControl: {
      begin: () => {
        if (busy || refuse) return undefined;
        busy = true;
        return new AbortController();
      },
      end: () => {
        busy = false;
      },
      abort: vi.fn(),
    },
    pendingConfirms: new Map(),
    submitUserInput: vi.fn(),
    send: (ws, message) => ws.send(JSON.stringify(message)),
    notifyAbort: vi.fn(),
  });
  const message = (ws: ReturnType<typeof socket>, payload: Record<string, unknown> = {}) =>
    routes.userMessage(
      ws as never,
      {
        type: 'user_message',
        payload: { sessionId: 's1', id: 'm1', requestId: 'm1', content: 'hi', ...payload },
      } as never,
    );
  const acks = (ws: ReturnType<typeof socket>) =>
    ws.send.mock.calls
      .map(([data]) => JSON.parse(data) as Sent)
      .filter((m) => m.type === 'key.operation_result')
      .map((m) => m.payload);
  return {
    message,
    acks,
    run,
    finish: () => finish(),
    refuseRuns: (value: boolean) => {
      refuse = value;
    },
  };
}
const socket = () => ({ send: vi.fn((_data: string) => undefined) });

describe('a user message that arrives twice', () => {
  it('runs once and is confirmed again on the new connection', async () => {
    const h = host();
    const second = socket();
    const running = h.message(socket());
    await vi.waitFor(() => expect(h.run).toHaveBeenCalledTimes(1));
    // The page reconnected without having seen the confirmation.
    await h.message(second);
    expect(h.run).toHaveBeenCalledTimes(1);
    expect(h.acks(second)).toEqual([
      expect.objectContaining({
        success: true,
        phase: 'user_message',
        requestId: 'm1',
        repeated: true,
      }),
    ]);
    h.finish();
    await running;
    // Also after the run has ended.
    const third = socket();
    await h.message(third);
    expect(h.run).toHaveBeenCalledTimes(1);
    expect(h.acks(third)).toHaveLength(1);
  });

  it('runs a repeat whose first copy was refused', async () => {
    const h = host();
    h.refuseRuns(true);
    await h.message(socket());
    expect(h.run).not.toHaveBeenCalled();
    h.refuseRuns(false);
    const running = h.message(socket());
    await vi.waitFor(() => expect(h.run).toHaveBeenCalledTimes(1));
    h.finish();
    await running;
  });

  it('keeps other messages and messages without an id apart', async () => {
    const h = host();
    for (const payload of [
      { requestId: 'a' },
      { requestId: 'b' },
      { requestId: undefined },
      { requestId: undefined },
    ]) {
      const calls = h.run.mock.calls.length;
      const running = h.message(socket(), payload);
      await vi.waitFor(() => expect(h.run).toHaveBeenCalledTimes(calls + 1));
      h.finish();
      await running;
    }
    expect(h.run).toHaveBeenCalledTimes(4);
  });
});
