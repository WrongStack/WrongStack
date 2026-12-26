import { describe, expect, it } from 'vitest';
import { WrongStackClient } from '../src/client.js';

describe('Round 10 client audit regressions (F3518, F3520)', () => {
  it('evicts only oldest answeredConfirms entry instead of clearing all at 1000 (F3518)', async () => {
    class FakeWs {
      static OPEN = 1;
      readyState = 1;
      sent: string[] = [];
      listeners = new Map<string, Set<(e: unknown) => void>>();
      addEventListener(type: string, fn: (e: unknown) => void) {
        let set = this.listeners.get(type);
        if (!set) {
          set = new Set();
          this.listeners.set(type, set);
        }
        set.add(fn);
      }
      removeEventListener(type: string, fn: (e: unknown) => void) {
        this.listeners.get(type)?.delete(fn);
      }
      emit(type: string, event: unknown) {
        for (const fn of this.listeners.get(type) ?? []) fn(event);
      }
      constructor() {
        queueMicrotask(() => {
          this.emit('open', {});
          this.emit('message', {
            data: JSON.stringify({
              type: 'session.start',
              payload: {
                sessionId: 's1',
                eventEpoch: 'e1',
                provider: 'p',
                model: 'm',
                cwd: '/repo',
                mode: 'code',
                tools: [],
                agent: 'default',
                version: '1.0.0',
                permissionMode: 'auto',
                skills: [],
              },
            }),
          });
        });
      }
      send(s: string) {
        this.sent.push(s);
      }
      close() {
        this.readyState = 3;
      }
    }

    const client = await WrongStackClient.connect({
      url: 'ws://127.0.0.1:1',
      WebSocket: FakeWs as unknown as typeof WebSocket,
    });
    for (let i = 0; i <= 1_000; i++) {
      client.confirm(`c${i}`, 'yes', 's1');
    }
    const answered = (client as unknown as { answeredConfirms: Set<string> }).answeredConfirms;
    expect(answered.has('c0')).toBe(false);
    expect(answered.has('c999')).toBe(true);
    expect(answered.has('c1000')).toBe(true);
    expect(answered.size).toBe(1_000);
    client.close();
  });
});
