/**
 * A queued HQ command says how its operator signed in. The host gives a signed-in
 * operator a person's rights, so the value must come from the checked credential
 * and never from the request.
 */
import type * as http from 'node:http';
import { Readable } from 'node:stream';
import { type HqCommandAuditLog, hqTokenVerifier } from '@wrongstack/hq';
import { expect, it, vi } from 'vitest';
import type { WebSocket } from 'ws';
import { serializeHqSessionCookie } from '../src/hq-server/auth.js';
import { handleApiCommand } from '../src/hq-server/routes/command-handlers.js';
import type {
  ConnectedClient,
  HqRouterMutableAuth,
  HqSessionEntry,
} from '../src/hq-server/types.js';

const TOKEN = 'browser-token-value';
const VERIFIER = hqTokenVerifier(TOKEN);
const SECRET = 'cookie-secret';

async function queuedCommand(headers: http.IncomingHttpHeaders, open = false) {
  const auth = {
    browserTokens: new Set(open ? [] : [VERIFIER]),
    clientTokens: new Set(),
    browserTokenObjs: new Map([
      [VERIFIER, { id: 'tok-1', capabilities: ['control.enqueue', 'control.approve'] }],
    ]),
    clientTokenObjs: new Map(),
    cookieSecret: SECRET,
  } as unknown as HqRouterMutableAuth;
  const now = Date.now();
  const sessions = new Map<string, HqSessionEntry>([
    ['s1', { createdAt: now, lastSeenAt: now, kind: 'password' }],
  ]);
  const client = {
    ws: {},
    clientId: 'client-1',
    capabilities: ['control.receive'],
    project: { projectId: 'p', projectName: 'p', machineId: 'm' },
    commandQueue: [],
  } as unknown as ConnectedClient;
  const req = Readable.from([
    Buffer.from(
      JSON.stringify({
        clientId: 'client-1',
        type: 'kanban-assign',
        authMethod: 'session',
        payload: {
          boardId: 'b',
          taskId: 't',
          agentId: 'a',
          assignee: 'A',
          comment: 'Again',
          authMethod: 'session',
        },
      }),
    ),
  ]) as unknown as http.IncomingMessage;
  req.headers = headers;
  const writeHead = vi.fn();
  await handleApiCommand(
    req,
    { writeHead, end: vi.fn() } as unknown as http.ServerResponse,
    new URL('http://hq.local/api/command'),
    auth,
    sessions,
    new Map([[client.ws as WebSocket, client]]),
    new Set<WebSocket>(),
    { record: vi.fn(), update: vi.fn(), get: vi.fn() } as unknown as HqCommandAuditLog,
    { evaluate: vi.fn().mockResolvedValue({ kind: 'allow', reason: 'ok' }) } as never,
  );
  expect(writeHead.mock.calls[0]?.[0]).toBe(202);
  return client.commandQueue[0]!;
}

it('stamps the credential that was checked', async () => {
  expect((await queuedCommand({ authorization: `Bearer ${TOKEN}` })).authMethod).toBe(
    'bearer-token',
  );
  const cookie = `hq.session=${serializeHqSessionCookie('s1', SECRET)}`;
  expect((await queuedCommand({ cookie })).authMethod).toBe('session');
});

it('stamps nothing in open mode, whatever the request says', async () => {
  expect(await queuedCommand({}, true)).not.toHaveProperty('authMethod');
});
