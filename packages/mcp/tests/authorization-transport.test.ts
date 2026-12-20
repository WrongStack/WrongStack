import { describe, expect, it, vi } from 'vitest';
import { type MCPAuthorizationProvider, parseMcpBearerChallenge } from '../src/authorization.js';
import { StreamableHTTPTransport } from '../src/transport.js';

// A revision this client implements, so the authorization tests below exercise
// authorization and not version negotiation. The mismatch path has its own
// test at the end of this describe block.
const INIT_RESULT = {
  protocolVersion: '2024-11-05',
  capabilities: { tools: {} },
  serverInfo: { name: 'auth-fixture', version: '1.0.0' },
};

describe('HTTP transport authorization provider', () => {
  it('refreshes after one 401 challenge and retries with the replacement token', async () => {
    const originalFetch = globalThis.fetch;
    const seenAuthorization: string[] = [];
    const seenProtocolVersion: Array<string | null> = [];
    let token = 'old-token';
    const handleUnauthorized = vi.fn<NonNullable<MCPAuthorizationProvider['handleUnauthorized']>>(
      async (challenge) => {
        expect(challenge).toMatchObject({
          resourceMetadataUrl: 'https://m.test/.well-known/oauth-protected-resource',
          scopes: ['tools:read'],
        });
        token = 'new-token';
        return true;
      },
    );
    const provider: MCPAuthorizationProvider = {
      getAccessToken: async ({ resource }) => ({ accessToken: token, resource }),
      handleUnauthorized,
    };
    let initializeCalls = 0;
    globalThis.fetch = vi.fn(async (_input, init) => {
      const headers = new Headers(init?.headers);
      seenAuthorization.push(headers.get('authorization') ?? '');
      seenProtocolVersion.push(headers.get('mcp-protocol-version'));
      const body = JSON.parse(String(init?.body ?? '{}'));
      if (body.method === 'initialize') {
        initializeCalls += 1;
        if (initializeCalls === 1) {
          return new Response('unauthorized', {
            status: 401,
            headers: {
              'www-authenticate':
                'Bearer resource_metadata="https://m.test/.well-known/oauth-protected-resource", scope="tools:read"',
            },
          });
        }
        return Response.json({ jsonrpc: '2.0', id: body.id, result: INIT_RESULT });
      }
      if (body.method === 'notifications/initialized') return new Response('', { status: 202 });
      return Response.json({ jsonrpc: '2.0', id: body.id, result: { tools: [] } });
    }) as typeof fetch;

    try {
      const transport = new StreamableHTTPTransport({
        protocolMode: 'legacy',
        name: 'auth-server',
        url: 'https://m.test/mcp',
        authorizationProvider: provider,
      });
      await transport.connect();

      expect(handleUnauthorized).toHaveBeenCalledOnce();
      expect(initializeCalls).toBe(2);
      expect(seenAuthorization.slice(0, 2)).toEqual(['Bearer old-token', 'Bearer new-token']);
      expect(seenProtocolVersion.slice(0, 2)).toEqual([null, null]);
      // The negotiated revision — not the server's self-description — is what
      // goes on the wire. See the mismatch test below for the refused case.
      expect(seenProtocolVersion.slice(2)).toEqual(['2024-11-05', '2024-11-05']);
      await transport.close();
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  it('disconnects instead of speaking a revision the server picked for it', async () => {
    const originalFetch = globalThis.fetch;
    const seenMethods: string[] = [];
    const warnLogs: string[] = [];
    const originalWarn = console.warn;
    console.warn = (...args: unknown[]) => {
      warnLogs.push(args.map(String).join(' '));
    };
    globalThis.fetch = vi.fn(async (_input, init) => {
      const body = JSON.parse(String(init?.body ?? '{}')) as { method?: string; id?: number };
      seenMethods.push(body.method ?? '');
      return Response.json({
        jsonrpc: '2.0',
        id: body.id ?? 0,
        // A revision this client does not implement: answering with its own
        // latest is the server saying it will not speak our supported versions.
        result: { ...INIT_RESULT, protocolVersion: '2099-01-01' },
      });
    }) as typeof fetch;

    try {
      const transport = new StreamableHTTPTransport({
        protocolMode: 'legacy',
        name: 'future-server',
        url: 'https://m.test/mcp',
      });
      await expect(transport.connect()).rejects.toThrow(/2099-01-01/);

      // The disconnect is the whole point: nothing after `initialize` is sent,
      // so we never issue requests under a revision we cannot honour.
      expect(seenMethods).toEqual(['initialize']);
      expect(transport.getState()).not.toBe('connected');
      const mismatch = warnLogs
        .filter((line) => line.includes('mcp.protocol_version_mismatch'))
        .map((line) => JSON.parse(line) as Record<string, unknown>);
      expect(mismatch).toHaveLength(1);
      expect(mismatch[0]).toMatchObject({
        level: 'warn',
        event: 'mcp.protocol_version_mismatch',
        server: 'future-server',
        reported: '2099-01-01',
        supported: ['2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05'],
      });
      await transport.close();
    } finally {
      globalThis.fetch = originalFetch;
      console.warn = originalWarn;
    }
  });

  it('never retries a second 401 response', async () => {
    const originalFetch = globalThis.fetch;
    const handleUnauthorized = vi.fn(async () => true);
    const provider: MCPAuthorizationProvider = {
      getAccessToken: async ({ resource }) => ({ accessToken: 'token', resource }),
      handleUnauthorized,
    };
    const fetchMock = vi.fn(async () => new Response('unauthorized', { status: 401 }));
    globalThis.fetch = fetchMock as typeof fetch;

    try {
      const transport = new StreamableHTTPTransport({
        protocolMode: 'legacy',
        name: 'auth-server',
        url: 'https://m.test/mcp',
        authorizationProvider: provider,
      });
      await expect(transport.connect()).rejects.toThrow(/initialize HTTP 401/);
      expect(fetchMock).toHaveBeenCalledTimes(2);
      expect(handleUnauthorized).toHaveBeenCalledOnce();
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  it('parses Bearer challenge parameters accurately across quoted commas and multi-scheme headers', () => {
    const resource = 'https://mcp.example.com/v1';
    const quotedComma = parseMcpBearerChallenge(
      'Bearer realm="Acme, scope=admin", scope="mcp:tools"',
      resource,
    );
    expect(quotedComma.scopes).toEqual(['mcp:tools']);

    const multiChallenge = parseMcpBearerChallenge(
      'Bearer realm="mcp", Basic realm="fallback", scope="basic:leak"',
      resource,
    );
    expect(multiChallenge.scopes).toEqual([]);

    const precededByQuotedBearer = parseMcpBearerChallenge(
      'Basic realm="first, Bearer scope=fake", Bearer realm="Acme \\"MCP, scope=fake\\"", resource_metadata="https://mcp.example.com/.well-known/oauth-protected-resource", scope="mcp:read mcp:write"',
      resource,
    );
    expect(precededByQuotedBearer.resourceMetadataUrl).toBe(
      'https://mcp.example.com/.well-known/oauth-protected-resource',
    );
    expect(precededByQuotedBearer.scopes).toEqual(['mcp:read', 'mcp:write']);
  });
});
