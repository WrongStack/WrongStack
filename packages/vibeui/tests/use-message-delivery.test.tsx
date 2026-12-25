/**
 * @vitest-environment jsdom
 */
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

type Frame = { type: string; payload?: Record<string, unknown> };
let transport: { onMessage: (frame: Frame) => void; onState: (next: string) => void };
let sent: Frame[] = [];
vi.mock('../src/lib/transport.js', () => ({
  VibeTransport: class {
    constructor(opts: typeof transport) {
      transport = opts;
    }
    async connect() {}
    send(type: string, payload: Record<string, unknown>) {
      sent.push({ type, payload });
      return true;
    }
    close() {}
  },
}));
const { useSession } = await import('../src/lib/use-session.js');

let root: Root;
let api: ReturnType<typeof useSession>;
const messages = () => sent.filter((m) => m.type === 'user_message').map((m) => m.payload!);
const start = (sessionId: string, extra: Record<string, unknown>) => ({
  type: 'session.start',
  payload: { sessionId, provider: 'p', model: 'm', cwd: '/x', isRunning: false, ...extra },
});
const run = (fn: () => void) =>
  act(async () => {
    fn();
    await vi.advanceTimersByTimeAsync(1);
  });
const connect = (eventEpoch: string, sessionId = 's1') =>
  run(() => {
    transport.onState('open');
    transport.onMessage(
      start(sessionId, {
        eventEpoch,
        protocolVersion: 1,
        protocolCapabilities: ['session.user-dedupe'],
      }),
    );
  });
/** The answer to the `session.resume` that every reconnect sends. */
const resumed = () =>
  run(() => transport.onMessage(start('s1', { reset: true, replayMessages: [] })));
const reconnect = async (eventEpoch: string) => {
  await run(() => transport.onState('closed'));
  sent = [];
  await connect(eventEpoch);
};
const confirm = (requestId: unknown, extra = {}) =>
  run(() =>
    transport.onMessage({
      type: 'key.operation_result',
      payload: { success: true, phase: 'user_message', message: 'accepted', requestId, ...extra },
    }),
  );

describe('a VibeUI message whose connection dies', () => {
  beforeEach(async () => {
    vi.useFakeTimers();
    localStorage.clear();
    sent = [];
    root = createRoot(document.createElement('div'));
    function Harness() {
      api = useSession();
      return null;
    }
    await act(async () => root.render(<Harness />));
    await connect('a');
    await run(() => void api.submit('do it', []));
    expect(messages()).toHaveLength(1);
  });
  afterEach(async () => {
    await act(async () => root.unmount());
    vi.useRealTimers();
  });

  it('leaves the transcript while it waits for a run this page did not know of', async () => {
    const id = messages()[0]!.requestId;
    await confirm(id, { queued: true });
    expect(api.state.messages).toEqual([]);
    await run(() =>
      transport.onMessage({
        type: 'queue.drained',
        payload: { sessionId: 's1', item: { id: 'q1', text: 'do it', addedAt: 1, requestId: id } },
      }),
    );
    expect(api.state.messages.map((m) => m.text)).toEqual(['do it']);
  });

  it('is sent again, once, after the session has been resumed', async () => {
    const id = messages()[0]!.requestId;
    expect(id).toEqual(expect.any(String));
    await reconnect('a');
    expect(messages()).toEqual([]);
    await resumed();
    expect(messages()).toEqual([expect.objectContaining({ requestId: id, content: 'do it' })]);
    await confirm(id);
    expect(api.state.messages.map((m) => m.text)).toEqual(['do it']);
    expect(api.state.notice).toBe('');
    await reconnect('a');
    await resumed();
    expect(messages()).toEqual([]);
  });

  it('is not shown twice when the server had it already', async () => {
    const id = messages()[0]!.requestId;
    await reconnect('a');
    await resumed();
    await confirm(id, { repeated: true });
    expect(api.state.messages).toEqual([]);
  });

  it('goes back to the input when the server was restarted meanwhile', async () => {
    await reconnect('b');
    await resumed();
    expect(messages()).toEqual([]);
    expect(api.draftRequest).toMatchObject({ sessionId: 's1', text: 'do it' });
    expect(api.state.running).toBe(false);
    await run(() =>
      transport.onMessage({
        type: 'key.operation_result',
        payload: { success: true, message: 'Resumed session s1' },
      }),
    );
    await act(async () => void (await vi.advanceTimersByTimeAsync(10)));
    expect(api.state.notice).toMatch(/back in the input/);
  });

  it('goes back to the input when the server refuses it', async () => {
    const id = messages()[0]!.requestId;
    await run(() =>
      transport.onMessage({
        type: 'error',
        payload: {
          sessionId: 's1',
          phase: 'user_message',
          message: 'Agent is already processing a request.',
          requestId: id,
        },
      }),
    );
    expect(api.draftRequest).toMatchObject({ sessionId: 's1', text: 'do it' });
    expect(api.state.messages.filter((m) => m.id === id)).toEqual([]);
    expect(api.state.notice).toMatch(/already processing/);
  });

  it('says so when the confirmation takes long, and not when it came', async () => {
    await act(async () => void (await vi.advanceTimersByTimeAsync(5_100)));
    expect(api.state.notice).toMatch(/not confirmed/);
    await confirm(messages()[0]!.requestId);
    expect(api.state.notice).toBe('');
  });
});
