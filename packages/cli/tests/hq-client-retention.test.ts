/** How long HQ keeps a connected client, its sessions and its credentials. */
import {
  DEFAULT_HQ_REDACTION_POLICY,
  HQ_PROTOCOL_VERSION,
  HqCommandAuditLog,
  type HqEventEnvelope,
  type HqPersistence,
} from '@wrongstack/hq';
import { describe, expect, it, vi } from 'vitest';
import type { WebSocket } from 'ws';
import { hasTrustedBrowserOrigin } from '../src/hq-server/auth.js';
import { seedHqServerFromDisk } from '../src/hq-server/boot-seed.js';
import { HQ_STALE_SNAPSHOT_MS } from '../src/hq-server/snapshot.js';
import { createHqSocketCredentialEnforcer } from '../src/hq-server/socket-credentials.js';
import { sweepStaleHqClients } from '../src/hq-server/sweeps.js';
import type { ConnectedClient, HqRouterMutableAuth } from '../src/hq-server/types.js';
import { handleIncomingClientEvent } from '../src/hq-server/ws-client-events.js';

/** `KEEPALIVE_REPUBLISH_MS` in hq/session-bridge: an idle terminal's only sign of life. */
const KEEPALIVE_MS = 4 * 60_000;
const HOUR = 60 * 60_000;

function setup() {
  const socket = { readyState: 1, terminate: vi.fn(), close: vi.fn(), send: vi.fn() };
  const ws = socket as unknown as WebSocket;
  const client = {
    ws,
    clientId: 'c1',
    projectId: 'p',
    project: {
      projectId: 'p',
      projectName: 'p',
      projectRoot: '/p',
      machineId: 'm',
      workspaceKind: 'git',
    },
    kind: 'tui',
    connectedAt: new Date(Date.now() - HOUR).toISOString(),
    lastSeenAt: new Date().toISOString(),
    capabilities: ['session.summary'],
    declaredRedactionPolicy: DEFAULT_HQ_REDACTION_POLICY,
    lastEventSeq: 0,
    mailboxes: new Map(),
    sessions: new Map(),
    fleets: new Map(),
    mcpSnapshots: new Map(),
    commandQueue: [],
    isLeader: false,
  } as unknown as ConnectedClient;
  const clients = new Map([[ws, client]]);
  const browsers = new Set<WebSocket>();
  let seq = 0;
  const send = (type: string, payload: object): void => {
    seq += 1;
    handleIncomingClientEvent(
      ws,
      {
        id: `e${seq}`,
        type,
        schemaVersion: HQ_PROTOCOL_VERSION,
        timestamp: new Date().toISOString(),
        clientId: 'c1',
        projectId: 'p',
        seq,
        payload,
      } as unknown as HqEventEnvelope,
      clients,
      browsers,
      { getOperatorPolicy: () => undefined },
      { broadcast: () => undefined } as never,
      new Map(),
      new Map(),
      undefined,
      () => undefined,
    );
  };
  const at = new Date().toISOString();
  send('session.snapshot', {
    sessionId: 's1',
    clientKind: 'tui',
    machineId: 'm',
    projectId: 'p',
    projectName: 'p',
    projectRoot: '/p',
    status: 'idle',
    startedAt: at,
    lastActivityAt: at,
    agentCount: 0,
    agents: [],
  });
  expect(client.sessions.size).toBe(1);
  const sweep = () =>
    sweepStaleHqClients({
      clients,
      browsers,
      auditLog: new HqCommandAuditLog(10),
      eventLog: [],
      persistence: undefined as never,
      clientTtlMs: 60_000,
    });
  return { client, socket, send, sweep };
}

