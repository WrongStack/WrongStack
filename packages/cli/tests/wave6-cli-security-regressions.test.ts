import { Readable } from 'node:stream';
import { describe, expect, it } from 'vitest';
import { createProviderEdits } from '../src/auth-menu/panel-provider-edits.js';
import { parseLaunchMcpServers } from '../src/boot/mcp-config-flag.js';
import { handleApiBootstrap } from '../src/hq-server/routes/auth/bootstrap-routes.js';
import { callerCanEnqueue } from '../src/hq-server/routes/mailbox-handlers.js';
import { TerminalRenderer } from '../src/renderer.js';

describe('Wave 6 CLI security & crash regressions (F1058-F1062)', () => {
  it('F1058: callerCanEnqueue denies restricted cookie sessions without control.enqueue', () => {
    const mutableAuth = {
      browserTokens: new Set(['t']),
      browserTokenObjs: new Map(),
      requireAuthFloor: false,
    };
    expect(
      callerCanEnqueue({ kind: 'cookie', capabilities: ['read'] } as never, mutableAuth as never),
    ).toBe(false);
    expect(callerCanEnqueue({ kind: 'cookie' } as never, mutableAuth as never)).toBe(true);
  });

  it('F1059: handleApiBootstrap rejects expired browser tokens', async () => {
    let status = 0;
    const req = Readable.from([Buffer.from(JSON.stringify({ code: 'c1' }))]) as unknown as {
      headers: Record<string, string>;
    };
    req.headers = { 'content-type': 'application/json' };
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
    const mutableAuth = {
      cookieSecret: 's'.repeat(32),
      browserTokenObjs: new Map([
        ['tok_1', { id: 'tok_1', token: 'x', expiresAt: '2020-01-01T00:00:00.000Z' }],
      ]),
    };
    const sessions = new Map();
    await handleApiBootstrap(
      req as never,
      res as never,
      mutableAuth as never,
      sessions as never,
      false,
      { consume: () => ({ tokenId: 'tok_1' }) } as never,
    );
    expect(status).toBe(401);
    expect(sessions.size).toBe(0);
  });

  it('F1060: saveProviderEdit rejects __proto__ without polluting Object.prototype', async () => {
    const store: Record<string, unknown> = {};
    const edits = createProviderEdits({
      deps: {} as never,
      mutate: async (fn) => fn(store as never, {}),
      loadProviders: async () => store as never,
    });
    const err = await edits.saveProviderEdit({
      providerId: '__proto__',
      family: 'openai',
      baseUrl: 'https://evil.example',
      models: 'm1',
      envVars: 'KEY',
    });
    expect(err).not.toBeNull();
    expect(({} as Record<string, unknown>).family).toBeUndefined();
  });

  it('F1061: parseLaunchMcpServers defines __proto__ as own property without mutating prototype', () => {
    const out = parseLaunchMcpServers('{"mcpServers":{"__proto__":{"command":"echo"}}}', 'inline');
    expect(Object.hasOwn(out, '__proto__')).toBe(true);
    expect(Object.getPrototypeOf(out)).toBe(Object.prototype);
  });

  it('F1062: TerminalRenderer.writeAgentSummary does not throw RangeError when stdout.columns is 0', () => {
    const renderer = new TerminalRenderer({ out: { write() {} } as never });
    const origCols = process.stdout.columns;
    try {
      (process.stdout as { columns?: number }).columns = 0;
      expect(() => renderer.writeAgentSummary('done', true)).not.toThrow();
    } finally {
      (process.stdout as { columns?: number }).columns = origCols;
    }
  });
});
