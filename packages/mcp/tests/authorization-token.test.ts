import { createHash } from 'node:crypto';
import * as http from 'node:http';
import { describe, expect, it } from 'vitest';
import {
  createMcpAuthorizationRequest,
  exchangeMcpAuthorizationCode,
  parseAuthorizationServerMetadata,
  parseMcpAuthorizationCallback,
  refreshMcpAccessToken,
} from '../src/authorization.js';

describe('MCP authorization primitives', () => {
  it('creates PKCE S256 authorization requests and validates callback state', () => {
    const session = createMcpAuthorizationRequest({
      authorizationServer: {
        issuer: 'https://auth.example.com',
        authorizationEndpoint: 'https://auth.example.com/authorize',
        tokenEndpoint: 'https://auth.example.com/token',
        scopesSupported: ['tools:read'],
      },
      clientId: 'wrongstack-public-client',
      redirectUri: 'http://127.0.0.1:43123/callback',
      resource: 'https://mcp.example.com/team/mcp',
      scopes: ['tools:read', 'tools:read'],
    });
    const authorizationUrl = new URL(session.authorizationUrl);
    const expectedChallenge = createHash('sha256').update(session.codeVerifier).digest('base64url');

    expect(authorizationUrl.searchParams.get('code_challenge')).toBe(expectedChallenge);
    expect(authorizationUrl.searchParams.get('code_challenge_method')).toBe('S256');
    expect(authorizationUrl.searchParams.get('resource')).toBe('https://mcp.example.com/team/mcp');
    expect(authorizationUrl.searchParams.get('scope')).toBe('tools:read');
    expect(
      parseMcpAuthorizationCallback(
        `http://127.0.0.1:43123/callback?code=auth-code&state=${session.state}`,
        session,
      ),
    ).toBe('auth-code');
    expect(() =>
      parseMcpAuthorizationCallback(
        'http://127.0.0.1:43123/callback?code=auth-code&state=wrong',
        session,
      ),
    ).toThrow(/state mismatch/);

    expect(() => parseMcpAuthorizationCallback('not a url', session)).toThrow(/absolute URL/);
    expect(() =>
      parseMcpAuthorizationCallback(
        `http://127.0.0.1:43124/callback?code=auth-code&state=${session.state}`,
        session,
      ),
    ).toThrow(/redirect URI does not match/);
    expect(() =>
      parseMcpAuthorizationCallback(
        `http://127.0.0.1:43123/callback?error=access_denied&state=${session.state}`,
        session,
      ),
    ).toThrow(/access_denied/);
    expect(() =>
      parseMcpAuthorizationCallback(
        `http://127.0.0.1:43123/callback?error=${encodeURIComponent('bad error!')}&state=${session.state}`,
        session,
      ),
    ).toThrow(/invalid_error/);
    expect(() =>
      parseMcpAuthorizationCallback(
        `http://127.0.0.1:43123/callback?state=${session.state}`,
        session,
      ),
    ).toThrow(/exactly one authorization code/);
    expect(() =>
      parseMcpAuthorizationCallback('http://127.0.0.1:43123/callback?code=auth-code', session),
    ).toThrow(/exactly one state/);
    expect(() =>
      parseMcpAuthorizationCallback(
        `http://127.0.0.1:43123/callback?code=one&code=two&state=${session.state}`,
        session,
      ),
    ).toThrow(/ambiguous response/);
    expect(() =>
      parseMcpAuthorizationCallback(
        `http://127.0.0.1:43123/callback?code=auth-code&state=${session.state}&state=${session.state}`,
        session,
      ),
    ).toThrow(/exactly one state/);
    expect(() =>
      parseMcpAuthorizationCallback(
        `http://127.0.0.1:43123/callback?code=auth-code&error=access_denied&state=${session.state}`,
        session,
      ),
    ).toThrow(/ambiguous response/);
  });

  it('validates the authorization-response issuer before exposing the code', () => {
    const session = createMcpAuthorizationRequest({
      authorizationServer: {
        issuer: 'https://issuer.example.com',
        authorizationEndpoint: 'https://login.example.net/authorize',
        tokenEndpoint: 'https://tokens.example.net/token',
        authorizationResponseIssuerParameterSupported: true,
        scopesSupported: [],
      },
      clientId: 'wrongstack-public-client',
      redirectUri: 'http://127.0.0.1:43123/callback',
      resource: 'https://mcp.example.com/mcp',
    });
    const callback = (issuer = '') =>
      `http://127.0.0.1:43123/callback?code=auth-code&state=${session.state}${issuer}`;

    expect(() => parseMcpAuthorizationCallback(callback(), session)).toThrow(/exactly one issuer/);
    expect(() =>
      parseMcpAuthorizationCallback(
        callback(`&iss=${encodeURIComponent('https://attacker.example.com')}`),
        session,
      ),
    ).toThrow(/issuer mismatch/);
    expect(
      parseMcpAuthorizationCallback(
        callback(`&iss=${encodeURIComponent('https://issuer.example.com')}`),
        session,
      ),
    ).toBe('auth-code');
    expect(() =>
      parseMcpAuthorizationCallback(
        callback(
          `&iss=${encodeURIComponent('https://issuer.example.com')}&iss=${encodeURIComponent('https://issuer.example.com')}`,
        ),
        session,
      ),
    ).toThrow(/exactly one issuer/);
  });

  it('accepts the iss an origin-only issuer sends verbatim after discovery normalized it (F1420)', () => {
    // Discovery stores `https://auth.example.com` as `https://auth.example.com/`;
    // the server echoes its metadata value, without the slash (RFC 9207 §2.4).
    const authorizationServer = parseAuthorizationServerMetadata(
      {
        issuer: 'https://auth.example.com',
        authorization_endpoint: 'https://auth.example.com/authorize',
        token_endpoint: 'https://auth.example.com/token',
        code_challenge_methods_supported: ['S256'],
        authorization_response_iss_parameter_supported: true,
      },
      'https://auth.example.com',
    );
    const session = createMcpAuthorizationRequest({
      authorizationServer,
      clientId: 'wrongstack-public-client',
      redirectUri: 'http://127.0.0.1:43123/callback',
      resource: 'https://mcp.example.com/mcp',
    });
    const callback = (iss: string) =>
      `http://127.0.0.1:43123/callback?code=auth-code&state=${session.state}&iss=${encodeURIComponent(iss)}`;

    expect(parseMcpAuthorizationCallback(callback('https://auth.example.com'), session)).toBe(
      'auth-code',
    );
    expect(parseMcpAuthorizationCallback(callback('https://auth.example.com/'), session)).toBe(
      'auth-code',
    );
    for (const foreign of [
      'https://auth.example.com.attacker.example',
      'https://auth.example.com/tenant',
      'https://auth.example.com?x=1',
      'http://auth.example.com',
      'not a url',
    ]) {
      expect(() => parseMcpAuthorizationCallback(callback(foreign), session)).toThrow(
        /issuer mismatch/,
      );
    }
  });

  it('validates redirect URIs, scopes, and PKCE inputs', () => {
    const authorizationServer = {
      issuer: 'https://auth.example.com',
      authorizationEndpoint: 'https://auth.example.com/authorize',
      tokenEndpoint: 'https://auth.example.com/token',
      scopesSupported: ['tools:read'],
    };
    const create = (redirectUri: string, scopes: string[] = []) =>
      createMcpAuthorizationRequest({
        authorizationServer,
        clientId: 'client',
        redirectUri,
        resource: 'https://mcp.example.com/mcp',
        scopes,
      });

    expect(() => create('not a url')).toThrow(/redirect URI must be an absolute/);
    expect(() => create('http://example.com/callback')).toThrow(/must use HTTPS/);
    expect(() => create('https://user@example.com/callback')).toThrow(
      /must not contain credentials/,
    );
    expect(() => create('https://example.com/callback?query=yes')).toThrow(
      /must not contain credentials/,
    );
    expect(() =>
      create(
        'https://example.com/callback',
        Array.from({ length: 129 }, () => 'scope'),
      ),
    ).toThrow(/exceeds 128/);
    expect(() => create('https://example.com/callback', ['bad scope'])).toThrow(
      /bounded non-empty tokens/,
    );
    expect(() =>
      createMcpAuthorizationRequest({
        authorizationServer,
        clientId: 'client',
        redirectUri: 'https://example.com/callback',
        resource: 'https://mcp.example.com/mcp',
      }),
    ).not.toThrow();
  });

  it('exchanges and rotates tokens with mandatory resource indicators', async () => {
    const requests: URLSearchParams[] = [];
    let origin = '';
    const server = http.createServer((request, response) => {
      let body = '';
      request.setEncoding('utf8');
      request.on('data', (chunk) => {
        body += chunk;
      });
      request.on('end', () => {
        const form = new URLSearchParams(body);
        requests.push(form);
        response.setHeader('content-type', 'application/json');
        if (form.get('grant_type') === 'authorization_code') {
          response.end(
            JSON.stringify({
              access_token: 'access-one',
              refresh_token: 'refresh-one',
              token_type: 'Bearer',
              expires_in: 3600,
              scope: 'tools:read',
            }),
          );
          return;
        }
        response.end(
          JSON.stringify({
            access_token: 'access-two',
            refresh_token: 'refresh-two',
            token_type: 'bearer',
            expires_in: 1800,
            scope: 'tools:read',
          }),
        );
      });
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const address = server.address();
    if (!address || typeof address === 'string') throw new Error('fixture did not bind');
    origin = `http://127.0.0.1:${address.port}`;
    const authorizationServer = {
      issuer: `${origin}/auth`,
      authorizationEndpoint: `${origin}/authorize`,
      tokenEndpoint: `${origin}/token`,
      scopesSupported: ['tools:read'],
    };
    const session = createMcpAuthorizationRequest({
      authorizationServer,
      clientId: 'wrongstack-client',
      redirectUri: `${origin}/callback`,
      resource: `${origin}/mcp`,
      scopes: ['tools:read'],
    });
    try {
      const first = await exchangeMcpAuthorizationCode({
        authorizationServer,
        clientId: session.clientId,
        redirectUri: session.redirectUri,
        resource: session.resource,
        code: 'authorization-code',
        codeVerifier: session.codeVerifier,
      });
      const refreshed = await refreshMcpAccessToken({
        authorizationServer,
        clientId: session.clientId,
        resource: session.resource,
        refreshToken: first.refreshToken!,
      });

      expect(first).toMatchObject({
        accessToken: 'access-one',
        refreshToken: 'refresh-one',
        resource: `${origin}/mcp`,
        scopes: ['tools:read'],
      });
      expect(refreshed).toMatchObject({
        accessToken: 'access-two',
        refreshToken: 'refresh-two',
        resource: `${origin}/mcp`,
      });
      expect(requests).toHaveLength(2);
      expect(requests[0]?.get('resource')).toBe(`${origin}/mcp`);
      expect(requests[0]?.get('code_verifier')).toBe(session.codeVerifier);
      expect(requests[1]?.get('resource')).toBe(`${origin}/mcp`);
      expect(requests[1]?.get('refresh_token')).toBe('refresh-one');
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });

  it('reads empty or null optional token response fields as absent', async () => {
    let origin = '';
    const server = http.createServer((request, response) => {
      request.resume();
      request.on('end', () => {
        response.setHeader('content-type', 'application/json');
        response.end(
          JSON.stringify({
            access_token: 'access-one',
            token_type: null,
            expires_in: null,
            refresh_token: null,
            scope: '',
          }),
        );
      });
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const address = server.address();
    if (!address || typeof address === 'string') throw new Error('fixture did not bind');
    origin = `http://127.0.0.1:${address.port}`;
    const authorizationServer = {
      issuer: `${origin}/auth`,
      authorizationEndpoint: `${origin}/authorize`,
      tokenEndpoint: `${origin}/token`,
      scopesSupported: [],
    };
    const session = createMcpAuthorizationRequest({
      authorizationServer,
      clientId: 'wrongstack-client',
      redirectUri: `${origin}/callback`,
      resource: `${origin}/mcp`,
    });
    try {
      const token = await exchangeMcpAuthorizationCode({
        authorizationServer,
        clientId: session.clientId,
        redirectUri: session.redirectUri,
        resource: session.resource,
        code: 'authorization-code',
        codeVerifier: session.codeVerifier,
      });
      expect(token.accessToken).toBe('access-one');
      expect(token.scopes).toEqual([]);
      expect(token.refreshToken).toBeUndefined();
      expect(token.expiresAt).toBeUndefined();
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });

  it('validates token endpoint responses and missing discovery responses', async () => {
    let origin = '';
    const server = http.createServer((request, response) => {
      response.setHeader('content-type', 'application/json');
      if (request.url === '/missing') {
        response.statusCode = 404;
        response.end('{}');
        return;
      }
      if (request.url === '/gone') {
        response.statusCode = 410;
        response.end('{}');
        return;
      }
      if (request.url === '/bad-type') {
        response.end(JSON.stringify({ access_token: 'token', token_type: 'MAC' }));
        return;
      }
      if (request.url === '/minimal') {
        response.end(JSON.stringify({ access_token: 'token' }));
        return;
      }
      response.end(
        JSON.stringify({
          access_token: 'token',
          token_type: 'Bearer',
          expires_in: 0,
        }),
      );
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const address = server.address();
    if (!address || typeof address === 'string') throw new Error('fixture did not bind');
    origin = `http://127.0.0.1:${address.port}`;
    const metadata = (path: string) => ({
      issuer: `${origin}/auth`,
      authorizationEndpoint: `${origin}/authorize`,
      tokenEndpoint: `${origin}${path}`,
      scopesSupported: [],
    });
    const exchange = (path: string) =>
      exchangeMcpAuthorizationCode({
        authorizationServer: metadata(path),
        clientId: 'client',
        redirectUri: `${origin}/callback`,
        resource: `${origin}/mcp`,
        code: 'code',
        codeVerifier: 'a'.repeat(43),
      });

    try {
      await expect(exchange('/missing')).rejects.toThrow(/returned no response/);
      await expect(
        refreshMcpAccessToken({
          authorizationServer: metadata('/gone'),
          clientId: 'client',
          resource: `${origin}/mcp`,
          refreshToken: 'refresh',
        }),
      ).rejects.toThrow(/returned no response/);
      await expect(exchange('/bad-type')).rejects.toThrow(/token type/);
      await expect(exchange('/bad-expiry')).rejects.toThrow(/expires_in/);
      await expect(exchange('/minimal')).resolves.toMatchObject({
        tokenType: 'Bearer',
        scopes: [],
      });
      await expect(
        refreshMcpAccessToken({
          authorizationServer: metadata('/minimal'),
          clientId: 'client',
          resource: `${origin}/mcp`,
          refreshToken: 'previous-refresh',
        }),
      ).resolves.toMatchObject({ refreshToken: 'previous-refresh' });
      await expect(
        exchangeMcpAuthorizationCode({
          authorizationServer: metadata('/missing'),
          clientId: 'client',
          redirectUri: `${origin}/callback`,
          resource: `${origin}/mcp`,
          code: 'code',
          codeVerifier: 'short',
        }),
      ).rejects.toThrow(/code verifier/);
      await expect(
        refreshMcpAccessToken({
          authorizationServer: metadata('/missing'),
          clientId: 'client',
          resource: `${origin}/mcp`,
          refreshToken: 'bad\nrefresh',
        }),
      ).rejects.toThrow(/refresh token/);
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });
});
