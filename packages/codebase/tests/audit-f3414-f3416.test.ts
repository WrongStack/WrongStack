import { randomUUID } from 'node:crypto';
import * as net from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { connectionStates } from '../src/project-server-client-state.js';
import { PROJECT_INDEX_SERVER_PROTOCOL_VERSION } from '../src/project-server-endpoint.js';
import { ProjectServerConnection } from '../src/project-server-frames-support.js';

function pipeEndpoint(tag: string): string {
  return process.platform === 'win32'
    ? `\\\\.\\pipe\\wrongstack-${tag}-${randomUUID()}`
    : join(tmpdir(), `wrongstack-${tag}-${randomUUID()}.sock`);
}

function startFakeServer(endpoint: string, receivedTypes?: string[]): Promise<net.Server> {
  const health = {
    status: 'ok',
    pid: 424242,
    uptimeMs: 100,
    activeRequests: 0,
    activeWrites: 0,
    queuedWrites: 0,
    maxQueuedWrites: 0,
    writeQueueWaitMs: 0,
    pendingExternalFiles: 0,
    watchingExternal: false,
    watchingClients: 1,
    clientLeaseTimeoutMs: 60000,
    oldestClientIdleMs: 0,
    activity: {
      indexing: false,
      currentFile: 0,
      totalFiles: 0,
      generation: 1,
      updatedAt: 0,
      lastError: null,
    },
  };
  const server = net.createServer((socket) => {
    socket.write(
      `${JSON.stringify({
        type: 'hello',
        protocolVersion: PROJECT_INDEX_SERVER_PROTOCOL_VERSION,
        pid: 424242,
        projectRoot: '/tmp/proj-audit',
        endpoint,
        startedAt: Date.now(),
        builtAt: 0,
        capabilities: { binaryFrames: false },
      })}\n`,
    );
    let buf = '';
    socket.on('data', (chunk) => {
      buf += chunk.toString('utf8');
      for (let idx = buf.indexOf('\n'); idx >= 0; idx = buf.indexOf('\n')) {
        const line = buf.slice(0, idx);
        buf = buf.slice(idx + 1);
        if (!line) continue;
        const msg = JSON.parse(line) as { type: string; id?: number };
        receivedTypes?.push(msg.type);
        if (msg.type === 'ping' && msg.id !== undefined) {
          socket.write(
            `${JSON.stringify({ type: 'response', id: msg.id, ok: true, result: health })}\n`,
          );
        } else if (msg.type === 'request' && msg.id !== undefined) {
          socket.write(
            `${JSON.stringify({ type: 'response', id: msg.id, ok: true, result: { fileCount: 0 } })}\n`,
          );
        }
      }
    });
  });
  return new Promise<net.Server>((resolve) => server.listen(endpoint, () => resolve(server)));
}

describe('Codebase project-server client audit regressions (F3414, F3415, F3416)', () => {
  it('does not resurrect connected state when close() runs before checkHealth continuation (F3414)', async () => {
    const endpoint = pipeEndpoint('test-f3414');
    const server = await startFakeServer(endpoint);
    try {
      const conn = new ProjectServerConnection('/tmp/proj-audit', undefined, endpoint);
      await conn.checkHealth(false, 2000);
      const sock = (conn as unknown as { socket: net.Socket }).socket;
      sock.once('data', () => conn.close());

      await expect(conn.checkHealth(false, 2000)).rejects.toThrow();
      expect(conn.isConnected()).toBe(false);
      expect(connectionStates.get(endpoint)?.status).toBe('offline');
      expect(connectionStates.get(endpoint)?.connected).toBe(false);
    } finally {
      await new Promise<void>((r) => server.close(() => r()));
    }
  });

  it('spawns daemon when call() overlaps a failing non-spawning checkHealth(false) probe (F3415)', async () => {
    const conn = new ProjectServerConnection('/tmp/proj-audit-f3415', undefined, 'fake-f3415');
    let entered!: () => void;
    const enteredP = new Promise<void>((r) => {
      entered = r;
    });
    let rejectProbe!: (err: Error) => void;
    let connectCalls = 0;
    let spawnCalls = 0;

    (conn as unknown as { connectOnce: () => Promise<void> }).connectOnce = () => {
      connectCalls++;
      if (connectCalls === 1) {
        entered();
        return new Promise<void>((_res, rej) => {
          rejectProbe = rej;
        });
      }
      return Promise.reject(new Error('ENOENT'));
    };
    (conn as unknown as { spawnDetachedServer: () => void }).spawnDetachedServer = () => {
      spawnCalls++;
      conn.close();
    };

    const probeP = conn.checkHealth(false, 500).catch(() => undefined);
    await enteredP;
    const callP = conn
      .call('stats', { projectRoot: '/tmp/proj-audit-f3415' }, { timeoutMs: 500 })
      .catch(() => undefined);
    rejectProbe(new Error('ENOENT'));
    await Promise.all([probeP, callP]);

    expect(spawnCalls).toBe(1);
  });

  it('cleans up pending entry, timer, and abort listener when write() throws synchronously (F3416)', async () => {
    const endpoint = pipeEndpoint('test-f3416');
    const receivedTypes: string[] = [];
    const server = await startFakeServer(endpoint, receivedTypes);
    const conn = new ProjectServerConnection('/tmp/proj-audit', undefined, endpoint);
    try {
      await conn.checkHealth(false, 2000);
      const ac = new AbortController();
      await expect(
        conn.call(
          'stats',
          {
            projectRoot: '/tmp/proj-audit',
            toJSON() {
              throw new Error('non-serializable');
            },
          } as never,
          { timeoutMs: 60_000, signal: ac.signal },
        ),
      ).rejects.toThrow('non-serializable');

      expect(conn.isEvictable()).toBe(true);
      ac.abort(new Error('late'));
      await conn.call('stats', { projectRoot: '/tmp/proj-audit' }, { timeoutMs: 2000 });
      expect(receivedTypes).not.toContain('cancel');
    } finally {
      conn.close();
      await new Promise<void>((r) => server.close(() => r()));
    }
  });
});
