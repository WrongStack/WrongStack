import { createServer, type Server } from 'node:http';
import { brotliCompressSync, deflateSync, gzipSync } from 'node:zlib';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { requestWithRetry } from '../src/registry/http-fetch.js';

const doc = JSON.stringify({ listed: true, name: 'çğ🚀', pad: 'x'.repeat(50_000) });
const replies: Record<string, { encoding: string; body: Buffer; status?: number }> = {
  '/gzip': { encoding: 'gzip', body: gzipSync(doc) },
  '/deflate': { encoding: 'deflate', body: deflateSync(doc) },
  '/br': { encoding: 'br', body: brotliCompressSync(doc) },
  '/corrupt': { encoding: 'gzip', body: Buffer.from('not gzip') },
  '/unchanged': { encoding: 'gzip', body: Buffer.alloc(0), status: 304 },
};
let server: Server;
let port = 0;
beforeAll(async () => {
  server = createServer((request, response) => {
    const reply = replies[request.url ?? '']!;
    response.writeHead(reply.status ?? 200, { 'content-encoding': reply.encoding });
    response.end(reply.body);
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  port = (server.address() as { port: number }).port;
});
afterAll(() => {
  server.closeAllConnections();
  server.close();
});
const get = (path: string, maxBodyBytes?: number) =>
  requestWithRetry({ hostname: '127.0.0.1', port, path, maxAttempts: 1, maxBodyBytes });

// api.nuget.org's registration5-gz-semver2 answers in gzip without being asked.
describe('registry responses with a Content-Encoding', () => {
  it.each(['/gzip', '/deflate', '/br'])('decodes %s', async (path) => {
    expect((await get(path)).body).toBe(doc);
  });

  it('rejects a corrupt body and accepts a 304 that has none', async () => {
    await expect(get('/corrupt')).rejects.toThrow();
    expect(await get('/unchanged')).toMatchObject({ statusCode: 304, body: '' });
  });

  it('applies the body cap to the decoded size', async () => {
    await expect(get('/gzip', 10_000)).rejects.toThrow('exceeded');
  });
});
