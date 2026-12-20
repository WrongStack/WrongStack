import * as http from 'node:http';
import { describe, expect, it } from 'vitest';
import { discoverMcpAuthorization, exchangeMcpAuthorizationCode } from '../src/authorization.js';

describe('MCP authorization primitives', () => {
  it('rejects bounded discovery HTTP failure modes', async () => {
    let mode:
      | 'status'
      | 'content-type'
      | 'missing-content-type'
      | 'declared-large'
      | 'chunk-large'
      | 'invalid'
      | 'response-error'
      | 'timeout' = 'status';
    const server = http.createServer((_request, response) => {
      if (mode === 'status') {
        response.statusCode = 500;
        response.end('{}');
        return;
      }
      if (mode === 'content-type') {
        response.setHeader('content-type', 'text/plain');
        response.end('{}');
        return;
      }
      if (mode === 'missing-content-type') {
        response.end('{}');
        return;
      }
      if (mode === 'declared-large') {
        response.setHeader('content-type', 'application/json');
        response.setHeader('content-length', '100');
        response.end('x'.repeat(100));
        return;
      }
      if (mode === 'chunk-large') {
        response.setHeader('content-type', 'application/json');
        response.write('x'.repeat(40));
        response.end('x'.repeat(40));
        return;
      }
      if (mode === 'invalid') {
        response.setHeader('content-type', 'application/json');
        response.end('{invalid');
        return;
      }
      if (mode === 'response-error') {
        response.writeHead(200, {
          'content-type': 'application/json',
          'content-length': '10',
        });
        response.flushHeaders();
        response.write('{}');
        setImmediate(() => response.destroy(new Error('response failed')));
        return;
      }
      // Leave the request pending so the client timeout path owns teardown.
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const address = server.address();
    if (!address || typeof address === 'string') throw new Error('fixture did not bind');
    const resource = `http://127.0.0.1:${address.port}/mcp`;
    const discover = () =>
      discoverMcpAuthorization(resource, {
        timeoutMs: 25,
        maxResponseBytes: 32,
      });

    try {
      await expect(discover()).rejects.toThrow(/HTTP 500/);
      mode = 'content-type';
      await expect(discover()).rejects.toThrow(/must be JSON/);
      mode = 'missing-content-type';
      await expect(discover()).rejects.toThrow(/must be JSON/);
      mode = 'declared-large';
      await expect(discover()).rejects.toThrow(/exceeds 32 bytes/);
      mode = 'chunk-large';
      await expect(discover()).rejects.toThrow(/exceeds 32 bytes/);
      mode = 'invalid';
      await expect(discover()).rejects.toThrow(/not valid JSON/);
      mode = 'response-error';
      await expect(discover()).rejects.toThrow();
      mode = 'timeout';
      await expect(discover()).rejects.toThrow(/timed out/);
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });

  it('handles discovery cancellation and connection errors', async () => {
    const server = http.createServer(() => {
      // Keep the request open until the caller aborts.
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const address = server.address();
    if (!address || typeof address === 'string') throw new Error('fixture did not bind');
    const port = address.port;
    const controller = new AbortController();
    const pending = discoverMcpAuthorization(`http://127.0.0.1:${port}/mcp`, {
      signal: controller.signal,
      timeoutMs: 1_000,
    });
    setTimeout(() => controller.abort('cancelled'), 0);
    await expect(pending).rejects.toThrow();

    const errorController = new AbortController();
    const secondPending = discoverMcpAuthorization(`http://127.0.0.1:${port}/mcp`, {
      signal: errorController.signal,
      timeoutMs: 1_000,
    });
    setTimeout(() => errorController.abort(new Error('cancelled with error')), 0);
    await expect(secondPending).rejects.toThrow(/cancelled with error/);
    await new Promise<void>((resolve) => server.close(() => resolve()));

    await expect(
      discoverMcpAuthorization(`http://127.0.0.1:${port}/mcp`, { timeoutMs: 50 }),
    ).rejects.toThrow(/discovery failed/);
  });

  it('validates DNS discovery results and selects an allowed loopback address', async () => {
    await expect(
      discoverMcpAuthorization('https://mcp.example.com/mcp', {
        lookup: async () => [],
      }),
    ).rejects.toThrow(/DNS returned no addresses/);
    await expect(
      discoverMcpAuthorization('https://mcp.example.com/mcp', {
        lookup: async () => [{ address: 'example', family: 0 }],
      }),
    ).rejects.toThrow(/unsupported address family/);
    await expect(
      discoverMcpAuthorization('https://mcp.example.com/mcp', {
        lookup: async () => [
          { address: '8.8.8.8', family: 4 },
          { address: '127.0.0.1', family: 4 },
        ],
      }),
    ).rejects.toThrow(/blocked private address/);

    let origin = '';
    const server = http.createServer((request, response) => {
      response.setHeader('content-type', 'application/json');
      if (request.url === '/.well-known/oauth-protected-resource/mcp') {
        response.end(
          JSON.stringify({
            resource: `${origin}/mcp`,
            authorization_servers: [`${origin}/auth`],
          }),
        );
        return;
      }
      response.end(
        JSON.stringify({
          issuer: `${origin}/auth`,
          authorization_endpoint: `${origin}/authorize`,
          token_endpoint: `${origin}/token`,
          code_challenge_methods_supported: ['S256'],
        }),
      );
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const address = server.address();
    if (!address || typeof address === 'string') throw new Error('fixture did not bind');
    origin = `http://localhost:${address.port}`;
    try {
      await expect(
        discoverMcpAuthorization(`${origin}/mcp`, {
          lookup: async () => [{ address: '127.0.0.1', family: 4 }],
        }),
      ).resolves.toMatchObject({
        protectedResource: { resource: `${origin}/mcp` },
      });
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });

  it('uses the default DNS lookup for localhost discovery', async () => {
    let origin = '';
    const server = http.createServer((request, response) => {
      response.setHeader('content-type', 'application/json');
      if (request.url === '/.well-known/oauth-protected-resource/mcp') {
        response.end(
          JSON.stringify({
            resource: `${origin}/mcp`,
            authorization_servers: [`${origin}/auth`],
          }),
        );
        return;
      }
      response.end(
        JSON.stringify({
          issuer: `${origin}/auth`,
          authorization_endpoint: `${origin}/authorize`,
          token_endpoint: `${origin}/token`,
          code_challenge_methods_supported: ['S256'],
        }),
      );
    });
    await new Promise<void>((resolve) => server.listen(0, 'localhost', resolve));
    const address = server.address();
    if (!address || typeof address === 'string') throw new Error('fixture did not bind');
    origin = `http://localhost:${address.port}`;
    try {
      await expect(discoverMcpAuthorization(`${origin}/mcp`)).resolves.toMatchObject({
        protectedResource: { resource: `${origin}/mcp` },
      });
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });

  it('normalizes bracketed IPv6 discovery hosts', async () => {
    await expect(discoverMcpAuthorization('http://[::1]:1/mcp', { timeoutMs: 25 })).rejects.toThrow(
      /discovery failed/,
    );
    await expect(
      discoverMcpAuthorization('http://127.0.0.1/mcp', { timeoutMs: 25 }),
    ).rejects.toThrow(/discovery failed/);
  });

  it('builds HTTPS pinned requests for IP and named token endpoints', async () => {
    const exchange = (tokenEndpoint: string) =>
      exchangeMcpAuthorizationCode({
        authorizationServer: {
          issuer: 'https://auth.example.com',
          authorizationEndpoint: 'https://auth.example.com/authorize',
          tokenEndpoint,
          scopesSupported: [],
        },
        clientId: 'client',
        redirectUri: 'https://client.example.com/callback',
        resource: 'https://mcp.example.com/mcp',
        code: 'code',
        codeVerifier: 'a'.repeat(43),
        timeoutMs: 1,
        lookup: async () => [{ address: '8.8.8.8', family: 4 }],
      });

    await expect(exchange('https://8.8.8.8')).rejects.toThrow();
    await expect(exchange('https://token.example.com')).rejects.toThrow();
  });
});
