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

  async function serve(desktopAcpClients: boolean) {
    server = createHttpServer({
      host: '127.0.0.1',
      distDir: '/unused',
      apiToken: 'fixture-token',
      requireToken: true,
      desktopAcpClients,
    });
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    const address = server.address();
    if (!address || typeof address === 'string') throw new Error('Expected a TCP listener');
    return `http://127.0.0.1:${address.port}/api/desktop/acp-clients`;
  }

  it('returns the local inventory only after the Desktop token is accepted', async () => {
    const url = await serve(true);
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
    const url = await serve(false);
    expect((await fetch(url, { headers: { 'X-WS-Token': 'fixture-token' } })).status).toBe(404);
    expect(detect).not.toHaveBeenCalled();
  });
});
