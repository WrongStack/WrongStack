import * as fs from 'node:fs/promises';
import * as net from 'node:net';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { closeKanbanServerConnections, getKanbanServerConnection } from '../src/server/client.js';
import { kanbanProjectServerEndpoint } from '../src/server/endpoint.js';
import { ServerKanbanStore } from '../src/server/kanban-store.js';
import {
  encodeKanbanDomainValue,
  KANBAN_PROJECT_SERVER_PROTOCOL_VERSION,
} from '../src/server/protocol.js';
import { readKanbanWorkflowState, writeKanbanWorkflowState } from '../src/workflow-state.js';

let root: string;
let server: net.Server;
let connections = 0;
let received: string[] = [];
/** Requests the daemon takes and then dies on, before it starts answering. */
let diesOn = 0;
/** Later connections dropped before the greeting, as a dying endpoint does. */
let dropsGreeting = 0;
const sockets = new Set<net.Socket>();

beforeEach(async () => {
  root = await fs.mkdtemp(path.join(os.tmpdir(), 'kanban-retry-'));
  connections = 0;
  received = [];
  diesOn = 0;
  dropsGreeting = 0;
  const endpoint = kanbanProjectServerEndpoint(root);
  if (process.platform !== 'win32') await fs.mkdir(path.dirname(endpoint), { recursive: true });
  server = net.createServer((socket) => {
    connections += 1;
    sockets.add(socket);
    socket.on('error', () => undefined);
    if (connections > 1 && dropsGreeting-- > 0) {
      socket.destroy();
      return;
    }
    socket.on('data', (chunk) => {
      const request = JSON.parse(String(chunk)) as {
        id: number;
        method: string;
        params: { operation?: string };
      };
      received.push(request.params.operation ?? request.method);
      if (diesOn-- > 0) {
        socket.destroy();
        return;
      }
      const result = encodeKanbanDomainValue([]);
      socket.write(`${JSON.stringify({ id: request.id, ok: true, result })}\n`);
    });
    const hello = { type: 'hello', protocolVersion: KANBAN_PROJECT_SERVER_PROTOCOL_VERSION };
    socket.write(`${JSON.stringify(hello)}\n`);
  });
  await new Promise<void>((resolve) => server.listen(endpoint, resolve));
});

afterEach(async () => {
  closeKanbanServerConnections();
  for (const socket of sockets) socket.destroy();
  sockets.clear();
  await new Promise<void>((resolve) => server.close(() => resolve()));
  await fs.rm(root, { recursive: true, force: true });
});

it('asks again on a new connection when the daemon dies during a read', async () => {
  diesOn = 1;
  await expect(new ServerKanbanStore(root).listBoards()).resolves.toEqual([]);
  expect(received).toEqual(['listBoards', 'listBoards']);
  expect(connections).toBe(2);
});

it('waits out the endpoint of the daemon that just died', async () => {
  diesOn = 1;
  dropsGreeting = 2;
  await expect(new ServerKanbanStore(root).listBoards()).resolves.toEqual([]);
  expect(received).toEqual(['listBoards', 'listBoards']);
  expect(connections).toBe(4);
});

it('gives up after the second loss', async () => {
  diesOn = 2;
  await expect(new ServerKanbanStore(root).listBoards()).rejects.toThrow('Kanban server');
  expect(received).toHaveLength(2);
});

it('never repeats a change that may have reached the daemon', async () => {
  diesOn = 1;
  await expect(new ServerKanbanStore(root).createBoard({ title: 'Once' })).rejects.toThrow(
    'Kanban server',
  );
  expect(received).toEqual(['createBoard']);
});

it('repeats a workflow read, but not a workflow write', async () => {
  diesOn = 1;
  await readKanbanWorkflowState(root, 'flow');
  expect(received).toEqual(['workflowReadState', 'workflowReadState']);

  received = [];
  diesOn = 1;
  await expect(writeKanbanWorkflowState(root, 'flow', {})).rejects.toThrow('Kanban server');
  expect(received).toEqual(['workflowWriteState']);
});

it('sends a change again when the connection was gone before it was sent', async () => {
  const connection = await getKanbanServerConnection(root);
  const state = connection as unknown as { socket: net.Socket };
  state.socket.destroy();
  await new ServerKanbanStore(root).createBoard({ title: 'Once' });
  expect(received).toEqual(['createBoard']);
  expect(connections).toBe(2);
});

it('does not reconnect after this process closed the connection', async () => {
  const pending = new ServerKanbanStore(root).listBoards();
  void pending.catch(() => undefined);
  await getKanbanServerConnection(root);
  closeKanbanServerConnections();
  await expect(pending).rejects.toThrow();
  expect(connections).toBe(1);
});
