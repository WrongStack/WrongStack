import * as fs from 'node:fs/promises';
import type * as http from 'node:http';
import * as os from 'node:os';
import * as path from 'node:path';
import type { Config } from '@wrongstack/contracts/types';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { handleApiRoutes } from '../src/server/http-server/api-router.js';

interface MockRes {
  status: number;
  headers: Record<string, string>;
  body: string;
  writeHead: (status: number, headers?: Record<string, string>) => void;
  end: (chunk?: string) => void;
}

function makeRes(): MockRes {
  const res: MockRes = {
    status: 0,
    headers: {},
    body: '',
    writeHead(status, headers) {
      res.status = status;
      res.headers = headers ?? {};
    },
    end(chunk) {
      if (chunk) res.body += chunk;
    },
  };
  return res;
}

describe('WebUI plugin updates and changelog HTTP routes', () => {
  let tmp: string;
  let globalRoot: string;

  beforeEach(async () => {
    tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'ws-webui-plugins-'));
    globalRoot = path.join(tmp, 'global');
    const pkgDir = path.join(globalRoot, 'plugins', 'node_modules', '@scope', 'demo-plugin');
    await fs.mkdir(pkgDir, { recursive: true });
    await fs.writeFile(
      path.join(pkgDir, 'package.json'),
      JSON.stringify({ name: '@scope/demo-plugin', version: '1.3.0' }),
    );
    await fs.writeFile(
      path.join(pkgDir, 'CHANGELOG.md'),
      '# Changelog\n\n## [1.3.0]\n- Added feature X\n\n## [1.1.0]\n- Initial\n',
    );
  });

  afterEach(async () => {
    await fs.rm(tmp, { recursive: true, force: true });
  });

  const callRoute = async (
    urlPath: string,
    opts: { requireAccessToken?: boolean; accessTokenOk?: boolean; config?: Config } = {},
  ) => {
    const res = makeRes();
    const handled = await handleApiRoutes(
      { method: 'GET' } as http.IncomingMessage,
      res as unknown as http.ServerResponse,
      new URL(`http://127.0.0.1${urlPath}`),
      {
        globalRoot,
        ...(opts.config ? { getConfig: () => opts.config } : {}),
      },
      opts.requireAccessToken ?? false,
      opts.accessTokenOk ?? true,
      async () => ({}) as never,
    );
    return { handled, res };
  };

  it('enforces access token gate and rejects invalid traversal plugin names', async () => {
    const unauth = await callRoute('/api/plugins/updates', {
      requireAccessToken: true,
      accessTokenOk: false,
    });
    expect(unauth.handled).toBe(true);
    expect(unauth.res.status).toBe(401);

    const traversal = await callRoute('/api/plugins/..%2Fsecret/changelog');
    expect(traversal.handled).toBe(true);
    expect(traversal.res.status).toBe(400);
  });

  it('serves empty updates with zero network calls when no managed plugins are configured', async () => {
    const res = await callRoute('/api/plugins/updates', {
      config: { plugins: [] } as unknown as Config,
    });
    expect(res.handled).toBe(true);
    expect(res.res.status).toBe(200);
    expect(JSON.parse(res.res.body)).toEqual({ updates: [], notice: null });
  });

  it('serves scoped plugin changelog excerpts and 404 for unknown plugins', async () => {
    const ok = await callRoute('/api/plugins/%40scope%2Fdemo-plugin/changelog?from=1.1.0');
    expect(ok.handled).toBe(true);
    expect(ok.res.status).toBe(200);
    const payload = JSON.parse(ok.res.body) as {
      plugin: string;
      version: string;
      excerpt: string;
    };
    expect(payload.plugin).toBe('@scope/demo-plugin');
    expect(payload.version).toBe('1.3.0');
    expect(payload.excerpt).toContain('Added feature X');
    expect(payload.excerpt).not.toContain('Initial');

    const missing = await callRoute('/api/plugins/nonexistent-plugin/changelog');
    expect(missing.res.status).toBe(404);
  });
});
