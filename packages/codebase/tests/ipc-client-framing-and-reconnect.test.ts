import { Duplex } from 'node:stream';
import { describe, expect, it } from 'vitest';
import { PROJECT_INDEX_SERVER_PROTOCOL_VERSION } from '../src/project-server-endpoint.js';
import { onData, onMessage, type ProjectServerFramesHost } from '../src/project-server-frames.js';
import { encodeFrame, WrongIndexClient } from '../src/wrongindex/client.js';

describe('codebase IPC framing & waiter alignment regressions', () => {
  it('F27: encodeFrame failure does not orphan a FIFO waiter on WrongIndexClient', async () => {
    const socket = new Duplex({
      read() {},
      write(_chunk, _enc, cb) {
        cb();
      },
    });
    const client = Reflect.construct(WrongIndexClient, [socket, () => {}, 250]) as WrongIndexClient;
    try {
      await expect(client.call('index.query', null, { bad: 1n } as never)).rejects.toThrow();

      const p2 = client.call<{ ok: boolean }>('daemon.health', null, {});
      for (let i = 0; i < 5; i++) await Promise.resolve();
      socket.push(encodeFrame({ requestId: 'r2', result: { ok: true } }));

      await expect(p2).resolves.toEqual({ ok: true });
    } finally {
      client.close();
    }
  });

  it('F28: ignores index-state frames before hello is accepted or after stale-server rejection', () => {
    const transitions: string[] = [];
    let rejected = false;
    let responsive = 0;
    const fakeSocket = {
      destroyed: false,
      destroy() {
        this.destroyed = true;
      },
    } as never;

    const host: ProjectServerFramesHost = {
      endpoint: 'fake-endpoint',
      socket: fakeSocket,
      info: null,
      activity: null,
      useBinary: false,
      readBuffer: Buffer.alloc(0),
      pending: new Map(),
      connectResolve: null,
      connectReject: null,
      authToken: undefined,
      onMessage(msg) {
        onMessage.call(host, msg);
      },
      rejectStaleServer() {
        rejected = true;
      },
      markResponsive() {
        responsive++;
      },
      transition(status) {
        transitions.push(status);
      },
      ensureHeartbeatLoop() {},
      cleanupPending() {},
    };

    const indexState = JSON.stringify({
      type: 'index-state',
      state: {
        indexing: false,
        currentFile: 0,
        totalFiles: 0,
        generation: 1,
        updatedAt: 1,
        lastError: null,
      },
    });
    const badHello = JSON.stringify({
      type: 'hello',
      protocolVersion: 0,
      pid: 1234,
      projectRoot: '/tmp/p',
      indexDir: '/tmp/i',
      endpoint: 'fake-endpoint',
      startedAt: '2026-01-01T00:00:00Z',
    });

    onData.call(host, fakeSocket, Buffer.from(`${badHello}\n${indexState}\n`));
    expect(rejected).toBe(true);
    expect(host.info).toBeNull();
    expect(host.activity).toBeNull();
    expect(transitions).toEqual([]);
    expect(responsive).toBe(0);

    // Control: valid hello followed by index-state connects normally
    const goodHello = JSON.stringify({
      type: 'hello',
      protocolVersion: PROJECT_INDEX_SERVER_PROTOCOL_VERSION,
      pid: 4321,
      projectRoot: '/tmp/p',
      indexDir: '/tmp/i',
      endpoint: 'fake-endpoint',
      startedAt: '2026-01-01T00:00:00Z',
    });
    onData.call(host, fakeSocket, Buffer.from(`${goodHello}\n${indexState}\n`));
    expect(host.info?.pid).toBe(4321);
    expect(host.activity).not.toBeNull();
    expect(transitions).toContain('connected');
  });
});
