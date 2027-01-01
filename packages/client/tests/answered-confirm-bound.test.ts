import { expect, it } from 'vitest';
import { WrongStackClient } from '../src/client.js';
import type { WebSocketConstructor } from '../src/connection.js';

type Handler = (event: { data: string }) => void;

/** Announces a session as soon as it is opened; `emit` delivers a server frame. */
class FakeSocket {
  static last: FakeSocket;
  readonly readyState = 1;
  private readonly handlers: Handler[] = [];
  constructor() {
    FakeSocket.last = this;
    queueMicrotask(() => this.emit('session.start', { sessionId: 's', model: 'm', provider: 'p' }));
  }
  addEventListener(type: string, handler: Handler): void {
    if (type === 'message') this.handlers.push(handler);
  }
  emit(type: string, payload: unknown): void {
    for (const handler of this.handlers) handler({ data: JSON.stringify({ type, payload }) });
  }
  send(): void {}
  close(): void {}
}

it.each([0, 998, 1_000, 2_500])(
  'does not ask again for a request answered just before (%i others resolved)',
  async (resolved) => {
    const asked: string[] = [];
    await WrongStackClient.connect({
      url: 'http://127.0.0.1:1',
      WebSocket: FakeSocket as unknown as WebSocketConstructor,
      onConfirm: (request) => {
        asked.push(request.id);
        return 'yes';
      },
    });
    const socket = FakeSocket.last;
    const settle = () => new Promise((resolve) => setImmediate(resolve));
    const resolve = (id: string) => socket.emit('tool.confirm_resolved', { id, sessionId: 's' });
    for (let i = 0; i < resolved; i++) resolve(`r${i}`);
    socket.emit('tool.confirm_needed', { id: 'recent', sessionId: 's', toolName: 'bash' });
    await settle();
    resolve('other-1');
    resolve('other-2');
    socket.emit('tool.confirm_needed', { id: 'recent', sessionId: 's', toolName: 'bash' });
    await settle();
    expect(asked).toEqual(['recent']);
  },
);
