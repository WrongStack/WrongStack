import type { IncomingMessage } from 'node:http';
import type { Duplex } from 'node:stream';
import { type HqToken, hqTokenVerifier } from '@wrongstack/hq';
import { describe, expect, it } from 'vitest';
import type { WebSocketServer } from 'ws';
import { handleHqUpgrade } from '../src/hq-server/upgrade-handler.js';

describe('handleHqUpgrade ?token= expiry enforcement (F3144)', () => {
  const expiredSecret = 'expired-ws-token-secret';
  const expiredVerifier = hqTokenVerifier(expiredSecret);
  const expiredToken: HqToken = {
    id: 'tok-expired',
    label: 'expired',
    token: '',
    verifier: expiredVerifier,
    createdAt: new Date(Date.now() - 120_000).toISOString(),
    expiresAt: new Date(Date.now() - 60_000).toISOString(),
  };

  const validSecret = 'valid-ws-token-secret';
  const validVerifier = hqTokenVerifier(validSecret);
  const validToken: HqToken = {
    id: 'tok-valid',
    label: 'valid',
    token: '',
    verifier: validVerifier,
    createdAt: new Date(Date.now() - 10_000).toISOString(),
    expiresAt: new Date(Date.now() + 60_000).toISOString(),
  };

  const noExpirySecret = 'no-expiry-ws-token-secret';
  const noExpiryVerifier = hqTokenVerifier(noExpirySecret);
  const noExpiryToken: HqToken = {
    id: 'tok-no-expiry',
    label: 'no-expiry',
    token: '',
    verifier: noExpiryVerifier,
    createdAt: new Date(Date.now() - 10_000).toISOString(),
  };

  function runUpgrade(urlPath: string) {
    let upgraded = false;
    let written = '';
    let destroyed = false;
    const socket = {
      write(chunk: string) {
        written += chunk;
        return true;
      },
      destroy() {
        destroyed = true;
      },
    } as unknown as Duplex;

    const req = {
      url: urlPath,
      headers: { host: '127.0.0.1:8787' },
      socket: { remoteAddress: '127.0.0.1' },
    } as unknown as IncomingMessage;

    const wss = {
      handleUpgrade() {
        upgraded = true;
      },
    } as unknown as WebSocketServer;

    handleHqUpgrade(req, socket, Buffer.alloc(0), {
      host: '127.0.0.1',
      port: 8787,
      listeningPort: () => 8787,
      trustedPublicOrigins: new Set(),
      mutableAuth: {
        browserTokens: new Set([expiredVerifier, validVerifier, noExpiryVerifier]),
        clientTokens: new Set([expiredVerifier, validVerifier, noExpiryVerifier]),
        browserTokenObjs: new Map([
          [expiredVerifier, expiredToken],
          [validVerifier, validToken],
          [noExpiryVerifier, noExpiryToken],
        ]),
        clientTokenObjs: new Map([
          [expiredVerifier, expiredToken],
          [validVerifier, validToken],
          [noExpiryVerifier, noExpiryToken],
        ]),
        cookieSecret: undefined,
      } as never,
      sessions: new Map(),
      clients: new Map(),
      clientSocketTokens: new Map(),
      transcripts: new Map(),
      wss,
      ipAllowlist: { allows: () => true } as never,
      snapshotBroadcaster: { broadcast: () => {}, currentSerialized: () => '{}', close: () => {} },
    } as never);

    return { upgraded, status401: written.startsWith('HTTP/1.1 401'), destroyed };
  }

  it('rejects expired client and browser tokens presented via ?token= even if still projected in mutableAuth', () => {
    const expiredClient = runUpgrade(`/ws/client?token=${expiredSecret}`);
    expect(expiredClient.upgraded).toBe(false);
    expect(expiredClient.status401).toBe(true);
    expect(expiredClient.destroyed).toBe(true);

    const expiredBrowser = runUpgrade(`/ws/browser?token=${expiredSecret}`);
    expect(expiredBrowser.upgraded).toBe(false);
    expect(expiredBrowser.status401).toBe(true);
    expect(expiredBrowser.destroyed).toBe(true);
  });

  it('allows valid future-expiry and non-expiring tokens', () => {
    expect(runUpgrade(`/ws/client?token=${validSecret}`).upgraded).toBe(true);
    expect(runUpgrade(`/ws/browser?token=${noExpirySecret}`).upgraded).toBe(true);
  });
});
