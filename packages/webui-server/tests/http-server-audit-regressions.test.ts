import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { handleApiRoutes } from '../src/server/http-server/api-router.js';
import { handleMemorySearch } from '../src/server/http-server/memory-search-handler.js';
import { handleStaticFileRequest } from '../src/server/http-server/static-file-handler.js';

describe('webui-server http-server audit regressions', () => {
  it('F36: GET /api/memory/search filters out session-scoped and non-visible memories', async () => {
    const memories = [
      {
        id: 'm-sess',
        scope: 'session',
        ownerSessionId: undefined,
        status: 'active',
        text: 'secret',
        kind: 'note',
        tags: [],
      },
      { id: 'm-del', scope: 'project', status: 'deleted', text: 'secret', kind: 'note', tags: [] },
      { id: 'm-proj', scope: 'project', status: 'active', text: 'secret', kind: 'note', tags: [] },
    ];
    const sageSurface = {
      searchSage: async () => memories,
      searchSageWithBreakdown: async () =>
        memories.map((memory) => ({
          memory,
          lexicalScore: 0.9,
          vectorScore: null,
          finalScore: 0.9,
          source: 'lexical' as const,
        })),
    };
    const port = { getCapability: () => sageSurface } as never;

    for (const qs of ['?q=secret', '?q=secret&explain=1']) {
      let status = 0;
      let body = '';
      const res = {
        writeHead(code: number) {
          status = code;
        },
        end(chunk?: string) {
          if (chunk) body += chunk;
        },
      } as never;
      await handleMemorySearch(res, new URL(`http://127.0.0.1/api/memory/search${qs}`), () => port);
      expect(status).toBe(200);
      const parsed = JSON.parse(body);
      expect(parsed.hits.map((h: { id: string }) => h.id)).toEqual(['m-proj']);
    }
  });

  it('F37: double invalid percent-encoded params on suggestion decision write 400 only once', async () => {
    let writeHeadCount = 0;
    let headersSent = false;
    const res = {
      get headersSent() {
        return headersSent;
      },
      writeHead() {
        writeHeadCount++;
        if (headersSent) {
          const err = new Error('Cannot set headers after they are sent') as NodeJS.ErrnoException;
          err.code = 'ERR_HTTP_HEADERS_SENT';
          throw err;
        }
        headersSent = true;
      },
      end() {},
    } as never;

    const handled = await handleApiRoutes(
      { method: 'POST' } as never,
      res,
      new URL('http://127.0.0.1/api/requirement-intakes/%ZZ/suggestions/%ZZ/accept'),
      {} as never,
      false,
      true,
      async () => ({}) as never,
    );
    expect(handled).toBe(true);
    expect(writeHeadCount).toBe(1);
  });

  it('F38: directory path inside distDir rejects with ENOENT without mutating response headers', async () => {
    const distDir = mkdtempSync(join(tmpdir(), 'ws-webui-f38-'));
    mkdirSync(join(distDir, 'assets'));
    writeFileSync(join(distDir, 'index.html'), '<html></html>', 'utf8');
    const headers = new Map<string, string>();
    const res = {
      setHeader(k: string, v: string) {
        headers.set(k.toLowerCase(), v);
      },
      writeHead() {},
      end() {},
    } as never;

    try {
      await expect(
        handleStaticFileRequest(
          {} as never,
          res,
          distDir,
          new URL('http://127.0.0.1/assets'),
          { host: '127.0.0.1' },
          3456,
          false,
        ),
      ).rejects.toMatchObject({ code: 'ENOENT' });
      expect(headers.size).toBe(0);
    } finally {
      rmSync(distDir, { recursive: true, force: true });
    }
  });
});