describe('HQ client sweep', () => {
  it('keeps an idle terminal between two keep-alives', () => {
    const { client, socket, sweep } = setup();
    client.sessions.get('s1')!.receivedAt = Date.now() - KEEPALIVE_MS;
    expect(sweep()).toBe(false);
    expect(client.sessions.size).toBe(1);
    expect(socket.terminate).not.toHaveBeenCalled();
  });

  it('drops a session that missed its keep-alive, and its sessionless client', () => {
    const { client, socket, sweep } = setup();
    client.sessions.get('s1')!.receivedAt = Date.now() - HQ_STALE_SNAPSHOT_MS - 1_000;
    expect(sweep()).toBe(true);
    expect(socket.terminate).toHaveBeenCalledOnce();
  });

  it('gives a client whose session just ended the full window to open another', () => {
    const { client, socket, send, sweep } = setup();
    send('session.ended', { sessionId: 's1', endedAt: new Date().toISOString() });
    expect(client.sessions.size).toBe(0);
    sweep();
    expect(socket.terminate).not.toHaveBeenCalled();
    vi.useFakeTimers({ now: Date.now() + HQ_STALE_SNAPSHOT_MS + 1_000, toFake: ['Date'] });
    try {
      client.lastSeenAt = new Date().toISOString();
      sweep();
      expect(socket.terminate).toHaveBeenCalledOnce();
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('HQ request authority on a default port', () => {
  const trusted = (
    host: string,
    encrypted: boolean,
    port: number,
    originScheme = encrypted ? 'https' : 'http',
  ) =>
    hasTrustedBrowserOrigin(
      {
        headers: { host, origin: `${originScheme}://${host}` },
        socket: { encrypted },
      } as never,
      '0.0.0.0',
      port,
    );

  it('accepts a Host without a port on the scheme default only', () => {
    expect(trusted('192.168.1.5', true, 443)).toBe(true);
    expect(trusted('192.168.1.5', false, 80)).toBe(true);
    expect(trusted('192.168.1.5', false, 443)).toBe(false);
    expect(trusted('192.168.1.5', true, 80)).toBe(false);
    expect(trusted('192.168.1.5', true, 8443)).toBe(false);
    expect(trusted('192.168.1.5:8443', true, 8443)).toBe(true);
    expect(trusted('192.168.1.5:80', true, 80)).toBe(true);
    expect(trusted('192.168.1.5:443', true, 443)).toBe(true);
    expect(trusted('attacker.example', true, 443)).toBe(false);
  });

  it('refuses a plain http page on an encrypted socket', () => {
    expect(trusted('192.168.1.5', true, 443, 'http')).toBe(false);
    expect(trusted('192.168.1.5:8443', true, 8443, 'http')).toBe(false);
    expect(trusted('localhost', true, 443, 'http')).toBe(false);
  });
});

describe('HQ event ring at start', () => {
  async function seed(live: string[], prior: string[], maxEventLog: number): Promise<string[]> {
    let open!: (events: unknown[]) => void;
    const gate = new Promise<unknown[]>((resolve) => {
      open = resolve;
    });
    const load = async () => undefined;
    const eventLog: HqEventEnvelope[] = [];
    seedHqServerFromDisk({
      persistence: {
        eventLog: { hydrate: load, recent: () => gate },
        timeseries: { load },
        alertLog: { readAll: async () => [] },
        commandLog: { readAll: async () => [] },
        machines: { load },
        sessionHistory: { load },
        healthHistory: { load },
      } as unknown as HqPersistence,
      eventLog,
      maxEventLog,
      alertEngine: { seed: () => undefined } as never,
      auditLog: { seed: () => undefined } as never,
    });
    for (const id of live) eventLog.push({ id } as HqEventEnvelope);
    open(prior.map((id) => ({ id })));
    await gate;
    await Promise.resolve();
    return eventLog.map((event) => event.id);
  }

  it('puts stored events before the ones that arrived during the read', async () => {
    // `recent()` answers newest first.
    expect(await seed([], ['b', 'a'], 10)).toEqual(['a', 'b']);
    expect(await seed(['live'], ['b', 'a'], 10)).toEqual(['a', 'b', 'live']);
    expect(await seed(['live'], ['c', 'b', 'a'], 3)).toEqual(['b', 'c', 'live']);
  });

  it('does not repeat a live event the store already returned', async () => {
    expect(await seed(['live'], ['live', 'a'], 10)).toEqual(['a', 'live']);
  });
});

describe('HQ credential sweep', () => {
  it('closes a session whose token is no longer live, and no other', () => {
    const now = Date.now();
    const sockets = new Map(
      ['gone', 'expired', 'live', 'password'].map((id) => [id, { readyState: 1, close: vi.fn() }]),
    );
    const token = (id: string, expiresAt?: number) =>
      [id, { id, ...(expiresAt ? { expiresAt: new Date(expiresAt).toISOString() } : {}) }] as const;
    const sessions = new Map(
      [...sockets.keys()].map((id) => [
        id,
        id === 'password'
          ? { createdAt: now, lastSeenAt: now, kind: 'password' as const }
          : { createdAt: now, lastSeenAt: now, kind: 'token' as const, tokenId: id },
      ]),
    );
    createHqSocketCredentialEnforcer({
      mutableAuth: {
        browserTokens: new Set(['live', 'expired']),
        clientTokens: new Set(),
        browserTokenObjs: new Map([token('live', now + HOUR), token('expired', now - 1)]),
        clientTokenObjs: new Map(),
      } as unknown as HqRouterMutableAuth,
      sessions,
      browsers: new Set(),
      browserSocketSessions: new Map(
        [...sockets].map(([id, socket]) => [socket as unknown as WebSocket, id]),
      ),
      clientSocketTokens: new Map(),
    }).sweepExpiredSocketCredentials(now);
    expect([...sessions.keys()]).toEqual(['live', 'password']);
    expect([...sockets].filter(([, s]) => s.close.mock.calls.length > 0).map(([id]) => id)).toEqual(
      ['gone', 'expired'],
    );
  });
});
