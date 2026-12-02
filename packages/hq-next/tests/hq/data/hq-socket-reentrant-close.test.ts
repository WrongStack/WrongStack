import { afterEach, describe, expect, it, vi } from 'vitest';
import { HqSocket } from '../../../src/hq/data/transport/hq-socket.js';

class FakeWebSocket {
  static OPEN = 1;
  static CLOSED = 3;
  static instances: FakeWebSocket[] = [];
  readyState = 0;
  onopen: (() => void) | null = null;
  onmessage: ((e: { data: string }) => void) | null = null;
  onclose: (() => void) | null = null;
  onerror: (() => void) | null = null;
  closed = false;

  constructor(public url: string) {
    FakeWebSocket.instances.push(this);
  }

  send(_data: string): void {}

  close(): void {
    this.closed = true;
    this.readyState = FakeWebSocket.CLOSED;
  }
}

describe('HqSocket re-entrant close() during state callbacks', () => {
  const origWebSocket = globalThis.WebSocket;

  afterEach(() => {
    vi.useRealTimers();
    (globalThis as unknown as { WebSocket: typeof WebSocket }).WebSocket = origWebSocket;
    FakeWebSocket.instances = [];
  });

  it('does not leak a WebSocket, heartbeat interval, or reconnect timer when closed inside onStateChange', () => {
    vi.useFakeTimers();
    (globalThis as unknown as { WebSocket: typeof FakeWebSocket }).WebSocket = FakeWebSocket;

    // 1. close() during 'connecting' must not construct a WebSocket
    const s1 = new HqSocket({ url: 'ws://127.0.0.1:3499/ws/browser', heartbeatIntervalMs: 1000 });
    s1.onStateChange((state) => {
      if (state === 'connecting') s1.close();
    });
    s1.connect();
    expect(FakeWebSocket.instances).toHaveLength(0);
    expect(s1.state).toBe('disconnected');

    // 2. close() during 'connected' must not start a heartbeat interval
    const s2 = new HqSocket({ url: 'ws://127.0.0.1:3499/ws/browser', heartbeatIntervalMs: 1000 });
    s2.connect();
    s2.onStateChange((state) => {
      if (state === 'connected') s2.close();
    });
    const ws2 = FakeWebSocket.instances[0];
    expect(ws2).toBeDefined();
    ws2!.readyState = FakeWebSocket.OPEN;
    ws2!.onopen?.();
    expect(vi.getTimerCount()).toBe(0);
    expect(s2.state).toBe('disconnected');

    // 3. close() during 'reconnecting' must not schedule a reconnect timeout
    FakeWebSocket.instances = [];
    const s3 = new HqSocket({ url: 'ws://127.0.0.1:3499/ws/browser', heartbeatIntervalMs: 1000 });
    s3.connect();
    s3.onStateChange((state) => {
      if (state === 'reconnecting') s3.close();
    });
    FakeWebSocket.instances[0]!.onclose?.();
    expect(vi.getTimerCount()).toBe(0);
    expect(s3.state).toBe('disconnected');
  });
});
