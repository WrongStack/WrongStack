import * as http from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { guardedFetch } from '../src/_fetch-guard.js';

let server: http.Server;
let origin: string;
beforeAll(async () => {
  server = http.createServer((request, response) => {
    if (request.url === '/moved') response.writeHead(302, { location: '/own' });
    if (request.url === '/own') response.setHeader('x-wrongstack-server', 'webui');
    response.end('page');
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(() => new Promise<void>((resolve) => server.close(() => resolve())));

const get = (path: string) =>
  guardedFetch(
    `${origin}${path}`,
    3,
    AbortSignal.timeout(5_000),
    {},
    {
      allowedPrivateOrigins: ['loopback', origin],
    },
  );

it("refuses WrongStack's own interface, directly and after a redirect", async () => {
  await expect(get('/own')).rejects.toThrow("WrongStack's own interface");
  await expect(get('/moved')).rejects.toThrow("WrongStack's own interface");
});

it('still reads another local server', async () => {
  expect(await (await get('/')).text()).toBe('page');
});
