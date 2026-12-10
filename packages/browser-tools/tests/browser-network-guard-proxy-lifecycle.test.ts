/**
 * Regression tests for BrowserNetworkGuardProxy lifecycle and upgrade timeouts:
 * - F3087: close() during an in-flight start() rejects all start() waiters,
 *   leaves no listening socket, and permits a clean subsequent start().
 * - F3088: forwardUpgrade() honors connectTimeoutMs on unresponsive upstreams
 *   (returning 502) and clears the timeout once upgraded.
 */
import * as http from 'node:http';
import * as net from 'node:net';
import type { Duplex } from 'node:stream';
import { afterEach, describe, expect, it } from 'vitest';
import { BrowserNetworkGuardProxy } from '../src/network-guard-proxy.js';

const closers: Array<() => Promise<void> | void> = [];
afterEach(async () => {
  for (const close of closers.splice(0).reverse()) await close();
});

function getServer(proxy: BrowserNetworkGuardProxy): http.Server {
  return (proxy as unknown as { server: http.Server }).server;
}

describe('BrowserNetworkGuardProxy start()/close() race and upgrade timeout', () => {
  it('rejects in-flight start() waiters and leaves no listener when close() runs mid-start (F3087)', async () => {
    const proxy = new BrowserNetworkGuardProxy({ allowPrivateHosts: true });
    const start1 = proxy.start().then(
      () => 'resolved',
      (error: Error) => `rejected:${error.message}`,
    );
    const start2 = proxy.start().then(
      () => 'resolved',
      (error: Error) => `rejected:${error.message}`,
    );

    await proxy.close();
    const [r1, r2] = await Promise.all([start1, start2]);

    expect(r1).toMatch(/^rejected:/);
    expect(r2).toMatch(/^rejected:/);
    expect(getServer(proxy).listening).toBe(false);

    // Subsequent restart works cleanly.
    const url = await proxy.start();
    closers.push(() => proxy.close());
    expect(url).toMatch(/^http:\/\/127\.0\.0\.1:\d+$/);
    expect(getServer(proxy).listening).toBe(true);
  });

  it('times out unresponsive WebSocket upgrade upstreams with 502 and keeps established tunnels open (F3088)', async () => {
    const proxy = new BrowserNetworkGuardProxy({
      allowPrivateHosts: true,
      connectTimeoutMs: 120,
    });
    const proxyPort = Number(new URL(await proxy.start()).port);
    closers.push(() => proxy.close());

    // 1. Silent upstream times out with 502.
    const silentSockets = new Set<net.Socket>();
    const silent = net.createServer((socket) => {
      silentSockets.add(socket);
      socket.on('error', () => {});
    });
    await new Promise<void>((r) => silent.listen(0, '127.0.0.1', r));
    closers.push(() => {
      for (const s of silentSockets) s.destroy();
      return new Promise<void>((r) => silent.close(() => r()));
    });
    const silentPort = (silent.address() as net.AddressInfo).port;

    const timeoutStatus = await new Promise<string>((resolve) => {
      const client = net.connect({ host: '127.0.0.1', port: proxyPort });
      let data = '';
      const timer = setTimeout(() => {
        client.destroy();
        resolve('HUNG');
      }, 600);
      client.on('error', () => {});
      client.on('data', (chunk) => {
        data += String(chunk);
        if (data.includes('\r\n\r\n')) {
          clearTimeout(timer);
          client.destroy();
          resolve(data.split('\r\n')[0] ?? data);
        }
      });
      client.write(
        `GET http://127.0.0.1:${silentPort}/ws HTTP/1.1\r\nHost: 127.0.0.1:${silentPort}\r\nConnection: Upgrade\r\nUpgrade: websocket\r\nSec-WebSocket-Version: 13\r\nSec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==\r\n\r\n`,
      );
    });
    expect(timeoutStatus).toContain('502');

    // 2. Established upgrade tunnel remains open past connectTimeoutMs.
    const wsSockets = new Set<Duplex>();
    const wsServer = http.createServer((_req, res) => res.end());
    wsServer.on('upgrade', (_req, socket) => {
      wsSockets.add(socket);
      socket.on('error', () => {});
      socket.write(
        'HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n\r\n',
      );
      socket.on('data', (d) => socket.write(d));
    });
    await new Promise<void>((r) => wsServer.listen(0, '127.0.0.1', r));
    closers.push(() => {
      for (const s of wsSockets) s.destroy();
      return new Promise<void>((r) => wsServer.close(() => r()));
    });
    const wsPort = (wsServer.address() as net.AddressInfo).port;

    const echoed = await new Promise<string>((resolve, reject) => {
      const client = net.connect({ host: '127.0.0.1', port: proxyPort });
      let upgraded = false;
      let buf = '';
      client.on('error', reject);
      client.on('data', (chunk) => {
        buf += String(chunk);
        if (!upgraded && buf.includes('\r\n\r\n')) {
          upgraded = true;
          buf = '';
          setTimeout(() => client.write('PING_AFTER_IDLE'), 200);
        } else if (upgraded && buf.includes('PING_AFTER_IDLE')) {
          client.destroy();
          resolve(buf);
        }
      });
      client.write(
        `GET http://127.0.0.1:${wsPort}/ws HTTP/1.1\r\nHost: 127.0.0.1:${wsPort}\r\nConnection: Upgrade\r\nUpgrade: websocket\r\nSec-WebSocket-Version: 13\r\nSec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==\r\n\r\n`,
      );
    });
    expect(echoed).toContain('PING_AFTER_IDLE');
  });
});
