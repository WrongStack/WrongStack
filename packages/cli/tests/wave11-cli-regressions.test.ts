import { Readable } from 'node:stream';
import { describe, expect, it } from 'vitest';
import { handleApiPassword } from '../src/hq-server/routes/auth/password-routes.js';
import { isHqVaultSecureChannel } from '../src/hq-server/routes/vault-handlers.js';
import { truncateHqSummary } from '../src/hq-server/utils.js';
import { serveCommand } from '../src/subcommands/handlers/loom-serve.js';

describe('Wave 11 CLI security & validation regressions (F1136, F1137, F1139, F1140)', () => {
  it('F1136: handleApiPassword rejects unauthenticated loopback bootstrap when requireBrowserAuth or requireAuthFloor is true', async () => {
    const runPost = async (requireBrowserAuth: boolean, requireAuthFloor: boolean) => {
      let status = 0;
      const req = Object.assign(
        Readable.from([Buffer.from(JSON.stringify({ newPassword: 'attacker-password-123' }))]),
        {
          method: 'POST',
          url: '/api/auth/password',
          headers: { 'content-type': 'application/json' },
          socket: { remoteAddress: '127.0.0.1' },
        },
      );
      const res = {
        setHeader() {},
        getHeader() {
          return undefined;
        },
        writeHead(s: number) {
          status = s;
        },
        end() {},
      };
      await handleApiPassword(
        req as never,
        res as never,
        {
          cookieSecret: 's'.repeat(32),
          browserTokens: new Set(),
          browserTokenObjs: new Map(),
          passwordHash: undefined,
          requireAuthFloor,
        } as never,
        new Map(),
        '/tmp',
        false,
        requireBrowserAuth,
        async () => {},
        { check: () => ({ allowed: true }), record() {}, clear() {} } as never,
        0,
      );
      return status;
    };
    expect(await runPost(true, false)).toBe(401);
    expect(await runPost(false, true)).toBe(401);
  });

  it('F1137: isHqVaultSecureChannel rejects fractional (0, 1) and Infinity trustedProxyHops', () => {
    const req = {
      socket: { remoteAddress: '203.0.113.5' },
      headers: { 'x-forwarded-proto': 'https' },
    } as never;
    expect(isHqVaultSecureChannel(req, 0.5)).toBe(false);
    expect(isHqVaultSecureChannel(req, Number.POSITIVE_INFINITY)).toBe(false);
  });

  it('F1139: serveCommand rejects bare --port (true) and empty --port=""', async () => {
    await expect(
      serveCommand({ renderer: { write() {} }, flags: { port: true } } as never, {} as never),
    ).rejects.toThrow(/--port is a TCP port/);
    await expect(
      serveCommand({ renderer: { write() {} }, flags: { port: '' } } as never, {} as never),
    ).rejects.toThrow(/--port is a TCP port/);
  });

  it('F1140: truncateHqSummary returns undefined for NaN and <= 0 maxLength', () => {
    expect(truncateHqSummary('hello world', Number.NaN)).toBeUndefined();
    expect(truncateHqSummary('hello', 0)).toBeUndefined();
    expect(truncateHqSummary('hello world', 20)).toBe('hello world');
  });
});
