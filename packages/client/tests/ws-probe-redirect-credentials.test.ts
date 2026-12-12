import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { describe, expect, it } from 'vitest';
import { WrongStackClient } from '../src/index.js';

describe('WebSocket handshakeFailure probe redirect credential guard (F3151)', () => {
  it('does not follow redirects or leak X-WS-Token to another origin when /ws-auth redirects', async () => {
    let leakedToken: string | undefined;
    let receiverHits = 0;

    const receiver = createServer((req, res) => {
      receiverHits += 1;
      leakedToken =
        typeof req.headers['x-ws-token'] === 'string' ? req.headers['x-ws-token'] : undefined;
      res.writeHead(401);
      res.end();
    });
    await new Promise<void>((resolve) => receiver.listen(0, '127.0.0.1', resolve));
    const receiverPort = (receiver.address() as AddressInfo).port;

    const origin = createServer((req, res) => {
      if (req.url === '/ws-auth') {
        res.writeHead(307, { Location: `http://127.0.0.1:${receiverPort}/capture` });
        res.end();
        return;
      }
      res.writeHead(503);
      res.end();
    });
    origin.on('upgrade', (_req, socket) => {
      socket.write('HTTP/1.1 503 Service Unavailable\r\n\r\n');
      socket.destroy();
    });
    await new Promise<void>((resolve) => origin.listen(0, '127.0.0.1', resolve));
    const originPort = (origin.address() as AddressInfo).port;

    try {
      let caught: { kind?: string } | undefined;
      try {
        await WrongStackClient.connect({
          url: `http://127.0.0.1:${originPort}`,
          token: 'super-secret-ws-token',
          reconnect: false,
          connectTimeoutMs: 2000,
        });
      } catch (err) {
        caught = err as { kind?: string };
      }
      expect(caught?.kind).toBe('connection');
      expect(receiverHits).toBe(0);
      expect(leakedToken).toBeUndefined();
    } finally {
      origin.close();
      receiver.close();
    }
  });
});
