import * as fs from 'node:fs/promises';
import * as http from 'node:http';
import * as os from 'node:os';
import * as path from 'node:path';
import { DefaultSecretVault, noOpVault } from '@wrongstack/core/security';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { MCPAuthorizationServerMetadata } from '../src/authorization.js';
import {
  createVaultBackedMcpAuthorizationProviderFactory,
  MCPRefreshingAuthorizationProvider,
  type MCPStoredAuthorization,
  MCPVaultTokenStore,
} from '../src/token-store.js';

const temporaryDirectories: string[] = [];
const activeVaults: DefaultSecretVault[] = [];

afterEach(async () => {
  // Drain pending icacls key-hardening promises BEFORE deleting the temp dirs:
  // a hardening warning firing during teardown leaves the onUserConsoleLog RPC
  // pending and fails the run with EnvironmentTeardownError (see the core
  // secret-vault tests for the original occurrence of this).
  await Promise.all(activeVaults.splice(0).map((vault) => vault.flushHardening()));
  await Promise.all(
    temporaryDirectories
      .splice(0)
      .map((directory) => fs.rm(directory, { recursive: true, force: true })),
  );
});

describe('MCP vault token store', () => {
  it('retains the grant identity during refresh and replaces it for a new login', async () => {
    const fixture = await createFixture();
    const value = storedAuthorization('alpha', 'https://mcp.example.com/team');
    await fixture.store.save(value);
    const first = (await fixture.store.load(value.serverName, value.resource))!;
    const provider = new MCPRefreshingAuthorizationProvider({
      serverName: value.serverName,
      resource: value.resource,
      store: fixture.store,
    });
    expect(await provider.getTaskIdentity()).toBe(first.grantId);
    await fixture.store.save({
      ...first,
      tokenSet: { ...first.tokenSet, accessToken: 'refreshed-access' },
    });
    expect(await provider.getTaskIdentity()).toBe(first.grantId);
    await fixture.store.save({
      ...value,
      tokenSet: { ...value.tokenSet, accessToken: 'another-account' },
    });
    expect(await provider.getTaskIdentity()).not.toBe(first.grantId);
  });

  it('migrates an old encrypted grant once and keeps its identity across store instances', async () => {
    const fixture = await createFixture();
    const value = storedAuthorization('alpha', 'https://mcp.example.com/team');
    await fixture.store.save(value);
    const raw = JSON.parse(await fs.readFile(fixture.storePath, 'utf8'));
    delete raw.entries[0].grantId;
    await fs.writeFile(fixture.storePath, JSON.stringify(raw));
    const first = (await fixture.store.load(value.serverName, value.resource))!;
    const other = new MCPVaultTokenStore(fixture.storePath, fixture.vault);
    expect(first.grantId).toEqual(expect.any(String));
    expect((await other.load(value.serverName, value.resource))?.grantId).toBe(first.grantId);
  });

  it('persists only encrypted token material and restores the authorization state', async () => {
    const fixture = await createFixture();
    const value = storedAuthorization('alpha', 'https://mcp.example.com/team', {
      accessToken: 'access-secret',
      refreshToken: 'refresh-secret',
    });

    await fixture.store.save(value);

    const raw = await fs.readFile(fixture.storePath, 'utf8');
    expect(raw).not.toContain('access-secret');
    expect(raw).not.toContain('refresh-secret');
    expect(raw).toContain('enc:v1:');
    await expect(fixture.store.load(value.serverName, value.resource)).resolves.toEqual({
      ...value,
      grantId: expect.any(String),
    });
  });

  it('serializes concurrent cross-surface updates without losing entries', async () => {
    const fixture = await createFixture();
    const secondStore = new MCPVaultTokenStore(fixture.storePath, fixture.vault);
    const first = storedAuthorization('alpha', 'https://one.example.com/mcp');
    const second = storedAuthorization('beta', 'https://two.example.com/mcp');

    await Promise.all([fixture.store.save(first), secondStore.save(second)]);

    await expect(fixture.store.load(first.serverName, first.resource)).resolves.toEqual({
      ...first,
      grantId: expect.any(String),
    });
    await expect(fixture.store.load(second.serverName, second.resource)).resolves.toEqual({
      ...second,
      grantId: expect.any(String),
    });
  });

  it('rejects plaintext token material on disk and a non-encrypting vault', async () => {
    const fixture = await createFixture();
    const value = storedAuthorization('alpha', 'https://mcp.example.com/mcp');
    await fs.writeFile(
      fixture.storePath,
      JSON.stringify({
        version: 1,
        updatedAt: value.updatedAt,
        entries: [
          {
            serverName: value.serverName,
            resource: value.resource,
            clientId: value.clientId,
            authorizationServer: value.authorizationServer,
            accessToken: 'plaintext-access',
            refreshToken: 'plaintext-refresh',
            tokenType: 'Bearer',
            scopes: [],
            updatedAt: value.updatedAt,
          },
        ],
      }),
    );

    await expect(fixture.store.load(value.serverName, value.resource)).rejects.toThrow(
      /unencrypted token/,
    );
    const unsafeStore = new MCPVaultTokenStore(
      path.join(fixture.directory, 'unsafe.json'),
      noOpVault,
    );
    await expect(unsafeStore.save(value)).rejects.toThrow(/encrypting SecretVault/);
  });

  it('removes only the exact server and resource binding', async () => {
    const fixture = await createFixture();
    const first = storedAuthorization('alpha', 'https://mcp.example.com/one');
    const second = storedAuthorization('alpha', 'https://mcp.example.com/two');
    await fixture.store.save(first);
    await fixture.store.save(second);

    await expect(fixture.store.remove(first.serverName, first.resource)).resolves.toBe(true);
    await expect(fixture.store.load(first.serverName, first.resource)).resolves.toBeUndefined();
    await expect(fixture.store.load(second.serverName, second.resource)).resolves.toEqual({
      ...second,
      grantId: expect.any(String),
    });
  });

  it('returns empty results for a missing store and missing binding', async () => {
    const fixture = await createFixture();
    await expect(
      fixture.store.load('missing', 'https://mcp.example.com/mcp'),
    ).resolves.toBeUndefined();
    await expect(fixture.store.remove('missing', 'https://mcp.example.com/mcp')).resolves.toBe(
      false,
    );
  });

  it('rejects oversized, unreadable, and invalid JSON stores', async () => {
    const fixture = await createFixture();
    await fs.writeFile(fixture.storePath, 'x'.repeat(1024 * 1024 + 1));
    await expect(fixture.store.load('alpha', 'https://mcp.example.com/mcp')).rejects.toThrow(
      /size limit/,
    );

    await fs.rm(fixture.storePath);
    await fs.mkdir(fixture.storePath);
    await expect(fixture.store.load('alpha', 'https://mcp.example.com/mcp')).rejects.toThrow();

    await fs.rm(fixture.storePath, { recursive: true });
    await fs.writeFile(fixture.storePath, '{invalid');
    await expect(fixture.store.load('alpha', 'https://mcp.example.com/mcp')).rejects.toThrow(
      /not valid JSON/,
    );
  });

  it.each([
    null,
    {},
    { version: 2, updatedAt: '2026-01-01T00:00:00.000Z', entries: [] },
    { version: 1, updatedAt: '2026-01-01T00:00:00.000Z', entries: {} },
  ])('rejects malformed top-level store structure %#', async (raw) => {
    const fixture = await createFixture();
    await fs.writeFile(fixture.storePath, JSON.stringify(raw));
    await expect(fixture.store.load('alpha', 'https://mcp.example.com/mcp')).rejects.toThrow(
      /unsupported or malformed/,
    );
  });

  it('rejects excessive entry counts and malformed entries', async () => {
    const fixture = await createFixture();
    await fs.writeFile(
      fixture.storePath,
      JSON.stringify({
        version: 1,
        updatedAt: '2026-01-01T00:00:00.000Z',
        entries: Array.from({ length: 257 }, () => null),
      }),
    );
    await expect(fixture.store.load('alpha', 'https://mcp.example.com/mcp')).rejects.toThrow(
      /too many entries/,
    );

    await fs.writeFile(
      fixture.storePath,
      JSON.stringify({
        version: 1,
        updatedAt: '2026-01-01T00:00:00.000Z',
        entries: [null],
      }),
    );
    await expect(fixture.store.load('alpha', 'https://mcp.example.com/mcp')).rejects.toThrow(
      /entry must be an object/,
    );
  });

  it('validates encrypted entry expiry, fields, and scope bounds', async () => {
    const fixture = await createFixture();
    const value = storedAuthorization('alpha', 'https://mcp.example.com/mcp');
    await fixture.store.save(value);
    const file = JSON.parse(await fs.readFile(fixture.storePath, 'utf8')) as {
      entries: Array<Record<string, unknown>>;
    };
    const entry = file.entries[0]!;

    for (const [field, invalid, message] of [
      ['expiresAt', Number.POSITIVE_INFINITY, /finite number/],
      ['serverName', '', /field "serverName" is invalid/],
      ['serverName', 'bad\nname', /field "serverName" is invalid/],
      ['serverName', 'x'.repeat(257), /field "serverName" is invalid/],
      ['scopes', {}, /must be a bounded array/],
      ['scopes', Array.from({ length: 129 }, () => 'scope'), /must be a bounded array/],
      ['scopes', [1], /field "scopes" is invalid/],
    ] as const) {
      await fs.writeFile(
        fixture.storePath,
        JSON.stringify({
          version: 1,
          updatedAt: '2026-01-01T00:00:00.000Z',
          entries: [{ ...entry, [field]: invalid }],
        }),
      );
      await expect(fixture.store.load('alpha', 'https://mcp.example.com/mcp')).rejects.toThrow(
        message,
      );
    }
  });

  it('rejects plaintext refresh tokens even when access tokens are encrypted', async () => {
    const fixture = await createFixture();
    const value = storedAuthorization('alpha', 'https://mcp.example.com/mcp');
    await fixture.store.save(value);
    const file = JSON.parse(await fs.readFile(fixture.storePath, 'utf8')) as {
      entries: Array<Record<string, unknown>>;
    };
    file.entries[0]!['refreshToken'] = 'plaintext-refresh';
    await fs.writeFile(fixture.storePath, JSON.stringify(file));

    await expect(fixture.store.load(value.serverName, value.resource)).rejects.toThrow(
      /unencrypted token/,
    );
  });

  it('supports credentials without refresh tokens or optional token metadata', async () => {
    const fixture = await createFixture();
    const value = storedAuthorization('alpha', 'https://mcp.example.com/mcp');
    value.tokenSet.refreshToken = undefined;
    value.tokenSet.tokenType = undefined;
    value.tokenSet.scopes = undefined;
    await fixture.store.save(value);

    await expect(fixture.store.load(value.serverName, value.resource)).resolves.toMatchObject({
      tokenSet: { refreshToken: undefined, tokenType: 'Bearer', scopes: [] },
    });
  });

  it('rejects mismatched token resources', async () => {
    const fixture = await createFixture();
    const value = storedAuthorization('alpha', 'https://mcp.example.com/mcp');
    value.tokenSet.resource = 'https://other.example.com/mcp';
    await expect(fixture.store.save(value)).rejects.toThrow(/resource mismatch/);
  });

  it('enforces the maximum stored authorization count on save', async () => {
    const fixture = await createFixture();
    const seed = storedAuthorization('seed', 'https://seed.example.com/mcp');
    await fixture.store.save(seed);
    const file = JSON.parse(await fs.readFile(fixture.storePath, 'utf8')) as {
      entries: Array<Record<string, unknown>>;
    };
    file.entries = Array.from({ length: 256 }, () => ({ ...file.entries[0] }));
    await fs.writeFile(fixture.storePath, JSON.stringify(file));

    await expect(
      fixture.store.save(storedAuthorization('overflow', 'https://overflow.example.com/mcp')),
    ).rejects.toThrow(/exceeds 256 entries/);
  });

  it('rejects a vault that encrypts access but not refresh tokens', async () => {
    const fixture = await createFixture();
    let calls = 0;
    const partialVault = {
      keyVersion: 1,
      encrypt: (value: string) => {
        calls += 1;
        return calls === 1 ? `enc:${value}` : value;
      },
      decrypt: (value: string) => value.replace(/^enc:/, ''),
      isEncrypted: (value: string) => value.startsWith('enc:'),
    };
    const store = new MCPVaultTokenStore(
      path.join(fixture.directory, 'partial.json'),
      partialVault,
    );
    await expect(
      store.save(storedAuthorization('alpha', 'https://mcp.example.com/mcp')),
    ).rejects.toThrow(/encrypting SecretVault/);
  });

  it('normalizes missing scopes in direct encryption input', async () => {
    const fixture = await createFixture();
    const value = storedAuthorization('alpha', 'https://mcp.example.com/mcp');
    value.tokenSet.scopes = undefined;
    const encrypted = (
      fixture.store as never as {
        encryptEntry: (entry: MCPStoredAuthorization) => { scopes: string[] };
      }
    ).encryptEntry(value);
    expect(encrypted.scopes).toEqual([]);
  });
});

