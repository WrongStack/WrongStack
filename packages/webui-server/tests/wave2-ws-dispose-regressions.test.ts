import { EventEmitter } from 'node:events';
import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { describe, expect, it } from 'vitest';
import { CollaborationWebSocketHandler } from '../src/server/collaboration-ws-handler.js';
import { SddBoardWebSocketHandler } from '../src/server/sdd-board-ws-handler.js';

function makeFakeWs() {
  const ee = new EventEmitter();
  const sent: unknown[] = [];
  return Object.assign(ee, {
    readyState: 1,
    send: (data: string) => sent.push(JSON.parse(data)),
    sent,
  });
}

describe('webui-server Wave 2 disposal regressions (F930, F931)', () => {
  it('refuses post-dispose join/addClient in CollaborationWebSocketHandler', () => {
    const events = { on: () => () => {}, emit: () => {} };
    const logger = { info: () => {}, warn: () => {}, error: () => {}, debug: () => {} };
    const h = new CollaborationWebSocketHandler(events as never, logger as never);
    h.dispose();
    const ws = makeFakeWs();
    expect(
      h.handleMessage(ws as never, { type: 'collab.join', payload: { sessionId: 's1' } } as never),
    ).toBe(false);
    expect(h.hasParticipants('s1')).toBe(false);
    expect(ws.listenerCount('close')).toBe(0);
  });

  it('detaches socket listeners on dispose and ignores post-dispose messages in SddBoardWebSocketHandler', async () => {
    const base = await fs.mkdtemp(path.join(os.tmpdir(), 'sdd-ws-f931-'));
    const events = { on: () => () => {}, emit: () => {} };
    try {
      const h = new SddBoardWebSocketHandler(base, events as never);
      const ws = makeFakeWs();
      h.addClient(ws as never);
      h.dispose();
      expect(ws.listenerCount('close')).toBe(0);
      expect(ws.listenerCount('error')).toBe(0);
      const before = ws.sent.length;
      await h.handleMessage(
        { type: 'sdd.board.get', payload: { runId: 'missing' } } as never,
        ws as never,
      );
      expect(ws.sent.length).toBe(before);
    } finally {
      await fs.rm(base, { recursive: true, force: true }).catch(() => {});
    }
  });
});
