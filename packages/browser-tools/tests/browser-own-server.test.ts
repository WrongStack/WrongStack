import * as http from 'node:http';
import * as net from 'node:net';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { BrowserNetworkGuardProxy } from '../src/network-guard-proxy.js';

/**
 * A local WebUI asks no token from this computer. With `/browser allow
 * loopback` the agent could open it and approve its own work there.
 */
let server: http.Server;
let proxy: BrowserNetworkGuardProxy;
let proxyPort: number;
let authority: string;
let ownInterface: boolean;
let received: string[];

beforeEach(async () => {
  ownInterface = true;
  received = [];
  server = http.createServer((request, response) => {
    received.push(request.method ?? '');
    if (ownInterface) response.setHeader('x-wrongstack-server', 'webui');
    response.end('secret page');
  });
  server.on('upgrade', (_request, socket) => {
    received.push('upgrade');
    socket.end('HTTP/1.1 101 Switching Protocols\r\n\r\n');
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  authority = `127.0.0.1:${(server.address() as net.AddressInfo).port}`;
  proxy = new BrowserNetworkGuardProxy({
    allowedPrivateOrigins: ['loopback', `http://${authority}`],
  });
  proxyPort = Number(new URL(await proxy.start()).port);
});

afterEach(async () => {
  await proxy.close();
  server.closeAllConnections();
  await new Promise<void>((resolve) => server.close(() => resolve()));
});

/** Sends one raw request head as a browser does and returns the whole answer. */
function send(line: string, ...headers: string[]): Promise<string> {
  return new Promise((resolve, reject) => {
    const head = [`${line} HTTP/1.1`, `Host: ${authority}`, ...headers].join('\r\n');
    const socket = net.connect(proxyPort, '127.0.0.1', () => socket.write(`${head}\r\n\r\n`));
    let answer = '';
    // A tunnel that opens stays open: the first bytes are the answer.
    socket.on('data', (chunk) => {
      answer += String(chunk);
      setTimeout(() => socket.destroy(), 100);
    });
    socket.on('error', reject);
    socket.on('close', () => resolve(answer));
  });
}
const get = () => send(`GET http://${authority}/`);
const tunnel = () => send(`CONNECT ${authority}`);
const upgrade = () =>
  send(`GET http://${authority}/ws`, 'Connection: Upgrade', 'Upgrade: websocket');

it('does not show the interface, whatever is allowed', async () => {
  const answer = await get();
  expect(answer).toContain(' 403 ');
  expect(answer).toContain("WrongStack's own interface");
  expect(answer).not.toContain('secret page');
});

it('opens no socket and sends no change to it afterwards', async () => {
  await get();
  received = [];
  expect(await tunnel()).toContain(' 403 ');
  expect(await upgrade()).toContain(' 403 ');
  expect(await send(`POST http://${authority}/api/x`, 'Content-Length: 0')).toContain(' 403 ');
  expect(received).toEqual([]);
});

it('leaves other local servers alone, also on a port that WrongStack used before', async () => {
  await get();
  ownInterface = false;
  expect(await get()).toContain('secret page');
  expect(await tunnel()).toContain(' 200 ');
  expect(await upgrade()).toContain(' 101 ');
  expect(await send(`POST http://${authority}/api/x`, 'Content-Length: 0')).toContain(' 200 ');
});
