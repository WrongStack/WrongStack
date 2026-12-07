/**
 * Regression: ACP HTTP config read/write must honor WrongStack's bootstrap
 * profile resolution and BOM-safe, fail-closed JSON persistence.
 *
 * `acp-config-http.ts` previously parsed `~/.wrongstack/config.json` and
 * `profiles/<profile>/config.json` with raw `JSON.parse` (ignoring UTF-8 BOMs),
 * joined `activeProfile` into the path without `safeProfileName`, and caught
 * read/parse errors by returning `{}` before overwriting the profile config.
 */
import { once } from 'node:events';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { createHttpServer } from '../src/server/http-server.js';

const TOKEN = 'fixture-token';
const HEADERS = { 'X-WS-Token': TOKEN, 'Content-Type': 'application/json' };

describe('ACP HTTP config profile safety and BOM preservation', () => {
  let server: ReturnType<typeof createHttpServer> | undefined;
  let rootTmp = '';
  let prevHome: string | undefined;

  afterEach(async () => {
    if (server?.listening) {
      server.close();
      await once(server, 'close');
    }
    server = undefined;
    if (prevHome === undefined) delete process.env['WRONGSTACK_HOME'];
    else process.env['WRONGSTACK_HOME'] = prevHome;
    if (rootTmp) rmSync(rootTmp, { recursive: true, force: true });
    rootTmp = '';
  });

  async function serve(home: string): Promise<string> {
    prevHome = process.env['WRONGSTACK_HOME'];
    process.env['WRONGSTACK_HOME'] = home;
    server = createHttpServer({
      host: '127.0.0.1',
      distDir: '/unused',
      apiToken: TOKEN,
      requireToken: true,
    });
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    const address = server.address();
    if (!address || typeof address === 'string') throw new Error('Expected a TCP listener');
    return `http://127.0.0.1:${address.port}`;
  }

  function makeHome(name: string): string {
    rootTmp = mkdtempSync(join(tmpdir(), `ws-acp-safety-${name}-`));
    const home = join(rootTmp, 'home');
    mkdirSync(home, { recursive: true });
    return home;
  }

  it('reads existing ACP settings and preserves non-ACP settings in a BOM-prefixed profile config', async () => {
    const home = makeHome('profile-bom');
    const profileFile = join(home, 'profiles', 'default', 'config.json');
    mkdirSync(join(home, 'profiles', 'default'), { recursive: true });
    const existing = {
      provider: 'anthropic',
      model: 'claude-opus-4-6',
      mcpServers: { docs: { command: 'mcp-docs' } },
      acp: { leader: { sideModel: 'openai/gpt-4.1-mini' } },
    };
    writeFileSync(profileFile, `\uFEFF${JSON.stringify(existing, null, 2)}`, 'utf8');

    const base = await serve(home);
    const getRes = await fetch(`${base}/api/acp/config`, { headers: HEADERS });
    expect(getRes.status).toBe(200);
    expect(await getRes.json()).toEqual({
      profile: 'default',
      acp: { leader: { sideModel: 'openai/gpt-4.1-mini' } },
    });

    const postRes = await fetch(`${base}/api/acp/config`, {
      method: 'POST',
      headers: HEADERS,
      body: JSON.stringify({ acp: { bridge: { servers: ['sage'] } } }),
    });
    expect(postRes.status).toBe(200);
    expect(await postRes.json()).toEqual({
      ok: true,
      profile: 'default',
      acp: { bridge: { servers: ['sage'] } },
    });

    const saved = JSON.parse(readFileSync(profileFile, 'utf8').replace(/^\uFEFF/, '')) as Record<
      string,
      unknown
    >;
    expect(saved['provider']).toBe('anthropic');
    expect(saved['model']).toBe('claude-opus-4-6');
    expect(saved['mcpServers']).toEqual({ docs: { command: 'mcp-docs' } });
    expect(saved['acp']).toEqual({ bridge: { servers: ['sage'] } });
  });

  it('resolves activeProfile from a BOM-prefixed bootstrap config.json', async () => {
    const home = makeHome('bootstrap-bom');
    mkdirSync(join(home, 'profiles', 'work'), { recursive: true });
    writeFileSync(
      join(home, 'config.json'),
      `\uFEFF${JSON.stringify({ version: 1, activeProfile: 'work' })}`,
      'utf8',
    );
    const workFile = join(home, 'profiles', 'work', 'config.json');
    writeFileSync(
      workFile,
      JSON.stringify({ provider: 'openai', acp: { leader: { sideModel: 'openai/gpt-5' } } }),
      'utf8',
    );

    const base = await serve(home);
    const getRes = await fetch(`${base}/api/acp/config`, { headers: HEADERS });
    expect(getRes.status).toBe(200);
    expect(await getRes.json()).toEqual({
      profile: 'work',
      acp: { leader: { sideModel: 'openai/gpt-5' } },
    });

    const postRes = await fetch(`${base}/api/acp/config`, {
      method: 'POST',
      headers: HEADERS,
      body: JSON.stringify({ acp: { bridge: { servers: ['kanban'] } } }),
    });
    expect(postRes.status).toBe(200);
    expect(existsSync(join(home, 'profiles', 'default', 'config.json'))).toBe(false);
    const saved = JSON.parse(readFileSync(workFile, 'utf8')) as Record<string, unknown>;
    expect(saved['provider']).toBe('openai');
    expect(saved['acp']).toEqual({ bridge: { servers: ['kanban'] } });
  });

  it('sanitizes traversal and Windows reserved activeProfile names to stay inside profiles/', async () => {
    const home = makeHome('traversal');
    writeFileSync(
      join(home, 'config.json'),
      JSON.stringify({ version: 1, activeProfile: '../../escaped' }),
      'utf8',
    );

    const base = await serve(home);
    const postRes = await fetch(`${base}/api/acp/config`, {
      method: 'POST',
      headers: HEADERS,
      body: JSON.stringify({ acp: { bridge: { servers: ['sage'] } } }),
    });
    expect(postRes.status).toBe(200);
    const body = (await postRes.json()) as { ok: boolean; profile: string };
    expect(body.ok).toBe(true);
    expect(body.profile).not.toContain('..');
    expect(body.profile).not.toContain('/');
    expect(existsSync(join(rootTmp, 'escaped', 'config.json'))).toBe(false);
    expect(existsSync(join(home, 'escaped', 'config.json'))).toBe(false);
    const targetPath = resolve(home, 'profiles', body.profile, 'config.json');
    expect(targetPath.startsWith(resolve(home, 'profiles'))).toBe(true);
    expect(existsSync(targetPath)).toBe(true);

    // Windows reserved device name falls back to "default".
    writeFileSync(
      join(home, 'config.json'),
      JSON.stringify({ version: 1, activeProfile: 'CON' }),
      'utf8',
    );
    const getRes = await fetch(`${base}/api/acp/config`, { headers: HEADERS });
    expect(getRes.status).toBe(200);
    expect((await getRes.json()) as { profile: string }).toMatchObject({ profile: 'default' });
  });

  it('fails closed without overwriting corrupt or non-object profile config.json', async () => {
    const home = makeHome('corrupt');
    const profileFile = join(home, 'profiles', 'default', 'config.json');
    mkdirSync(join(home, 'profiles', 'default'), { recursive: true });
    const corruptRaw = '{ "provider": "anthropic", ';
    writeFileSync(profileFile, corruptRaw, 'utf8');

    const base = await serve(home);
    const corruptRes = await fetch(`${base}/api/acp/config`, {
      method: 'POST',
      headers: HEADERS,
      body: JSON.stringify({ acp: { bridge: { servers: ['sage'] } } }),
    });
    expect(corruptRes.status).toBe(400);
    expect(await corruptRes.json()).toMatchObject({ ok: false });
    expect(readFileSync(profileFile, 'utf8')).toBe(corruptRaw);

    const arrayRaw = '["not", "an", "object"]';
    writeFileSync(profileFile, arrayRaw, 'utf8');
    const arrayRes = await fetch(`${base}/api/acp/config`, {
      method: 'POST',
      headers: HEADERS,
      body: JSON.stringify({ acp: { bridge: { servers: ['sage'] } } }),
    });
    expect(arrayRes.status).toBe(400);
    expect(await arrayRes.json()).toMatchObject({ ok: false });
    expect(readFileSync(profileFile, 'utf8')).toBe(arrayRaw);
  });

  it('removes only the acp key when saving empty acp settings and preserves plain UTF-8 control', async () => {
    const home = makeHome('clear-acp');
    const profileFile = join(home, 'profiles', 'default', 'config.json');
    mkdirSync(join(home, 'profiles', 'default'), { recursive: true });
    writeFileSync(
      profileFile,
      JSON.stringify({
        provider: 'anthropic',
        model: 'claude-opus-4-6',
        acp: { bridge: { servers: ['sage'] } },
      }),
      'utf8',
    );

    const base = await serve(home);
    const res = await fetch(`${base}/api/acp/config`, {
      method: 'POST',
      headers: HEADERS,
      body: JSON.stringify({ acp: {} }),
    });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true, profile: 'default', acp: {} });
    const saved = JSON.parse(readFileSync(profileFile, 'utf8')) as Record<string, unknown>;
    expect(saved).toEqual({ provider: 'anthropic', model: 'claude-opus-4-6' });
  });
});