describe('MCP refreshing authorization provider', () => {
  it('does not replace a newer login with an older refresh response', async () => {
    const fixture = await createFixture();
    let respond!: () => void, seen!: () => void;
    const requested = new Promise<void>((resolve) => {
      seen = resolve;
    });
    const server = http.createServer((req, res) => {
      req.resume();
      req.on('end', () => {
        respond = () => {
          if (res.writableEnded) return;
          res.setHeader('content-type', 'application/json');
          res.end(
            JSON.stringify({
              access_token: 'old-refreshed',
              refresh_token: 'old-refresh-next',
              token_type: 'Bearer',
              expires_in: 3600,
            }),
          );
        };
        seen();
      });
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const address = server.address();
    if (!address || typeof address === 'string') throw new Error('No test port');
    const origin = `http://127.0.0.1:${address.port}`;
    const value = storedAuthorization('alpha', `${origin}/mcp`, {
      accessToken: 'old-access',
      refreshToken: 'old-refresh',
      expiresAt: Date.now() + 100,
      authorizationServer: {
        issuer: `${origin}/auth`,
        authorizationEndpoint: `${origin}/authorize`,
        tokenEndpoint: `${origin}/token`,
        scopesSupported: [],
      },
    });
    const provider = new MCPRefreshingAuthorizationProvider({
      serverName: value.serverName,
      resource: value.resource,
      store: fixture.store,
    });
    let pending: ReturnType<typeof provider.getAccessToken> | undefined;
    try {
      await fixture.store.save(value);
      pending = provider.getAccessToken({ serverName: value.serverName, resource: value.resource });
      await requested;
      await fixture.store.save({
        ...value,
        tokenSet: {
          ...value.tokenSet,
          accessToken: 'new-account',
          refreshToken: 'new-account-refresh',
          expiresAt: Date.now() + 3600_000,
        },
      });
      const identity = await provider.getTaskIdentity();
      respond();
      expect((await pending)?.accessToken).toBe('new-account');
      expect(await provider.getTaskIdentity()).toBe(identity);
    } finally {
      respond?.();
      await pending?.catch(() => undefined);
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });

  it('single-flights proactive refresh and persists rotated tokens', async () => {
    const fixture = await createFixture();
    let refreshCalls = 0;
    let origin = '';
    const server = http.createServer((request, response) => {
      let body = '';
      request.setEncoding('utf8');
      request.on('data', (chunk) => {
        body += chunk;
      });
      request.on('end', () => {
        refreshCalls += 1;
        const form = new URLSearchParams(body);
        expect(form.get('grant_type')).toBe('refresh_token');
        expect(form.get('refresh_token')).toBe('refresh-old');
        expect(form.get('resource')).toBe(`${origin}/mcp`);
        response.setHeader('content-type', 'application/json');
        response.end(
          JSON.stringify({
            access_token: 'access-new',
            refresh_token: 'refresh-new',
            token_type: 'Bearer',
            expires_in: 3600,
            scope: 'tools:read',
          }),
        );
      });
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const address = server.address();
    if (!address || typeof address === 'string') throw new Error('fixture did not bind');
    origin = `http://127.0.0.1:${address.port}`;
    const value = storedAuthorization('alpha', `${origin}/mcp`, {
      accessToken: 'access-old',
      refreshToken: 'refresh-old',
      expiresAt: Date.now() + 500,
      authorizationServer: {
        issuer: `${origin}/auth`,
        authorizationEndpoint: `${origin}/authorize`,
        tokenEndpoint: `${origin}/token`,
        scopesSupported: ['tools:read'],
      },
    });
    await fixture.store.save(value);
    const provider = new MCPRefreshingAuthorizationProvider({
      serverName: value.serverName,
      resource: value.resource,
      store: fixture.store,
    });
    const context = { serverName: value.serverName, resource: value.resource };

    try {
      const results = await Promise.all([
        provider.getAccessToken(context),
        provider.getAccessToken(context),
        provider.getAccessToken(context),
      ]);

      expect(refreshCalls).toBe(1);
      expect(results.map((token) => token?.accessToken)).toEqual([
        'access-new',
        'access-new',
        'access-new',
      ]);
      await expect(fixture.store.load(value.serverName, value.resource)).resolves.toMatchObject({
        tokenSet: { accessToken: 'access-new', refreshToken: 'refresh-new' },
      });
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });

  it('reuses providers per HTTP server and leaves stdio servers unauthenticated', async () => {
    const fixture = await createFixture();
    const factory = createVaultBackedMcpAuthorizationProviderFactory({ store: fixture.store });
    const config = {
      name: 'remote',
      transport: 'streamable-http' as const,
      url: 'https://mcp.example.com/mcp',
    };

    expect(factory(config)).toBe(factory(config));
    expect(factory({ name: 'local', transport: 'stdio', command: 'mcp-server' })).toBeUndefined();
    expect(factory({ name: 'remote-missing-url', transport: 'sse' })).toBeUndefined();
  });

  it('returns no token when no authorization is stored', async () => {
    const fixture = await createFixture();
    const provider = new MCPRefreshingAuthorizationProvider({
      serverName: 'alpha',
      resource: 'https://mcp.example.com/mcp',
      store: fixture.store,
    });
    await expect(
      provider.getAccessToken({
        serverName: 'alpha',
        resource: 'https://mcp.example.com/mcp',
      }),
    ).resolves.toBeUndefined();
  });

  it('rejects mismatched provider contexts', async () => {
    const fixture = await createFixture();
    const provider = new MCPRefreshingAuthorizationProvider({
      serverName: 'alpha',
      resource: 'https://mcp.example.com/mcp',
      store: fixture.store,
    });
    await expect(
      provider.getAccessToken({
        serverName: 'other',
        resource: 'https://mcp.example.com/mcp',
      }),
    ).rejects.toThrow(/does not match/);
  });

  it('marks expired non-refreshable authorization as requiring reauthorization', async () => {
    const fixture = await createFixture();
    const value = storedAuthorization('alpha', 'https://mcp.example.com/mcp', {
      expiresAt: Date.now() - 1_000,
    });
    value.tokenSet.refreshToken = undefined;
    await fixture.store.save(value);
    const onStateChange = vi.fn();
    const provider = new MCPRefreshingAuthorizationProvider({
      serverName: value.serverName,
      resource: value.resource,
      store: fixture.store,
      onStateChange,
    });

    await expect(
      provider.getAccessToken({ serverName: value.serverName, resource: value.resource }),
    ).resolves.toBeUndefined();
    expect(onStateChange).toHaveBeenCalledWith(
      expect.objectContaining({ state: 'reauth_required' }),
    );
  });

  it('handles bearer challenges that cannot be refreshed', async () => {
    const fixture = await createFixture();
    const resource = 'https://mcp.example.com/mcp';
    const provider = new MCPRefreshingAuthorizationProvider({
      serverName: 'alpha',
      resource,
      store: fixture.store,
      onStateChange: vi.fn(),
    });
    const context = { serverName: 'alpha', resource };

    await expect(
      provider.handleUnauthorized(
        {
          status: 401,
          rawScheme: 'Bearer',
          resource: 'https://other.example.com/mcp',
          scopes: [],
        },
        context,
      ),
    ).resolves.toBe(false);
    await expect(
      provider.handleUnauthorized(
        { status: 401, rawScheme: 'Bearer', resource, scopes: [] },
        context,
      ),
    ).resolves.toBe(false);

    const value = storedAuthorization('alpha', resource);
    value.tokenSet.refreshToken = undefined;
    await fixture.store.save(value);
    await expect(
      provider.handleUnauthorized(
        { status: 401, rawScheme: 'Bearer', resource, scopes: [] },
        context,
      ),
    ).resolves.toBe(false);
  });

  it('detects an already expired token outside the proactive refresh window', async () => {
    const fixture = await createFixture();
    const value = storedAuthorization('alpha', 'https://mcp.example.com/mcp', {
      expiresAt: Date.now() - 1_000,
    });
    await fixture.store.save(value);
    const onStateChange = vi.fn();
    const provider = new MCPRefreshingAuthorizationProvider({
      serverName: value.serverName,
      resource: value.resource,
      store: fixture.store,
      refreshSkewMs: -60_000,
      onStateChange,
    });

    await expect(
      provider.getAccessToken({ serverName: value.serverName, resource: value.resource }),
    ).resolves.toBeUndefined();
    expect(onStateChange).toHaveBeenCalledWith(
      expect.objectContaining({ state: 'reauth_required' }),
    );
  });

  describe('refresh rejection', () => {
    /** Loopback token endpoint whose answer is chosen per call. */
    async function tokenEndpoint(
      respond: (call: number) => Promise<{ status: number; body?: unknown }>,
    ) {
      let calls = 0;
      const server = http.createServer((request, response) => {
        request.resume();
        request.on('end', () => {
          calls += 1;
          void respond(calls).then(({ status, body }) => {
            response.statusCode = status;
            response.setHeader('content-type', 'application/json');
            response.end(JSON.stringify(body ?? { error: 'invalid_grant' }));
          });
        });
      });
      await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
      const address = server.address();
      if (!address || typeof address === 'string') throw new Error('fixture did not bind');
      const origin = `http://127.0.0.1:${address.port}`;
      return {
        origin,
        calls: () => calls,
        close: () => new Promise<void>((resolve) => server.close(() => resolve())),
      };
    }

    function expiringAuthorization(origin: string) {
      return storedAuthorization('alpha', `${origin}/mcp`, {
        accessToken: 'access-old',
        refreshToken: 'refresh-old',
        expiresAt: Date.now() + 500,
        authorizationServer: {
          issuer: `${origin}/auth`,
          authorizationEndpoint: `${origin}/authorize`,
          tokenEndpoint: `${origin}/token`,
          scopesSupported: ['tools:read'],
        },
      });
    }

    // Regression: a revoked refresh token threw on EVERY request (as an opaque
    // "discovery HTTP 400") and never emitted reauth_required.
    it('announces reauthorization once and stops retrying a rejected refresh token', async () => {
      const fixture = await createFixture();
      const endpoint = await tokenEndpoint(async () => ({ status: 400 }));
      const value = expiringAuthorization(endpoint.origin);
      await fixture.store.save(value);
      const onStateChange = vi.fn();
      const provider = new MCPRefreshingAuthorizationProvider({
        serverName: value.serverName,
        resource: value.resource,
        store: fixture.store,
        onStateChange,
      });
      const context = { serverName: value.serverName, resource: value.resource };
      try {
        await expect(provider.getAccessToken(context)).resolves.toBeUndefined();
        await expect(provider.getAccessToken(context)).resolves.toBeUndefined();
        await expect(
          provider.handleUnauthorized(
            { status: 401, rawScheme: 'Bearer', resource: value.resource, scopes: [] },
            context,
          ),
        ).resolves.toBe(false);
        expect(endpoint.calls()).toBe(1);
        expect(
          onStateChange.mock.calls.filter(([event]) => event.state === 'reauth_required'),
        ).toHaveLength(1);
      } finally {
        await endpoint.close();
      }
    });

    it('adopts a token another process rotated in while this refresh was rejected', async () => {
      const fixture = await createFixture();
      let rotatedValue: MCPStoredAuthorization | undefined;
      const endpoint = await tokenEndpoint(async () => {
        // The competing process wins the rotation before our request lands.
        if (rotatedValue) await fixture.store.save(rotatedValue);
        return { status: 400 };
      });
      const value = expiringAuthorization(endpoint.origin);
      rotatedValue = {
        ...value,
        tokenSet: {
          ...value.tokenSet,
          accessToken: 'access-rotated',
          refreshToken: 'refresh-rotated',
          expiresAt: Date.now() + 3_600_000,
        },
      };
      await fixture.store.save(value);
      const provider = new MCPRefreshingAuthorizationProvider({
        serverName: value.serverName,
        resource: value.resource,
        store: fixture.store,
      });
      try {
        await expect(
          provider.getAccessToken({ serverName: value.serverName, resource: value.resource }),
        ).resolves.toMatchObject({ accessToken: 'access-rotated' });
      } finally {
        await endpoint.close();
      }
    });

    it('still throws on a transient token endpoint failure', async () => {
      const fixture = await createFixture();
      const endpoint = await tokenEndpoint(async () => ({ status: 503 }));
      const value = expiringAuthorization(endpoint.origin);
      await fixture.store.save(value);
      const provider = new MCPRefreshingAuthorizationProvider({
        serverName: value.serverName,
        resource: value.resource,
        store: fixture.store,
      });
      try {
        await expect(
          provider.getAccessToken({ serverName: value.serverName, resource: value.resource }),
        ).rejects.toThrow(/token endpoint HTTP 503/);
      } finally {
        await endpoint.close();
      }
    });

    it.each([429, 408] as const)(
      'treats HTTP %d from the token endpoint as transient and recovers on retry',
      async (status) => {
        const fixture = await createFixture();
        const endpoint = await tokenEndpoint(async (call) =>
          call === 1
            ? {
                status,
                body: { error: status === 429 ? 'rate_limit_exceeded' : 'request_timeout' },
              }
            : {
                status: 200,
                body: {
                  access_token: `access-recovered-${status}`,
                  refresh_token: `refresh-recovered-${status}`,
                  token_type: 'Bearer',
                  expires_in: 3600,
                },
              },
        );
        const value = expiringAuthorization(endpoint.origin);
        await fixture.store.save(value);
        const onStateChange = vi.fn();
        const provider = new MCPRefreshingAuthorizationProvider({
          serverName: value.serverName,
          resource: value.resource,
          store: fixture.store,
          onStateChange,
        });
        const context = { serverName: value.serverName, resource: value.resource };
        try {
          await expect(provider.getAccessToken(context)).rejects.toThrow(
            new RegExp(`token endpoint HTTP ${status}`),
          );
          expect(
            onStateChange.mock.calls.filter(([event]) => event.state === 'reauth_required'),
          ).toHaveLength(0);
          await expect(provider.getAccessToken(context)).resolves.toMatchObject({
            accessToken: `access-recovered-${status}`,
          });
          expect(endpoint.calls()).toBe(2);
          expect(
            onStateChange.mock.calls.filter(([event]) => event.state === 'refreshed'),
          ).toHaveLength(1);
        } finally {
          await endpoint.close();
        }
      },
    );

    it('still treats HTTP 401 from the token endpoint as a permanent refresh rejection', async () => {
      const fixture = await createFixture();
      const endpoint = await tokenEndpoint(async () => ({
        status: 401,
        body: { error: 'invalid_client' },
      }));
      const value = expiringAuthorization(endpoint.origin);
      await fixture.store.save(value);
      const onStateChange = vi.fn();
      const provider = new MCPRefreshingAuthorizationProvider({
        serverName: value.serverName,
        resource: value.resource,
        store: fixture.store,
        onStateChange,
      });
      const context = { serverName: value.serverName, resource: value.resource };
      try {
        await expect(provider.getAccessToken(context)).resolves.toBeUndefined();
        await expect(provider.getAccessToken(context)).resolves.toBeUndefined();
        expect(endpoint.calls()).toBe(1);
        expect(
          onStateChange.mock.calls.filter(([event]) => event.state === 'reauth_required'),
        ).toHaveLength(1);
      } finally {
        await endpoint.close();
      }
    });

    // Regression: a caller whose signal is already aborted never attached a
    // handler to the shared refresh promise (awaitWithAbort's fast path
    // rejects immediately), so a transient token-endpoint failure rejected
    // the background refresh unhandled and took the host process down.
    it('keeps a transient refresh failure handled when the caller signal is already aborted', async () => {
      const fixture = await createFixture();
      const endpoint = await tokenEndpoint(async () => ({ status: 503 }));
      const value = expiringAuthorization(endpoint.origin);
      await fixture.store.save(value);
      const provider = new MCPRefreshingAuthorizationProvider({
        serverName: value.serverName,
        resource: value.resource,
        store: fixture.store,
      });
      // Observe the background refresh's completion deterministically.
      const refreshInner = vi.spyOn(
        provider as never as {
          refreshInner: (state: MCPStoredAuthorization) => Promise<MCPStoredAuthorization>;
        },
        'refreshInner',
      );
      const controller = new AbortController();
      controller.abort();
      const unhandled: unknown[] = [];
      const onUnhandled = (err: unknown): void => {
        unhandled.push(err);
      };
      process.on('unhandledRejection', onUnhandled);
      try {
        await expect(
          provider.getAccessToken({
            serverName: value.serverName,
            resource: value.resource,
            signal: controller.signal,
          }),
        ).rejects.toThrow(/abort/i);
        // Wait for the shared refresh to actually fail…
        const firstRefresh = refreshInner.mock.results[0]?.value;
        await firstRefresh?.catch(() => undefined);
        // …then let the rejection surface if nothing handles it.
        await new Promise<void>((resolve) => setImmediate(resolve));
        await new Promise<void>((resolve) => setImmediate(resolve));
        expect(unhandled).toEqual([]);
        expect(endpoint.calls()).toBeGreaterThanOrEqual(1);
      } finally {
        process.off('unhandledRejection', onUnhandled);
        refreshInner.mockRestore();
        await endpoint.close();
      }
    });
  });

  it('returns a future token without refreshing it', async () => {
    const fixture = await createFixture();
    const value = storedAuthorization('alpha', 'https://mcp.example.com/mcp', {
      expiresAt: Date.now() + 3_600_000,
    });
    await fixture.store.save(value);
    const provider = new MCPRefreshingAuthorizationProvider({
      serverName: value.serverName,
      resource: value.resource,
      store: fixture.store,
    });

    await expect(
      provider.getAccessToken({ serverName: value.serverName, resource: value.resource }),
    ).resolves.toMatchObject({ accessToken: 'access-token' });
  });

  it('refreshes a matching unauthorized challenge', async () => {
    const fixture = await createFixture();
    const value = storedAuthorization('alpha', 'https://mcp.example.com/mcp');
    await fixture.store.save(value);
    const provider = new MCPRefreshingAuthorizationProvider({
      serverName: value.serverName,
      resource: value.resource,
      store: fixture.store,
    });
    vi.spyOn(
      provider as never as {
        refresh: (
          state: MCPStoredAuthorization,
          signal?: AbortSignal,
        ) => Promise<MCPStoredAuthorization | undefined>;
      },
      'refresh',
    ).mockResolvedValue(value);

    await expect(
      provider.handleUnauthorized(
        { status: 401, rawScheme: 'Bearer', resource: value.resource, scopes: [] },
        { serverName: value.serverName, resource: value.resource },
      ),
    ).resolves.toBe(true);
  });

  it('normalizes missing scopes returned by a host token store and state events', async () => {
    const value = storedAuthorization('alpha', 'https://mcp.example.com/mcp');
    value.tokenSet.scopes = undefined;
    const store = {
      load: vi.fn(async () => value),
    } as unknown as MCPVaultTokenStore;
    const onStateChange = vi.fn();
    const provider = new MCPRefreshingAuthorizationProvider({
      serverName: value.serverName,
      resource: value.resource,
      store,
      onStateChange,
    });

    await expect(
      provider.getAccessToken({ serverName: value.serverName, resource: value.resource }),
    ).resolves.toMatchObject({ scopes: [] });
    (
      provider as never as {
        emit: (state: 'authorized', stored: MCPStoredAuthorization) => void;
      }
    ).emit('authorized', value);
    expect(onStateChange).toHaveBeenCalledWith(expect.objectContaining({ scopes: [] }));
  });
});

async function createFixture(): Promise<{
  directory: string;
  storePath: string;
  vault: DefaultSecretVault;
  store: MCPVaultTokenStore;
}> {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'wrongstack-mcp-token-store-'));
  temporaryDirectories.push(directory);
  const storePath = path.join(directory, 'mcp-auth.json');
  const vault = new DefaultSecretVault({ keyFile: path.join(directory, '.key') });
  activeVaults.push(vault);
  return { directory, storePath, vault, store: new MCPVaultTokenStore(storePath, vault) };
}

function storedAuthorization(
  serverName: string,
  resource: string,
  overrides: {
    accessToken?: string;
    refreshToken?: string;
    expiresAt?: number;
    authorizationServer?: MCPAuthorizationServerMetadata;
  } = {},
): MCPStoredAuthorization {
  return {
    serverName,
    resource,
    clientId: 'wrongstack-client',
    authorizationServer:
      overrides.authorizationServer ??
      ({
        issuer: 'https://auth.example.com/tenant',
        authorizationEndpoint: 'https://auth.example.com/authorize',
        tokenEndpoint: 'https://auth.example.com/token',
        scopesSupported: ['tools:read'],
      } satisfies MCPAuthorizationServerMetadata),
    tokenSet: {
      accessToken: overrides.accessToken ?? 'access-token',
      refreshToken: overrides.refreshToken ?? 'refresh-token',
      tokenType: 'Bearer',
      resource,
      expiresAt: overrides.expiresAt,
      scopes: ['tools:read'],
    },
    updatedAt: '2026-07-13T00:00:00.000Z',
  };
}
