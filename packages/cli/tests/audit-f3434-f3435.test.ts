import { EventEmitter } from 'node:events';
import type * as http from 'node:http';
import { describe, expect, it } from 'vitest';
import { isHqVaultSecureChannel } from '../src/hq-server/routes/vault-handlers.js';
import { handleClient } from '../src/hq-server/ws.js';

describe('HQ server Round 4 audit regressions (F3434, F3435)', () => {
  it('checks only the rightmost trustedProxyHops entries of X-Forwarded-Proto (F3434)', () => {
    const req = (headers: http.IncomingHttpHeaders): http.IncomingMessage =>
      ({
        socket: { remoteAddress: '192.168.1.20', encrypted: false },
        headers,
      }) as unknown as http.IncomingMessage;

    expect(isHqVaultSecureChannel(req({ 'x-forwarded-proto': 'https, http' }), 1)).toBe(false);
    expect(isHqVaultSecureChannel(req({ 'x-forwarded-proto': ['https', 'http'] }), 1)).toBe(false);
    // Two proxies that replace the header, as nginx does, leave one entry.
    expect(isHqVaultSecureChannel(req({ 'x-forwarded-proto': 'https' }), 2)).toBe(true);
    expect(isHqVaultSecureChannel(req({ 'x-forwarded-proto': 'https, http, https' }), 2)).toBe(
      false,
    );
    expect(isHqVaultSecureChannel(req({}), 1)).toBe(false);
    expect(isHqVaultSecureChannel(req({ 'x-forwarded-proto': 'http, https' }), 1)).toBe(true);
    expect(isHqVaultSecureChannel(req({ 'x-forwarded-proto': 'https, https' }), 2)).toBe(true);
    expect(isHqVaultSecureChannel(req({ 'x-forwarded-proto': 'https' }), 0)).toBe(false);
  });

  it('handles fragmented Buffer[] frames in handleClient without throwing (F3435)', () => {
    const ws = new EventEmitter() as EventEmitter & {
      closed: Array<{ code?: number | undefined; reason?: string | undefined }>;
      close: (code?: number, reason?: string) => void;
      send: () => void;
      readyState: number;
    };
    ws.closed = [];
    ws.readyState = 1;
    ws.close = (code, reason) => ws.closed.push({ code, reason });
    ws.send = () => {};

    handleClient(
      ws as never,
      new Map(),
      new Set(),
      [],
      { getOperatorPolicy: () => undefined },
      { broadcast: () => {}, schedule: () => {} } as never,
      new Map(),
      new Map(),
    );

    expect(() =>
      ws.emit('message', [Buffer.from('{"type":'), Buffer.from('"unknown"}')]),
    ).not.toThrow();
    expect(ws.closed[0]?.code).toBe(1008);
  });
});
