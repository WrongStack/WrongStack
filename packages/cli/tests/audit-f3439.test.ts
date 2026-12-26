import { createHmac } from 'node:crypto';
import type { IncomingMessage } from 'node:http';
import type { Duplex } from 'node:stream';
import { describe, expect, it } from 'vitest';
import { handleHqUpgrade } from '../src/hq-server/upgrade-handler.js';

const cookieSecret = 'test-cookie-secret-f3439';

function runUpgrade(sessionId: string, session: Record<string, unknown>) {
  const sig = createHmac('sha256', cookieSecret).update(sessionId).digest('hex');
  const cookieValue = `hq.session=${sessionId}.${sig}`;
  const writes: string[] = [];
  let upgraded = false;
  const socket = {
    write: (chunk: string) => {
      writes.push(chunk);
    },
    destroy: () => {},
  } as unknown as Duplex;
  const req = {
    url: '/ws/browser',
    headers: {
      host: '127.0.0.1:4040',
      origin: 'http://127.0.0.1:4040',
      cookie: cookieValue,
    },
    socket: { remoteAddress: '127.0.0.1' },
  } as unknown as IncomingMessage;

  handleHqUpgrade(req, socket, Buffer.alloc(0), {
    host: '127.0.0.1',
    port: 4040,
    listeningPort: () => 4040,
    trustedPublicOrigins: new Set(),
    requireBrowserAuth: true,
    mutableAuth: {
      cookieSecret,
      browserTokenObjs: new Map(),
      operatorTokenObjs: new Map(),
      publisherTokenObjs: new Map(),
      browserTokens: new Set(),
      operatorTokens: new Set(),
      publisherTokens: new Set(),
      getOperatorPolicy: () => undefined,
    } as never,
    sessions: new Map([[sessionId, session]]) as never,
    clients: new Map(),
    clientSocketTokens: new Map(),
    browserSocketSessions: new Map(),
    browsers: new Set(),
    eventLog: [],
    transcripts: new Map(),
    agentMessages: new Map(),
    persistence: {} as never,
    auditLog: {} as never,
    snapshotBroadcaster: { broadcast: () => {}, schedule: () => {} } as never,
    wss: {
      handleUpgrade: () => {
        upgraded = true;
      },
    } as never,
  });

  return {
    rejected401: writes.some((w) => w.includes('401 Unauthorized')),
    upgraded,
  };
}

describe('Round 5 HQ server audit regression (F3439)', () => {
  it('does not refresh session.lastSeenAt on rejected pending2fa or revoked-token upgrades', () => {
    const origPending = Date.now() - 60_000;
    const pendingSession = {
      createdAt: Date.now() - 120_000,
      lastSeenAt: origPending,
      pending2fa: true,
      kind: 'password',
    };
    const r1 = runUpgrade('s-pending', pendingSession);
    expect(r1.rejected401).toBe(true);
    expect(r1.upgraded).toBe(false);
    expect(pendingSession.lastSeenAt).toBe(origPending);

    const origRevoked = Date.now() - 60_000;
    const revokedSession = {
      createdAt: Date.now() - 120_000,
      lastSeenAt: origRevoked,
      pending2fa: false,
      kind: 'token',
      tokenId: 'revoked-tok',
    };
    const r2 = runUpgrade('s-revoked', revokedSession);
    expect(r2.rejected401).toBe(true);
    expect(r2.upgraded).toBe(false);
    expect(revokedSession.lastSeenAt).toBe(origRevoked);

    const origValid = Date.now() - 60_000;
    const validSession = {
      createdAt: Date.now() - 120_000,
      lastSeenAt: origValid,
      pending2fa: false,
      kind: 'password',
    };
    const r3 = runUpgrade('s-valid', validSession);
    expect(r3.rejected401).toBe(false);
    expect(r3.upgraded).toBe(true);
    expect(validSession.lastSeenAt).toBeGreaterThan(origValid);
  });
});
