import { describe, expect, it } from 'vitest';
import { MCPBackgroundCallRegistry } from '../src/background-calls.js';
import { toolHeaderBindings } from '../src/modern-http-headers.js';
import { parseTask } from '../src/task-protocol.js';
import { MCPRefreshingAuthorizationProvider } from '../src/token-store.js';
import { wrapMCPTool } from '../src/wrap-tool.js';

describe('Wave 12 MCP regressions (F1153, F1157-F1159)', () => {
  it('F1153: MCPRefreshingAuthorizationProvider falls back to default skew on NaN refreshSkewMs', async () => {
    const resource = 'https://mcp.example.test/api';
    const events: string[] = [];
    const saved = {
      serverName: 'srv',
      resource,
      grantId: 'g1',
      clientId: 'cid',
      authorizationServer: {
        issuer: 'https://auth.example.test',
        tokenEndpoint: 'https://auth.example.test/token',
      },
      updatedAt: new Date().toISOString(),
      tokenSet: {
        accessToken: 'expiring-soon',
        tokenType: 'Bearer' as const,
        resource,
        expiresAt: Date.now() + 10_000,
        scopes: ['read'],
      },
    };
    const store = {
      load: async () => saved,
      save: async () => {},
      delete: async () => {},
    };
    const provider = new MCPRefreshingAuthorizationProvider({
      serverName: 'srv',
      resource,
      store: store as never,
      refreshSkewMs: Number.NaN,
      onStateChange: (ev) => events.push(ev.state),
    });
    const token = await provider.getAccessToken({
      serverName: 'srv',
      resource,
      signal: new AbortController().signal,
    });
    expect(token).toBeUndefined();
    expect(events).toContain('reauth_required');
  });

  it('F1157: parseTask rejects non-string status values like arrays', () => {
    const base = {
      taskId: 'task-1',
      status: ['working'],
      createdAt: '2026-01-01T00:00:00.000Z',
      lastUpdatedAt: '2026-01-01T00:00:00.000Z',
      ttlMs: 60_000,
    };
    expect(() => parseTask(base)).toThrow();
  });

  it('F1158: toolHeaderBindings rejects non-string type values like arrays', () => {
    expect(() =>
      toolHeaderBindings({
        type: 'object',
        properties: { tenant: { type: ['string'], 'x-mcp-header': 'X-Tenant' } },
      }),
    ).toThrow();
  });

  it('F1159: wrapMCPTool clamps autoBackgroundMs above 32-bit timer max', async () => {
    const fakeClient = {
      callTool: async () => {
        await new Promise((r) => setTimeout(r, 30));
        return { content: [{ type: 'text', text: 'done-ok' }] };
      },
    };
    const tool = wrapMCPTool(
      'srv',
      {
        name: 'ping',
        description: 'ping',
        inputSchema: { type: 'object', properties: {} },
      } as never,
      fakeClient as never,
      'auto',
      false,
      undefined,
      undefined,
      { autoBackgroundMs: 3_000_000_000, registry: new MCPBackgroundCallRegistry() },
    );
    const signal = new AbortController().signal;
    const out = await tool.execute({}, { signal } as never, { signal });
    expect(out).toBe('done-ok');
  });
});
