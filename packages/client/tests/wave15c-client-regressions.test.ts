import { EventEmitter } from 'node:events';
import { describe, expect, it } from 'vitest';
import { WrongStackClient } from '../src/client.js';
import { WrongStackError } from '../src/errors.js';

describe('Wave 15C client regressions (F1265)', () => {
  it('F1265: rememberConfirm is idempotent at capacity and listSessions rejects null payload with WrongStackError', async () => {
    let ws!: FakeWs;
    class FakeWs extends EventEmitter {
      readyState = 1;
      addEventListener(type: string, fn: (...args: unknown[]) => void) {
        this.on(type, fn);
      }
      removeEventListener(type: string, fn: (...args: unknown[]) => void) {
        this.off(type, fn);
      }
      send() {}
      close() {
        this.readyState = 3;
      }
      constructor() {
        super();
        ws = this;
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
    }

    const client = await WrongStackClient.connect({
      url: 'ws://127.0.0.1:1',
      WebSocket: FakeWs as unknown as typeof WebSocket,
    });
    try {
      for (let i = 0; i < 1_000; i++) client.confirm(`c${i}`, 'yes', 's1');
      ws.emit('message', {
        data: JSON.stringify({
          type: 'tool.confirm_resolved',
          payload: { id: 'c999', decision: 'yes', sessionId: 's1' },
        }),
      });
      const confirms = (client as unknown as { answeredConfirms: Set<string> }).answeredConfirms;
      expect(confirms.size).toBe(1_000);
      expect(confirms.has('c0')).toBe(true);

      const listP = client.listSessions();
      ws.emit('message', { data: JSON.stringify({ type: 'sessions.list', payload: null }) });
      await expect(listP).rejects.toBeInstanceOf(WrongStackError);
    } finally {
      client.close();
    }
  });
});
