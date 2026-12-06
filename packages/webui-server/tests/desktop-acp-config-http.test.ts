import { once } from 'node:events';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createHttpServer } from '../src/server/http-server.js';

const tempRoots: string[] = [];
let fakeRoot = '';

vi.mock('@wrongstack/core/utils', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@wrongstack/core/utils')>();
  return {
    ...actual,
    wstackGlobalRoot: () => fakeRoot || actual.wstackGlobalRoot(),
  };
});

describe('ACP doctor & config HTTP endpoints', () => {
  let server: ReturnType<typeof createHttpServer> | undefined;

  afterEach(async () => {
    if (server?.listening) {
      server.close();
      await once(server, 'close');
    }
    while (tempRoots.length > 0) {
      rmSync(tempRoots.pop()!, { recursive: true, force: true });
    }
    fakeRoot = '';
  });

  async function serve() {
    fakeRoot = mkdtempSync(join(tmpdir(), 'ws-acp-http-'));
    tempRoots.push(fakeRoot);
    server = createHttpServer({
      host: '127.0.0.1',
      distDir: '/unused',
      apiToken: 'fixture-token',
      requireToken: true,
    });
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    const address = server.address();
    if (!address || typeof address === 'string') throw new Error('Expected a TCP listener');
    return `http://127.0.0.1:${address.port}`;
  }

  it('reads, validates, and persists active profile config.acp over loopback HTTP', async () => {
    const base = await serve();
    const headers = { 'X-WS-Token': 'fixture-token', 'Content-Type': 'application/json' };

    // Unauthorized without token
    expect((await fetch(`${base}/api/desktop/acp-config`)).status).toBe(401);

    // Initially empty
    const initial = await fetch(`${base}/api/desktop/acp-config`, { headers });
    expect(initial.status).toBe(200);
    expect(await initial.json()).toEqual({ profile: 'default', acp: {} });

    // Rejects invalid bridge server
    const bad = await fetch(`${base}/api/desktop/acp-config`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ acp: { bridge: { servers: ['evil-server'] } } }),
    });
    expect(bad.status).toBe(400);

    // Persists valid config
    const saved = await fetch(`${base}/api/desktop/acp-config`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        acp: {
          agents: { 'my-custom': { command: 'my-agent', args: ['acp'] } },
          bridge: { servers: ['sage', 'kanban'], indexSurface: 'cli' },
          leader: { sideModel: 'openai/gpt-4.1-mini' },
        },
      }),
    });
    expect(saved.status).toBe(200);
    expect(await saved.json()).toEqual({
      ok: true,
      profile: 'default',
      acp: {
        agents: { 'my-custom': { command: 'my-agent', args: ['acp'] } },
        bridge: { servers: ['sage', 'kanban'], indexSurface: 'cli' },
        leader: { sideModel: 'openai/gpt-4.1-mini' },
      },
    });

    // Round-trips cleanly on GET
    const reread = await fetch(`${base}/api/desktop/acp-config`, { headers });
    expect(reread.status).toBe(200);
    expect(await reread.json()).toMatchObject({
      profile: 'default',
      acp: {
        agents: { 'my-custom': { command: 'my-agent', args: ['acp'] } },
        leader: { sideModel: 'openai/gpt-4.1-mini' },
      },
    });
  });

  it('serves GET /api/desktop/acp-doctor with environment, registry, and agents', async () => {
    const base = await serve();
    const res = await fetch(`${base}/api/desktop/acp-doctor`, {
      headers: { 'X-WS-Token': 'fixture-token' },
    });
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      environment?: { launchers?: Record<string, unknown> };
      agents?: unknown[];
      summary?: { total?: number };
    };
    expect(body.environment?.launchers).toBeDefined();
    expect(Array.isArray(body.agents)).toBe(true);
    expect((body.summary?.total ?? 0) > 0).toBe(true);
  });

  it('allows local loopback WebUI on /api/acp/* while keeping /api/desktop/* fail-closed without token', async () => {
    fakeRoot = mkdtempSync(join(tmpdir(), 'ws-acp-http-notok-'));
    tempRoots.push(fakeRoot);
    server = createHttpServer({
      host: '127.0.0.1',
      distDir: '/unused',
      requireToken: false,
    });
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    const address = server.address();
    if (!address || typeof address === 'string') throw new Error('Expected a TCP listener');
    expect((await fetch(`http://127.0.0.1:${address.port}/api/desktop/acp-doctor`)).status).toBe(
      404,
    );
    expect((await fetch(`http://127.0.0.1:${address.port}/api/acp/doctor`)).status).toBe(200);
  });
});
