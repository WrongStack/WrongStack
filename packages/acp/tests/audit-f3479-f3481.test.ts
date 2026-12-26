import { describe, expect, it } from 'vitest';
import { WrongStackACPServer } from '../src/agent/wrongstack-acp-agent.js';
import { WebSocketClientTransport } from '../src/client/websocket-transport.js';

describe('Round 8 acp audit regressions (F3479, F3481)', () => {
  it('requires Bearer scheme on Authorization header for HTTP transport (F3479)', async () => {
    const server = new WrongStackACPServer({
      transport: 0,
      host: '127.0.0.1',
      authToken: 'secret-token-123',
    });
    await server.start();
    try {
      const httpServer = (
        server as unknown as { httpServer?: { address: () => { port: number } | null } }
      ).httpServer;
      const port = httpServer?.address()?.port;
      expect(port).toBeTruthy();
      const body = JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize', params: {} });

      const noAuth = await fetch(`http://127.0.0.1:${port}/acp`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body,
      });
      expect(noAuth.status).toBe(401);

      const rawToken = await fetch(`http://127.0.0.1:${port}/acp`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: 'secret-token-123' },
        body,
      });
      expect(rawToken.status).toBe(401);

      const bearer = await fetch(`http://127.0.0.1:${port}/acp`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer secret-token-123',
        },
        body,
      });
      expect(bearer.status).toBe(200);
    } finally {
      await server.stop?.();
    }
  });

  it('ignores null, primitive, and array JSON frames in WebSocketClientTransport.onData (F3481)', () => {
    const t = new WebSocketClientTransport({ url: 'ws://127.0.0.1:1' });
    const received: unknown[] = [];
    t.onMessage((m) => received.push(m));
    const onData = (t as unknown as { onData: (d: string) => void }).onData.bind(t);

    onData(JSON.stringify({ jsonrpc: '2.0', id: 1, result: {} }));
    onData('null');
    onData('42');
    onData('"hello"');
    onData('[]');
    onData('{"jsonrpc":"2.0","id":2,"result":{}}\nnull\n42\n[]');

    expect(received).toHaveLength(2);
  });
});
