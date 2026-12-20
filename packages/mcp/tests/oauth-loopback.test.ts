import { createHash, randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DefaultSecretVault } from '@wrongstack/core/security';
import { expect, it } from 'vitest';
import { MCPAuthorizationManager } from '../src/authorization-manager.js';
import { MCPClient } from '../src/client.js';
import { MCPRefreshingAuthorizationProvider, MCPVaultTokenStore } from '../src/token-store.js';

it('recovers the same HTTP client after PKCE login, rotation and a rejected refresh', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'mcp-local-login-'));
  let origin = '',
    resource = '',
    redirect = '',
    challenge = '',
    code = '',
    access = '',
    refresh = '';
  let rotations = 0,
    logins = 0,
    rejectRefresh = false,
    listings = 0;
  const server = createServer((req, res) => {
    const json = (data: unknown, status = 200) =>
      res.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(data));
    const route = async () => {
      const url = new URL(req.url ?? '/', origin);
      if (url.pathname === '/.well-known/oauth-protected-resource/mcp')
        return json({
          resource,
          authorization_servers: [`${origin}/auth`],
          scopes_supported: ['tools:read'],
        });
      if (url.pathname === '/.well-known/oauth-authorization-server/auth')
        return json({
          issuer: `${origin}/auth`,
          authorization_endpoint: `${origin}/authorize`,
          token_endpoint: `${origin}/token`,
          code_challenge_methods_supported: ['S256'],
        });
      if (url.pathname === '/authorize') {
        const q = url.searchParams;
        if (
          !redirect ||
          q.get('redirect_uri') !== redirect ||
          q.get('client_id') !== 'desktop' ||
          q.get('resource') !== resource ||
          q.get('code_challenge_method') !== 'S256' ||
          !q.get('state')
        )
          return json({}, 400);
        challenge = q.get('code_challenge') ?? '';
        code = randomUUID();
        const location = new URL(redirect);
        location.searchParams.set('code', code);
        location.searchParams.set('state', q.get('state') ?? '');
        return res.writeHead(302, { location: location.href }).end();
      }
      let body = '';
      for await (const part of req) {
        body += part;
        if (body.length > 16384) return json({}, 413);
      }
      if (url.pathname === '/token') {
        const form = new URLSearchParams(body);
        if (form.get('client_id') !== 'desktop' || form.get('resource') !== resource)
          return json({}, 400);
        if (form.get('grant_type') === 'authorization_code') {
          if (
            !code ||
            form.get('code') !== code ||
            form.get('redirect_uri') !== redirect ||
            createHash('sha256')
              .update(form.get('code_verifier') ?? '')
              .digest('base64url') !== challenge
          )
            return json({}, 400);
          code = '';
          logins++;
        } else if (form.get('grant_type') === 'refresh_token') {
          rotations++;
          if (!refresh || form.get('refresh_token') !== refresh || rejectRefresh)
            return json({ error: 'invalid_grant' }, 400);
        } else return json({}, 400);
        access = randomUUID();
        refresh = randomUUID();
        return json({
          access_token: access,
          refresh_token: refresh,
          token_type: 'Bearer',
          expires_in: 3600,
          ...(form.has('code') ? { scope: 'tools:read' } : {}),
        });
      }
      if (url.pathname !== '/mcp' || req.method !== 'POST') return json({}, 405);
      if (!access || req.headers.authorization !== `Bearer ${access}`)
        return res.writeHead(401, { 'www-authenticate': 'Bearer realm="fixture"' }).end();
      const { id, method } = JSON.parse(body);
      if (id === undefined) return res.writeHead(202).end();
      if (method === 'tools/list') listings++;
      const result =
        method === 'initialize'
          ? {
              protocolVersion: '2025-11-25',
              serverInfo: { name: 'local', version: '1' },
              capabilities: { tools: {} },
            }
          : { tools: [{ name: `read${listings}`, inputSchema: { type: 'object' } }] };
      return json({ jsonrpc: '2.0', id, result });
    };
    void route().catch(() => res.destroy());
  });
  let client: MCPClient | undefined;
  try {
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    const bound = server.address();
    if (!bound || typeof bound === 'string') throw new Error('No TCP port');
    origin = `http://127.0.0.1:${bound.port}`;
    resource = `${origin}/mcp`;
    const path = join(dir, 'vault.json');
    const store = new MCPVaultTokenStore(
      path,
      new DefaultSecretVault({ keyFile: join(dir, '.key') }),
    );
    const manager = new MCPAuthorizationManager({ store });
    const context = { resource, serverName: 'fixture' };
    const states: string[] = [];
    const provider = new MCPRefreshingAuthorizationProvider({
      ...context,
      store,
      onStateChange: (event) => states.push(event.state),
    });
    const login = async () => {
      const flow = await manager.beginLogin({
        ...context,
        clientId: 'desktop',
        scopes: ['tools:read'],
        timeoutMs: 5000,
      });
      redirect = flow.started.redirectUri;
      try {
        expect(new URL(redirect).hostname).toBe('127.0.0.1');
        expect(new URL(flow.started.authorizationUrl).origin).toBe(origin);
        expect(
          (await fetch(flow.started.authorizationUrl, { signal: AbortSignal.timeout(3000) })).ok,
        ).toBe(true);
        await expect(flow.completion).resolves.toMatchObject({
          state: 'authorized',
          canRefresh: true,
        });
      } finally {
        flow.cancel();
        await flow.completion.catch(() => undefined);
      }
    };
    await login();
    const firstGrant = await provider.getTaskIdentity();
    client = new MCPClient({
      name: 'fixture',
      transport: 'streamable-http',
      protocolMode: 'legacy',
      url: resource,
      allowPrivateNetworks: true,
      authorizationProvider: provider,
      requireToolCatalog: true,
      requestTimeoutMs: 3000,
    });
    await client.connect();
    expect(listings).toBe(1);
    access = '';
    await client.refreshTools();
    expect(rotations).toBe(1);
    expect(await provider.getTaskIdentity()).toBe(firstGrant);
    const saved = await store.load('fixture', resource);
    expect(saved?.tokenSet.refreshToken === refresh).toBe(true);
    expect(saved?.tokenSet.scopes).toEqual(['tools:read']);
    const raw = await readFile(path, 'utf8');
    expect(raw.includes(access) || raw.includes(refresh)).toBe(false);
    access = '';
    rejectRefresh = true;
    await expect(client.refreshTools()).rejects.toThrow();
    expect(states).toEqual(['refreshed', 'reauth_required']);
    await expect(client.refreshTools()).rejects.toThrow();
    expect(rotations).toBe(2);
    expect(client.listTools().map((t) => t.name)).toEqual(['read2']);
    rejectRefresh = false;
    await login();
    expect(logins).toBe(2);
    expect(await provider.getTaskIdentity()).not.toBe(firstGrant);
    await client.refreshTools();
    expect(client.listTools().map((t) => t.name)).toEqual(['read3']);
    await manager.disconnect('fixture', resource);
    expect((await provider.getAccessToken(context)) === undefined).toBe(true);
  } finally {
    try {
      await client?.close();
    } finally {
      server.closeAllConnections();
      await new Promise<void>((resolve) => server.close(() => resolve()));
      await rm(dir, { recursive: true, force: true });
    }
  }
}, 15000);
