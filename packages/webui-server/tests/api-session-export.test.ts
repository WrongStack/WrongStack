import * as fs from 'node:fs/promises';
import type * as http from 'node:http';
import * as os from 'node:os';
import * as path from 'node:path';
import { SessionCatalogProjectClient } from '@wrongstack/core/session-catalog';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { DefaultSessionStore, getSessionRegistry } from '../../core/src/storage/index.js';
import { resolveWstackPaths } from '../../core/src/utils/index.js';
import { handleApiRoutes } from '../src/server/http-server/api-router.js';

interface MockRes {
  status: number;
  headers: Record<string, string>;
  body: string;
  headersSent: boolean;
  writableEnded: boolean;
  writeHead: (status: number, headers?: Record<string, string>) => void;
  end: (chunk?: string) => void;
}

function makeRes(): MockRes {
  const res: MockRes = {
    status: 0,
    headers: {},
    body: '',
    headersSent: false,
    writableEnded: false,
    writeHead(status, headers) {
      res.status = status;
      res.headers = headers ?? {};
      res.headersSent = true;
    },
    end(chunk) {
      if (chunk) res.body += chunk;
      res.writableEnded = true;
    },
  };
  return res;
}

describe('GET /api/sessions/:id/export', () => {
  let tmp: string;
  let globalRoot: string;
  let projectRoot: string;

  beforeEach(async () => {
    tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'ws-webui-export-'));
    globalRoot = path.join(tmp, 'global');
    projectRoot = path.join(tmp, 'project');
    await fs.mkdir(projectRoot, { recursive: true });
    const paths = resolveWstackPaths({ projectRoot, globalRoot });
    const store = new DefaultSessionStore({ dir: paths.projectSessions, projectRoot });
    const writer = await store.create({
      id: 'sess-web-export-1',
      model: 'claude-sonnet-4-6',
      provider: 'anthropic',
      checkout: projectRoot,
    });
    await writer.append({
      type: 'user_input',
      ts: '2026-12-08T01:00:00Z',
      content: 'Export this session from WebUI',
    });
    await writer.append({
      type: 'tool_use',
      ts: '2026-12-08T01:00:01Z',
      id: 't1',
      name: 'read',
      input: { path: 'package.json' },
    });
    await writer.close();

    const registry = getSessionRegistry(globalRoot);
    await registry.register({
      sessionId: 'sess-web-export-1',
      projectSlug: paths.projectSlug,
      projectRoot,
      projectName: 'demo',
      workingDir: projectRoot,
      clientType: 'webui',
      pid: process.pid,
      startedAt: '2026-12-08T01:00:00Z',
    });
  });

  afterEach(async () => {
    await getSessionRegistry(globalRoot).dispose();
    const { projectSlug } = resolveWstackPaths({ projectRoot, globalRoot });
    const catalog = new SessionCatalogProjectClient({
      projectDir: path.join(globalRoot, 'projects', projectSlug),
      projectRoot,
    });
    try {
      await catalog.shutdown('session export test complete');
    } finally {
      await catalog.close();
    }
    await fs.rm(tmp, { recursive: true, force: true });
  });

  const callRoute = async (
    urlPath: string,
    opts: { requireAccessToken?: boolean; accessTokenOk?: boolean } = {},
  ) => {
    const res = makeRes();
    const handled = await handleApiRoutes(
      { method: 'GET' } as http.IncomingMessage,
      res as unknown as http.ServerResponse,
      new URL(`http://127.0.0.1${urlPath}`),
      { globalRoot, projectRoot },
      opts.requireAccessToken ?? false,
      opts.accessTokenOk ?? true,
      async () => ({}) as never,
    );
    return { handled, res };
  };

  it('rejects unauthorized requests and unsupported formats', async () => {
    const unauth = await callRoute('/api/sessions/sess-web-export-1/export', {
      requireAccessToken: true,
      accessTokenOk: false,
    });
    expect(unauth.handled).toBe(true);
    expect(unauth.res.status).toBe(401);

    const bad = await callRoute('/api/sessions/sess-web-export-1/export?format=yaml');
    expect(bad.handled).toBe(true);
    expect(bad.res.status).toBe(400);
  });

  it('serves self-contained CSP-hardened HTML by default and supports markdown without tools', async () => {
    const html = await callRoute('/api/sessions/sess-web-export-1/export');
    expect(html.handled).toBe(true);
    expect(html.res.status).toBe(200);
    expect(html.res.headers['Content-Type']).toBe('text/html; charset=utf-8');
    expect(html.res.headers['Content-Security-Policy']).toContain("default-src 'none'");
    expect(html.res.headers['Content-Disposition']).toContain(
      'attachment; filename="session-sess-web-export-1.html"',
    );
    expect(html.res.body).toContain('<!doctype html>');
    expect(html.res.body).toContain('Export this session from WebUI');
    expect(html.res.body).toContain('aria-label="Session timeline"');

    const md = await callRoute(
      '/api/sessions/sess-web-export-1/export?format=markdown&tools=0&download=0',
    );
    expect(md.res.status).toBe(200);
    expect(md.res.headers['Content-Type']).toBe('text/markdown; charset=utf-8');
    expect(md.res.headers['Content-Disposition']).toBeUndefined();
    expect(md.res.body).toContain('Export this session from WebUI');
    expect(md.res.body).not.toContain('package.json');
  });
});
