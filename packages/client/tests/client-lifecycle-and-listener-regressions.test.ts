/**
 * Regression tests for WrongStackClient lifecycle and listener dispatch:
 * - F3098: connect() cleans up its socket and blocks background reconnects if
 *   initial subscribe() throws after open() succeeded.
 * - F3099: post() and send() immediately report code='closed' (non-retryable)
 *   right after close(), before the async socket 'close' event arrives.
 * - F3100: dispatch() snapshots listeners and checks live membership so a
 *   re-registering listener is never invoked twice for the same frame.
 */
import { describe, expect, it } from 'vitest';
import { WrongStackClient, type WrongStackError } from '../src/index.js';

type Listener = (event: unknown) => void;

class TestSocket {
  static all: TestSocket[] = [];
  static throwOnSend = false;
  static asyncClose = false;
  readyState = 0;
  closeCalls = 0;
  sentCount = 0;
  private readonly listeners = new Map<string, Listener[]>();

  constructor(readonly url: string) {
    TestSocket.all.push(this);
  }
  addEventListener(type: string, listener: Listener): void {
    const list = this.listeners.get(type) ?? [];
    list.push(listener);
    this.listeners.set(type, list);
  }
  fire(type: string, event: unknown = {}): void {
    for (const listener of this.listeners.get(type) ?? []) listener(event);
  }
  open(): void {
    this.readyState = 1;
    this.fire('open');
  }
  read(frame: unknown): void {
    this.fire('message', { data: JSON.stringify(frame) });
  }
  send(): void {
    if (TestSocket.throwOnSend) {
      TestSocket.throwOnSend = false;
      throw new Error('subscribe send failed');
    }
    this.sentCount += 1;
  }
  close(code = 1000, reason = ''): void {
    this.closeCalls += 1;
    if (TestSocket.asyncClose) {
      this.readyState = 2;
      return;
    }
    if (this.readyState === 3) return;
    this.readyState = 3;
    this.fire('close', { code, reason });
  }
  finishClose(): void {
    this.readyState = 3;
    this.fire('close', { code: 1000, reason: 'client closed' });
  }
}

const startFrame = {
  type: 'session.start',
  payload: { sessionId: 's1', model: 'm', provider: 'p', eventEpoch: 'e1' },
};

describe('WrongStackClient connect cleanup, closing state, and listener snapshot', () => {
  it('closes the socket and prevents background reconnects if initial subscribe() throws (F3098)', async () => {
    TestSocket.all = [];
    TestSocket.throwOnSend = true;
    TestSocket.asyncClose = false;

    const connectPromise = WrongStackClient.connect({
      url: 'ws://127.0.0.1:1',
      WebSocket: TestSocket as never,
      reconnect: { attempts: 3, initialDelayMs: 5, maxDelayMs: 10 },
    });
    const first = TestSocket.all[0]!;
    first.open();
    first.read(startFrame);

    await expect(connectPromise).rejects.toThrow('subscribe send failed');
    expect(first.closeCalls).toBe(1);
    first.fire('close', { code: 1006, reason: 'late drop' });
    await new Promise((r) => setTimeout(r, 30));
    expect(TestSocket.all).toHaveLength(1);
  });

  it('reports code="closed" (not retryable reconnecting) right after close() before async socket close fires (F3099)', async () => {
    TestSocket.all = [];
    TestSocket.throwOnSend = false;
    TestSocket.asyncClose = true;

    const connectPromise = WrongStackClient.connect({
      url: 'ws://127.0.0.1:1',
      WebSocket: TestSocket as never,
    });
    const sock = TestSocket.all[0]!;
    sock.open();
    sock.read(startFrame);
    const client = await connectPromise;
    const sentBefore = sock.sentCount;

    client.close();
    let postError: WrongStackError | undefined;
    try {
      client.post({ type: 'abort', payload: { sessionId: 's1' } });
    } catch (err) {
      postError = err as WrongStackError;
    }
    const run = client.send('hello');
    const sendError = await run.result.then(
      () => undefined,
      (err: WrongStackError) => err,
    );
    sock.finishClose();

    expect(postError).toMatchObject({ kind: 'connection', code: 'closed' });
    expect(Boolean(postError?.retryable)).toBe(false);
    expect(sendError).toMatchObject({ kind: 'connection', code: 'closed' });
    expect(Boolean(sendError?.retryable)).toBe(false);
    expect(sock.sentCount).toBe(sentBefore);
  });

  it('snapshots listeners in dispatch() so re-registering or newly added listeners do not fire on the same frame (F3100)', async () => {
    TestSocket.all = [];
    TestSocket.throwOnSend = false;
    TestSocket.asyncClose = false;

    const connectPromise = WrongStackClient.connect({
      url: 'ws://127.0.0.1:1',
      WebSocket: TestSocket as never,
    });
    const sock = TestSocket.all[0]!;
    sock.open();
    sock.read(startFrame);
    const client = await connectPromise;

    let calls = 0;
    let lateCalls = 0;
    let off: (() => void) | undefined;
    const handler = () => {
      calls += 1;
      if (calls < 3) {
        off?.();
        off = client.on('custom.ev', handler);
      }
      client.on('custom.ev', () => {
        lateCalls += 1;
      });
    };
    off = client.on('custom.ev', handler);
    sock.read({ type: 'custom.ev', payload: {} });
    client.close();

    expect(calls).toBe(1);
    expect(lateCalls).toBe(0);
  });
});
