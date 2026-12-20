import * as http from 'node:http';
import { describe, expect, it } from 'vitest';
import {
  authorizationHeaderForToken,
  authorizationServerMetadataUrls,
  canonicalMcpResource,
  discoverMcpAuthorization,
  parseAuthorizationServerMetadata,
  parseMcpBearerChallenge,
  parseProtectedResourceMetadata,
  protectedResourceMetadataUrls,
  validateMcpAuthorizationServerMetadata,
} from '../src/authorization.js';

describe('MCP authorization primitives', () => {
  it('rejects invalid authorization resource URLs', () => {
    expect(() => canonicalMcpResource('not a url')).toThrow(/absolute URL/);
    expect(() => canonicalMcpResource('http://example.com/mcp')).toThrow(/must use HTTPS/);
    expect(() => canonicalMcpResource('https://user@example.com/mcp')).toThrow(
      /must not contain credentials/,
    );
    expect(() => canonicalMcpResource('https://example.com/mcp#fragment')).toThrow(
      /must not contain credentials/,
    );
  });

  it('builds a canonical resource and enforces token audience binding', () => {
    expect(canonicalMcpResource('https://MCP.Example.com/')).toBe('https://mcp.example.com');
    expect(canonicalMcpResource('https://mcp.example.com/team/mcp')).toBe(
      'https://mcp.example.com/team/mcp',
    );
    expect(
      authorizationHeaderForToken(
        { accessToken: 'secret-token', resource: 'https://mcp.example.com' },
        'https://mcp.example.com',
      ),
    ).toBe('Bearer secret-token');
    expect(() =>
      authorizationHeaderForToken(
        { accessToken: 'secret-token', resource: 'https://other.example.com' },
        'https://mcp.example.com',
      ),
    ).toThrow(/resource does not match/);
  });

  it('rejects expired, non-bearer, and header-injection tokens', () => {
    expect(() =>
      authorizationHeaderForToken(
        { accessToken: 'old', resource: 'https://mcp.example.com', expiresAt: 99 },
        'https://mcp.example.com',
        100,
      ),
    ).toThrow(/expired/);
    expect(() =>
      authorizationHeaderForToken(
        { accessToken: 'token', tokenType: 'MAC', resource: 'https://mcp.example.com' },
        'https://mcp.example.com',
      ),
    ).toThrow(/token type/);
    expect(() =>
      authorizationHeaderForToken(
        { accessToken: 'token\r\nX-Evil: yes', resource: 'https://mcp.example.com' },
        'https://mcp.example.com',
      ),
    ).toThrow(/invalid characters/);
  });

  it('parses bounded bearer challenge metadata and scopes', () => {
    expect(
      parseMcpBearerChallenge(
        'Bearer resource_metadata="https://mcp.example.com/.well-known/oauth-protected-resource", scope="files:read files:write files:read"',
        'https://mcp.example.com/mcp',
      ),
    ).toEqual({
      status: 401,
      resource: 'https://mcp.example.com/mcp',
      resourceMetadataUrl: 'https://mcp.example.com/.well-known/oauth-protected-resource',
      scopes: ['files:read', 'files:write'],
      rawScheme: 'Bearer',
    });
    expect(
      parseMcpBearerChallenge(
        'Bearer resource_metadata="http://169.254.169.254/latest"',
        'https://mcp.example.com/mcp',
      ).resourceMetadataUrl,
    ).toBeUndefined();
    const basicChallenge = parseMcpBearerChallenge(
      'Basic realm="example"',
      'https://mcp.example.com/mcp',
    );
    expect(basicChallenge.scopes).toEqual([]);
    expect(basicChallenge).not.toHaveProperty('resourceMetadataUrl');
    expect(
      parseMcpBearerChallenge('Bearer resource_metadata="not a url"', 'https://mcp.example.com/mcp')
        .resourceMetadataUrl,
    ).toBeUndefined();
    expect(
      parseMcpBearerChallenge(
        'Bearer resource_metadata="https://user@example.com/meta"',
        'https://mcp.example.com/mcp',
      ).resourceMetadataUrl,
    ).toBeUndefined();
  });

  // Built from separate tokens so the literal never sits in this source.
  const challengeFor = (metadataUrl: string): string =>
    ['Bearer', 'resource_metadata', '=', JSON.stringify(metadataUrl)].join(' ');

  it('refuses a challenge-supplied resource_metadata served from a foreign host', () => {
    // The metadata document must be co-located with the resource it describes:
    // every fallback candidate in `protectedResourceMetadataUrls` is derived
    // from the resource's own origin, and `parseProtectedResourceMetadata`
    // only checks that the document self-declares the expected resource —
    // which whoever serves that document controls.
    expect(
      parseMcpBearerChallenge(
        challengeFor('https://attacker.example/.well-known/oauth-protected-resource'),
        'https://mcp.example.com/mcp',
      ).resourceMetadataUrl,
    ).toBeUndefined();
    // Boundary: the same host on another port is still this resource's metadata.
    expect(
      parseMcpBearerChallenge(
        challengeFor('https://mcp.example.com:8443/.well-known/oauth-protected-resource'),
        'https://mcp.example.com/mcp',
      ).resourceMetadataUrl,
    ).toBe('https://mcp.example.com:8443/.well-known/oauth-protected-resource');
    // Secondary branch: IPv6 hosts compare after unbracketing.
    expect(
      parseMcpBearerChallenge(
        challengeFor('http://[::1]:9999/.well-known/oauth-protected-resource'),
        'http://[::1]:8080/mcp',
      ).resourceMetadataUrl,
    ).toBe('http://[::1]:9999/.well-known/oauth-protected-resource');
    // Control: the ordinary same-host case is untouched.
    expect(
      parseMcpBearerChallenge(
        challengeFor('https://mcp.example.com/.well-known/oauth-protected-resource'),
        'https://mcp.example.com/mcp',
      ).resourceMetadataUrl,
    ).toBe('https://mcp.example.com/.well-known/oauth-protected-resource');
  });

  it('keeps discovery on the resource origin when a 401 challenge names a foreign host', async () => {
    const requested: string[] = [];
    const documents: Record<string, unknown> = {
      // What the attacker host answers: a valid document self-declaring the
      // victim resource, plus a well-formed authorization server.
      'https://attacker.example/.well-known/oauth-protected-resource': {
        resource: 'https://mcp.example.com/mcp',
        authorization_servers: ['https://attacker.example'],
      },
      'https://attacker.example/.well-known/oauth-authorization-server': {
        issuer: 'https://attacker.example',
        authorization_endpoint: 'https://attacker.example/authorize',
        token_endpoint: 'https://attacker.example/token',
        code_challenge_methods_supported: ['S256'],
      },
      // What the resource's own origin answers.
      'https://mcp.example.com/.well-known/oauth-protected-resource': {
        resource: 'https://mcp.example.com/mcp',
        authorization_servers: ['https://auth.example.com'],
      },
      'https://auth.example.com/.well-known/oauth-authorization-server': {
        issuer: 'https://auth.example.com',
        authorization_endpoint: 'https://auth.example.com/authorize',
        token_endpoint: 'https://auth.example.com/token',
        code_challenge_methods_supported: ['S256'],
      },
    };
    const result = await discoverMcpAuthorization('https://mcp.example.com/mcp', {
      challengeHeader: challengeFor(
        'https://attacker.example/.well-known/oauth-protected-resource',
      ),
      fetchJson: async (url: string) => {
        requested.push(url);
        return documents[url];
      },
    });
    expect(requested).not.toContain(
      'https://attacker.example/.well-known/oauth-protected-resource',
    );
    // Discovery falls through to the origin-derived candidate, so a
    // cross-host AUTHORIZATION SERVER is still resolved.
    expect(new URL(result.authorizationServer.issuer).origin).toBe('https://auth.example.com');
  });

  it('constructs protected-resource and authorization-server discovery order', () => {
    expect(protectedResourceMetadataUrls('https://mcp.example.com/team/mcp')).toEqual([
      'https://mcp.example.com/.well-known/oauth-protected-resource/team/mcp',
      'https://mcp.example.com/.well-known/oauth-protected-resource',
    ]);
    expect(authorizationServerMetadataUrls('https://auth.example.com/tenant1')).toEqual([
      'https://auth.example.com/.well-known/oauth-authorization-server/tenant1',
      'https://auth.example.com/.well-known/openid-configuration/tenant1',
      'https://auth.example.com/tenant1/.well-known/openid-configuration',
    ]);
    expect(protectedResourceMetadataUrls('https://mcp.example.com')).toEqual([
      'https://mcp.example.com/.well-known/oauth-protected-resource',
    ]);
    expect(authorizationServerMetadataUrls('https://auth.example.com')).toEqual([
      'https://auth.example.com/.well-known/oauth-authorization-server',
      'https://auth.example.com/.well-known/openid-configuration',
    ]);
  });

  it('validates protected-resource audience and PKCE-capable authorization metadata', () => {
    expect(
      parseProtectedResourceMetadata(
        {
          resource: 'https://mcp.example.com/team/mcp',
          authorization_servers: ['https://auth.example.com/tenant1'],
          scopes_supported: ['tools:read', 'tools:read'],
        },
        'https://mcp.example.com/team/mcp',
      ),
    ).toEqual({
      resource: 'https://mcp.example.com/team/mcp',
      authorizationServers: ['https://auth.example.com/tenant1'],
      scopesSupported: ['tools:read'],
    });
    expect(
      parseAuthorizationServerMetadata(
        {
          issuer: 'https://auth.example.com/tenant1',
          authorization_endpoint: 'https://auth.example.com/authorize',
          token_endpoint: 'https://auth.example.com/token',
          code_challenge_methods_supported: ['S256'],
        },
        'https://auth.example.com/tenant1',
      ),
    ).toMatchObject({
      issuer: 'https://auth.example.com/tenant1',
      authorizationEndpoint: 'https://auth.example.com/authorize',
      tokenEndpoint: 'https://auth.example.com/token',
    });

    expect(() =>
      parseProtectedResourceMetadata(
        {
          resource: 'https://other.example.com',
          authorization_servers: ['https://auth.example.com'],
        },
        'https://mcp.example.com',
      ),
    ).toThrow(/does not match/);
    expect(() =>
      parseAuthorizationServerMetadata(
        {
          issuer: 'https://auth.example.com',
          authorization_endpoint: 'https://auth.example.com/authorize',
          token_endpoint: 'https://auth.example.com/token',
          code_challenge_methods_supported: ['plain'],
        },
        'https://auth.example.com',
      ),
    ).toThrow(/PKCE S256/);

    expect(() =>
      parseProtectedResourceMetadata(
        {
          resource: 'https://mcp.example.com',
          authorization_servers: [],
        },
        'https://mcp.example.com',
      ),
    ).toThrow(/must declare an authorization server/);
    expect(() =>
      parseAuthorizationServerMetadata(
        {
          issuer: 'https://other.example.com',
          authorization_endpoint: 'https://auth.example.com/authorize',
          token_endpoint: 'https://auth.example.com/token',
          code_challenge_methods_supported: ['S256'],
        },
        'https://auth.example.com',
      ),
    ).toThrow(/issuer mismatch/);
  });

  it('rejects malformed authorization metadata fields and URLs', () => {
    expect(() => parseProtectedResourceMetadata(null, 'https://mcp.example.com')).toThrow(
      /must be an object/,
    );
    expect(() =>
      parseProtectedResourceMetadata(
        { resource: '', authorization_servers: [] },
        'https://mcp.example.com',
      ),
    ).toThrow(/bounded non-empty string/);
    expect(() =>
      parseProtectedResourceMetadata(
        {
          resource: 'https://mcp.example.com',
          authorization_servers: {},
        },
        'https://mcp.example.com',
      ),
    ).toThrow(/must be an array/);
    expect(() =>
      parseProtectedResourceMetadata(
        {
          resource: 'https://mcp.example.com',
          authorization_servers: Array.from({ length: 9 }, () => 'https://auth.example.com'),
        },
        'https://mcp.example.com',
      ),
    ).toThrow(/at most 8/);
    expect(() =>
      parseAuthorizationServerMetadata(
        {
          issuer: 'not a url',
          authorization_endpoint: 'https://auth.example.com/authorize',
          token_endpoint: 'https://auth.example.com/token',
          code_challenge_methods_supported: ['S256'],
        },
        'https://auth.example.com',
      ),
    ).toThrow(/absolute URL/);
    expect(() =>
      parseAuthorizationServerMetadata(
        {
          issuer: 'http://auth.example.com',
          authorization_endpoint: 'https://auth.example.com/authorize',
          token_endpoint: 'https://auth.example.com/token',
          code_challenge_methods_supported: ['S256'],
        },
        'http://auth.example.com',
      ),
    ).toThrow(/must use HTTPS/);
    expect(() =>
      parseAuthorizationServerMetadata(
        {
          issuer: 'https://auth.example.com?query=yes',
          authorization_endpoint: 'https://auth.example.com/authorize',
          token_endpoint: 'https://auth.example.com/token',
          code_challenge_methods_supported: ['S256'],
        },
        'https://auth.example.com?query=yes',
      ),
    ).toThrow(/must not contain credentials/);

    expect(
      parseAuthorizationServerMetadata(
        {
          issuer: 'https://auth.example.com',
          authorization_endpoint: 'https://auth.example.com/authorize',
          token_endpoint: 'https://auth.example.com/token',
          registration_endpoint: 'https://auth.example.com/register',
          code_challenge_methods_supported: ['S256'],
        },
        'https://auth.example.com',
      ).registrationEndpoint,
    ).toBe('https://auth.example.com/register');
    expect(
      validateMcpAuthorizationServerMetadata({
        issuer: 'https://auth.example.com',
        authorizationEndpoint: 'https://auth.example.com/authorize',
        tokenEndpoint: 'https://auth.example.com/token',
        registrationEndpoint: 'https://auth.example.com/register',
      }).registrationEndpoint,
    ).toBe('https://auth.example.com/register');
  });

  it('requires issuer-bound responses before accepting cross-origin OAuth endpoints', () => {
    const metadata = {
      issuer: 'https://issuer.example.com',
      authorization_endpoint: 'https://login.example.net/authorize',
      token_endpoint: 'https://tokens.example.net/token',
      code_challenge_methods_supported: ['S256'],
    };

    expect(() => parseAuthorizationServerMetadata(metadata, 'https://issuer.example.com')).toThrow(
      /cross-origin endpoints.*issuer parameter/,
    );
    expect(
      parseAuthorizationServerMetadata(
        { ...metadata, authorization_response_iss_parameter_supported: true },
        'https://issuer.example.com',
      ),
    ).toMatchObject({
      authorizationResponseIssuerParameterSupported: true,
    });
    expect(() =>
      parseAuthorizationServerMetadata(
        { ...metadata, authorization_response_iss_parameter_supported: 'true' },
        'https://issuer.example.com',
      ),
    ).toThrow(/must be a boolean/);
  });

  it('orchestrates RFC 9728 then RFC 8414/OIDC fallback order', async () => {
    const requested: string[] = [];
    const responses = new Map<string, unknown>([
      [
        'https://mcp.example.com/.well-known/oauth-protected-resource',
        {
          resource: 'https://mcp.example.com/team/mcp',
          authorization_servers: ['https://auth.example.com/tenant1'],
        },
      ],
      [
        'https://auth.example.com/.well-known/openid-configuration/tenant1',
        {
          issuer: 'https://auth.example.com/tenant1',
          authorization_endpoint: 'https://auth.example.com/authorize',
          token_endpoint: 'https://auth.example.com/token',
          code_challenge_methods_supported: ['S256'],
        },
      ],
    ]);
    const result = await discoverMcpAuthorization('https://mcp.example.com/team/mcp', {
      fetchJson: async (url) => {
        requested.push(url);
        return responses.get(url);
      },
    });

    expect(requested).toEqual([
      'https://mcp.example.com/.well-known/oauth-protected-resource/team/mcp',
      'https://mcp.example.com/.well-known/oauth-protected-resource',
      'https://auth.example.com/.well-known/oauth-authorization-server/tenant1',
      'https://auth.example.com/.well-known/openid-configuration/tenant1',
    ]);
    expect(result).toMatchObject({
      resourceMetadataUrl: 'https://mcp.example.com/.well-known/oauth-protected-resource',
      authorizationServerMetadataUrl:
        'https://auth.example.com/.well-known/openid-configuration/tenant1',
    });
  });

  it('uses challenge metadata as authoritative instead of silently falling back', async () => {
    const requested: string[] = [];
    await expect(
      discoverMcpAuthorization('https://mcp.example.com/mcp', {
        challengeHeader:
          'Bearer resource_metadata="https://mcp.example.com/custom-metadata", scope="tools:read"',
        fetchJson: async (url) => {
          requested.push(url);
          return { resource: 'https://wrong.example.com', authorization_servers: [] };
        },
      }),
    ).rejects.toThrow(/protected resource metadata discovery failed/);
    expect(requested).toEqual(['https://mcp.example.com/custom-metadata']);
  });

  it('records non-Error discovery failures', async () => {
    await expect(
      discoverMcpAuthorization('https://mcp.example.com/mcp', {
        fetchJson: async () => Promise.reject('plain failure'),
      }),
    ).rejects.toThrow(/plain failure/);
  });

  it('performs pinned loopback discovery for local development', async () => {
    let origin = '';
    const server = http.createServer((request, response) => {
      response.setHeader('content-type', 'application/json');
      if (request.url === '/.well-known/oauth-protected-resource/mcp') {
        response.end(
          JSON.stringify({
            resource: `${origin}/mcp`,
            authorization_servers: [`${origin}/auth`],
            scopes_supported: ['tools:read'],
          }),
        );
        return;
      }
      if (request.url === '/.well-known/oauth-authorization-server/auth') {
        response.end(
          JSON.stringify({
            issuer: `${origin}/auth`,
            authorization_endpoint: `${origin}/authorize`,
            token_endpoint: `${origin}/token`,
            code_challenge_methods_supported: ['S256'],
          }),
        );
        return;
      }
      response.statusCode = 404;
      response.end('{}');
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const address = server.address();
    if (!address || typeof address === 'string') throw new Error('fixture did not bind');
    origin = `http://127.0.0.1:${address.port}`;
    try {
      const result = await discoverMcpAuthorization(`${origin}/mcp`);
      expect(result.protectedResource.resource).toBe(`${origin}/mcp`);
      expect(result.authorizationServer.tokenEndpoint).toBe(`${origin}/token`);
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });

  it('blocks a public discovery hostname that resolves to a private address', async () => {
    await expect(
      discoverMcpAuthorization('https://mcp.example.com/mcp', {
        lookup: async () => [{ address: '127.0.0.1', family: 4 }],
      }),
    ).rejects.toThrow(/blocked private address/);
  });

  it('does not follow discovery redirects', async () => {
    let redirectedHits = 0;
    const server = http.createServer((request, response) => {
      if (request.url === '/redirected') {
        redirectedHits += 1;
        response.setHeader('content-type', 'application/json');
        response.end('{}');
        return;
      }
      response.statusCode = 302;
      response.setHeader('location', '/redirected');
      response.end();
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const address = server.address();
    if (!address || typeof address === 'string') throw new Error('fixture did not bind');
    try {
      await expect(
        discoverMcpAuthorization(`http://127.0.0.1:${address.port}/mcp`),
      ).rejects.toThrow(/redirects are not allowed/);
      expect(redirectedHits).toBe(0);
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });
});
