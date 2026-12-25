/**
 * A page counts itself idle when the final answer arrives; the run holds its
 * lock until `run.result`. What a person writes in between, or in a window that
 * does not know of the run yet, must not be lost.
 */
import { describe, expect, it, vi } from 'vitest';
import type { WebSocket } from 'ws';
import { createConversationOperations } from '../src/server/conversation-operations.js';

const ws = {} as WebSocket;
const PNG =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
type Frame = { to: string; type: string; payload: Record<string, unknown> };

function host() {
  const frames: Frame[] = [];
  const runs: { input: unknown; end: () => void }[] = [];
  let lock: AbortController | undefined;
  const add = (to: string) => (message: { type: string; payload: unknown }) =>
    frames.push({ to, ...message } as Frame);
  const toWriter = add('writer');
  const routes = createConversationOperations({
    getAgent: () =>
      ({
        run: (input: unknown) =>
          new Promise((resolve) => {
            runs.push({
              input,
              end: () => resolve({ status: 'completed', iterations: 1, finalText: 'answer' }),
            });
          }),
        ctx: {
          provider: { id: 'p', capabilities: { vision: true } },
          model: 'm',
          messages: [],
          meta: {},
        },
        tools: { list: () => [] },
      }) as never,
    getSessionId: () => 's1',
    runControl: {
      begin: () => {
        if (lock) return undefined;
        lock = new AbortController();
        return lock;
      },
      end: () => {
        lock = undefined;
      },
      abort: vi.fn(),
    },
    pendingConfirms: new Map(),
    submitUserInput: vi.fn(),
    send: (_ws, message) => toWriter(message),
    broadcast: add('session'),
    notifyAbort: vi.fn(),
  });
  return {
    frames,
    runs,
    holdLock: () => {
      lock = new AbortController();
    },
    of: (type: string) => frames.filter((frame) => frame.type === type),
    write: (payload: Record<string, unknown>) =>
      routes.userMessage(ws, { type: 'user_message', payload } as never),
  };
}

describe('a message written while the run still holds its lock', () => {
  it('waits for the run and is answered next, once', async () => {
    const h = host();
    const first = h.write({ id: 'm1', requestId: 'm1', content: 'one' });
    await vi.waitFor(() => expect(h.runs).toHaveLength(1));

    await h.write({
      id: 'm2',
      requestId: 'm2',
      content: 'two',
      images: [{ data: PNG, mediaType: 'image/png' }],
    });
    // Sent again after a reconnect: not a second prompt.
    await h.write({ id: 'm2', requestId: 'm2', content: 'two' });
    expect(h.of('error')).toEqual([]);
    expect(h.runs).toHaveLength(1);
    expect(h.of('key.operation_result').map((frame) => frame.payload)).toMatchObject([
      { requestId: 'm1', success: true },
      { requestId: 'm2', success: true, queued: true },
      { requestId: 'm2', success: true, repeated: true },
    ]);

    h.runs[0]!.end();
    await first;
    await vi.waitFor(() => expect(h.runs).toHaveLength(2));
    expect(JSON.stringify(h.runs[1]!.input)).toContain('two');
    expect(JSON.stringify(h.runs[1]!.input)).toContain(PNG);
    // Pages add the bubble from this; the writer takes its own back by the id.
    expect(h.of('queue.drained').map((frame) => frame.payload['item'])).toMatchObject([
      { text: 'two', requestId: 'm2' },
    ]);
    expect(h.of('session.user_message')).toHaveLength(1);
    h.runs[1]!.end();
    await vi.waitFor(() => expect(h.of('run.result')).toHaveLength(2));
    expect(h.runs).toHaveLength(2);
  });

  it('is refused as before when nothing here would start it', async () => {
    const h = host();
    // A client that follows no request ids retries by itself.
    void h.write({ id: 'm1', content: 'one' });
    await vi.waitFor(() => expect(h.runs).toHaveLength(1));
    await h.write({ id: 'm2', content: 'two' });
    // A queued prompt has no fresh context.
    await h.write({ id: 'm3', requestId: 'm3', content: 'new topic', freshContext: true });
    expect(h.of('error')).toHaveLength(2);

    // The lock is held by a run of another surface; its end drains no queue.
    const other = host();
    other.holdLock();
    await other.write({ id: 'm4', requestId: 'm4', content: 'two' });
    expect(other.of('error')).toHaveLength(1);
    expect(other.of('queue.state')).toEqual([]);
  });
});
