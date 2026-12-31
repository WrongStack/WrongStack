import type * as net from 'node:net';
import { afterEach, describe, expect, it } from 'vitest';
import {
  getProjectIndexServerConnectionState,
  shutdownProjectIndexServer,
} from '../src/project-server-client.js';
import { connectionStates, publishConnectionState } from '../src/project-server-client-state.js';
import { projectIndexServerEndpoint } from '../src/project-server-endpoint.js';
import { onData, type ProjectServerFramesHost } from '../src/project-server-frames.js';
import { connections, type ProjectServerConnection } from '../src/project-server-frames-support.js';
import { consumeClientChunk } from '../src/project-server-framing.js';
import type { ProjectServerMessage } from '../src/project-server-protocol.js';
import type { ClientState } from '../src/project-server-types.js';

describe('project-server shutdown state and frame dispatch lifecycle', () => {
  const roots = ['/tmp/ws-test-f8-a', '/tmp/ws-test-f8-b'];

  afterEach(() => {
    for (const root of roots) {
      const ep = projectIndexServerEndpoint(root);
      connections.delete(ep);
      connectionStates.delete(ep);
    }
  });

  it('clears latestConnectionState on shutdown and preserves a concurrent replacement connection', async () => {
    const rootA = roots[0]!;
    const epA = projectIndexServerEndpoint(rootA);

    let resolveShutdown!: (val: { stopped: boolean; pid: number }) => void;
    const shutdownPromise = new Promise<{ stopped: boolean; pid: number }>((r) => {
      resolveShutdown = r;
    });

    const oldConn = {
      endpoint: epA,
      isEvictable: () => true,
      close() {},
      shutdownRemote: () => shutdownPromise,
    } as unknown as ProjectServerConnection;

    const newConn = {
      endpoint: epA,
      isEvictable: () => true,
      close() {},
      shutdownRemote: async () => ({ stopped: true, pid: 222 }),
    } as unknown as ProjectServerConnection;

    connections.set(epA, oldConn);
    publishConnectionState(epA, {
      status: 'connected',
      connected: true,
      projectRoot: rootA,
      endpoint: epA,
      pid: 111,
    });

    const shuttingDown = shutdownProjectIndexServer(rootA, undefined, 'test');
    // Replacement connection installed while old shutdown is in flight
    connections.set(epA, newConn);
    publishConnectionState(epA, {
      status: 'connected',
      connected: true,
      projectRoot: rootA,
      endpoint: epA,
      pid: 222,
    });
    resolveShutdown({ stopped: true, pid: 111 });
    await shuttingDown;

    expect(connections.get(epA)).toBe(newConn);
    expect(getProjectIndexServerConnectionState().pid).toBe(222);

    // Shutting down the active replacement clears latestConnectionState
    await shutdownProjectIndexServer(rootA, undefined, 'test');
    const after = getProjectIndexServerConnectionState();
    expect(after.connected).toBe(false);
    expect(after.endpoint).not.toBe(epA);
  });

  it('stops dispatching buffered frames in onData once a frame detaches or destroys the socket', () => {
    const received: ProjectServerMessage[] = [];
    const fakeSocket = {
      destroyed: false,
      destroy() {
        this.destroyed = true;
      },
    } as unknown as net.Socket;

    const host: ProjectServerFramesHost = {
      ensureHeartbeatLoop() {},
      socket: fakeSocket,
      readBuffer: Buffer.alloc(0),
      useBinary: false,
      transition() {},
      onMessage(msg) {
        received.push(msg);
        if (received.length === 1) host.socket = null;
      },
      rejectStaleServer() {},
      info: null,
      markResponsive() {},
      connectResolve: null,
      activity: null,
      pending: new Map(),
      endpoint: 'pipe://test',
      cleanupPending() {},
      authToken: undefined,
    };

    const chunk = Buffer.from(
      `${JSON.stringify({ type: 'hello', protocolVersion: 999 })}\n${JSON.stringify({ type: 'response', id: 1, ok: true, result: 'second' })}\n`,
      'utf8',
    );
    onData.call(host, fakeSocket, chunk);
    expect(received).toHaveLength(1);
    expect(host.readBuffer.length).toBe(0);
  });

  it('stops dispatching buffered client frames in consumeClientChunk after socket is destroyed (F742)', () => {
    const fakeSocket = {
      destroyed: false,
      destroy() {
        this.destroyed = true;
        return this;
      },
    } as unknown as net.Socket;
    const state = {
      socket: fakeSocket,
      buffer: Buffer.alloc(0),
      binary: false,
      lastSeenAt: Date.now(),
      watchExternal: false,
      debounceMs: 400,
      coalesceWindowMs: 50,
    } as ClientState;

    let received = 0;
    const chunk = Buffer.from(
      `${JSON.stringify({ type: 'ping' })}\n${JSON.stringify({ type: 'ping' })}\n{"type":"partial`,
      'utf8',
    );
    consumeClientChunk(state, chunk, (s) => {
      received++;
      s.socket.destroy(new Error('rejected'));
    });

    expect(received).toBe(1);
    expect(state.buffer.length).toBe(0);
  });
});
