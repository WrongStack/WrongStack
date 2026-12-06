import { once } from 'node:events';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createHttpServer } from '../src/server/http-server.js';

const detect = vi.hoisted(() =>
  vi.fn(async () => ({
    command: 'wstack.exe',
    clients: [{ id: 'zed', name: 'Zed' }],
  })),
);

vi.mock('@wrongstack/runtime/host', () => ({ detectInstalledAcpClients: detect }));

describe('Desktop ACP client inventory', () => {
  let server: ReturnType<typeof createHttpServer> | undefined;
  afterEach(async () => {
    if (server?.listening) {
      server.close();
      await once(server, 'close');
    }
    detect.mockClear();
  });

  async function serve(desktopAcpClients: boolean, tokenless = false) {
    server = createHttpServer({
      host: '127.0.0.1',
      distDir: '/unused',
      ...(tokenless ? {} : { apiToken: 'fixture-token', requireToken: true }),
      desktopAcpClients,
    });
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    const address = server.address();
    if (!address || typeof address === 'string') throw new Error('Expected a TCP listener');
    return `http://127.0.0.1:${address.port}`;
  }

  it('returns the local inventory only after the Desktop token is accepted', async () => {
    const url = `${await serve(true)}/api/desktop/acp-clients`;
    expect((await fetch(url)).status).toBe(401);
    expect(detect).not.toHaveBeenCalled();
    const response = await fetch(url, { headers: { 'X-WS-Token': 'fixture-token' } });
    expect(response.status).toBe(200);
    expect(response.headers.get('Cache-Control')).toBe('no-store');
    expect(await response.json()).toMatchObject({
      command: 'wstack.exe',
      clients: [{ id: 'zed' }],
    });
    expect(detect).toHaveBeenCalledOnce();
  });

  it('keeps the endpoint unavailable to the ordinary WebUI', async () => {
    const url = `${await serve(false)}/api/desktop/acp-clients`;
    expect((await fetch(url, { headers: { 'X-WS-Token': 'fixture-token' } })).status).toBe(404);
    expect(detect).not.toHaveBeenCalled();
  });

  // The ACP routes can install agents and rewrite the ACP config, so they stay closed on a
  // server that holds no token, even on loopback. The shipped server always provisions one
  // (`resolveAuthToken` generates it), so this only affects a direct `createHttpServer` caller.
  it('fails closed on every desktop ACP route when the server holds no token', async () => {
    const base = await serve(true, true);
    for (const [method, path] of [
      ['GET', '/api/desktop/acp-clients'],
      ['GET', '/api/desktop/acp-agents'],
      ['GET', '/api/desktop/acp-doctor'],
      ['GET', '/api/desktop/acp-config'],
      ['POST', '/api/desktop/acp-agents/install'],
    ] as const) {
      const res = await fetch(`${base}${path}`, {
        method,
        ...(method === 'POST' ? { body: '{}' } : {}),
        headers: { 'X-WS-Token': '' },
      });
      // 404 (route hidden) for reads; an origin-less POST is refused before routing (401).
      expect([401, 404], `${method} ${path}`).toContain(res.status);
    }
    expect(detect).not.toHaveBeenCalled();
  });

  // The WebUI family (`/api/acp/*`) follows the server's `requireAccessToken` policy, so a
  // tokenless loopback server reaches it. The desktop family stays token-only on that same
  // server; both families share the one `acpRouteOk` gate.
  it('serves /api/acp/clients on a tokenless loopback server while /api/desktop/acp-clients stays 404', async () => {
    const base = await serve(true, true);
    const webui = await fetch(`${base}/api/acp/clients`);
    expect(webui.status).toBe(200);
    expect(webui.headers.get('Cache-Control')).toBe('no-store');
    expect(await webui.json()).toMatchObject({ clients: [{ id: 'zed' }] });
    expect(detect).toHaveBeenCalledOnce();

    detect.mockClear();
    const desktop = await fetch(`${base}/api/desktop/acp-clients`);
    expect(desktop.status).toBe(404);
    expect(detect).not.toHaveBeenCalled();
  });

  it('keeps /api/acp/clients behind the token when the server requires one', async () => {
    const base = await serve(true);
    expect((await fetch(`${base}/api/acp/clients`)).status).toBe(401);
    expect(detect).not.toHaveBeenCalled();
    const ok = await fetch(`${base}/api/acp/clients`, {
      headers: { 'X-WS-Token': 'fixture-token' },
    });
    expect(ok.status).toBe(200);
    expect(detect).toHaveBeenCalledOnce();
  });
});
