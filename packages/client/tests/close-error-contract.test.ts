import { describe, expect, it } from 'vitest';
import { WrongStackClient } from '../src/client.js';

function makeFakeSocketFactory() {
  let latest: {
    listeners: Map<string, Set<(...args: unknown[]) => void>>;
    readyState: number;
    addEventListener(ev: string, fn: (...args: unknown[]) => void): void;
    removeEventListener(ev: string, fn: (...args: unknown[]) => void): void;
    send(): void;
    close(): void;
    emit(ev: string, payload?: unknown): void;
  };
  const factory = function FakeWS() {
    const listeners = new Map<string, Set<(...args: unknown[]) => void>>();
    latest = {
      listeners,
      readyState: 1,
      addEventListener(ev, fn) {
        let s = listeners.get(ev);
        if (!s) {
          s = new Set();
          listeners.set(ev, s);
        }
        s.add(fn);
      },
      removeEventListener(ev, fn) {
        listeners.get(ev)?.delete(fn);
      },
      send() {},
      close() {
        latest.readyState = 3;
      },
      emit(ev, payload) {
        for (const fn of [...(listeners.get(ev) ?? [])]) fn(payload);
      },
    };
    queueMicrotask(() => {
      latest.emit('open');
      latest.emit('message', {
        data: JSON.stringify({
          type: 'session.start',
          payload: { sessionId: 's1', model: 'm', provider: 'p' },
        }),
      });
    });
    return latest;
  };
  return { factory, getSocket: () => latest };
}

describe('WrongStackClient close error contract (F846)', () => {
  it('passes undefined to onClose when socket drops with 1006 after explicit close()', async () => {
    const { factory, getSocket } = makeFakeSocketFactory();
    const client = await WrongStackClient.connect({
      url: 'ws://127.0.0.1:1',
      WebSocket: factory as never,
      reconnect: false,
    });
    let closedErr: unknown = 'UNSET';
    client.onClose((err) => {
      closedErr = err;
    });
    client.close();
    getSocket().emit('close', { code: 1006, reason: 'abnormal' });
    expect(closedErr).toBeUndefined();
  });
});
