import * as fs from 'node:fs/promises';
import * as net from 'node:net';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, expect, it, vi } from 'vitest';
import {
  closeKanbanServerConnections,
  getKanbanServerConnection,
  kanbanDaemonMemoryStats,
} from '../src/server/client.js';
import { kanbanProjectServerEndpoint } from '../src/server/endpoint.js';
import { KANBAN_PROJECT_SERVER_PROTOCOL_VERSION } from '../src/server/protocol.js';

const cleanups: Array<() => Promise<void>> = [];

afterEach(async () => {
  vi.useRealTimers();
  closeKanbanServerConnections();
  for (const cleanup of cleanups.splice(0)) await cleanup();
});

/** A daemon that answers one heartbeat with `status`; resolves once it was read. */
async function heartbeatFrom(status: Record<string, number>): Promise<void> {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'kanban-memory-'));
  const endpoint = kanbanProjectServerEndpoint(root);
  if (process.platform !== 'win32') await fs.mkdir(path.dirname(endpoint), { recursive: true });
  const server = net.createServer((socket) => {
    socket.on('error', () => undefined);
    socket.on('data', (chunk) => {
      const { id } = JSON.parse(String(chunk)) as { id: number };
      socket.write(`${JSON.stringify({ id, ok: true, result: status })}\n`);
    });
    const hello = { type: 'hello', protocolVersion: KANBAN_PROJECT_SERVER_PROTOCOL_VERSION };
    socket.write(`${JSON.stringify(hello)}\n`);
  });
  await new Promise<void>((resolve) => server.listen(endpoint, resolve));
  cleanups.push(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await fs.rm(root, { recursive: true, force: true });
  });
  vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
  const connection = await getKanbanServerConnection(root);
  vi.advanceTimersByTime(10_000);
  await vi.waitFor(() => expect(connection?.daemonStatus).toEqual(status));
}

it('reports the memory of the largest connected daemon until it disconnects', async () => {
  expect(kanbanDaemonMemoryStats()).toEqual({});
  await heartbeatFrom({ pid: 1, rss: 500, heapUsed: 50 });
  await heartbeatFrom({ pid: 2, rss: 900, heapUsed: 90 });
  await heartbeatFrom({ pid: 3, rss: 100, heapUsed: 10 });
  expect(kanbanDaemonMemoryStats()).toEqual({
    kanbanDaemonPid: 2,
    kanbanDaemonRss: 900,
    kanbanDaemonHeapUsed: 90,
  });
  closeKanbanServerConnections();
  expect(kanbanDaemonMemoryStats()).toEqual({});
});

it('reports nothing for an older daemon that does not send its memory', async () => {
  await heartbeatFrom({ pid: 1, clients: 1 });
  expect(kanbanDaemonMemoryStats()).toEqual({});
});
