import { createServer } from 'node:http';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  type ClientHttpConnectionHost,
  connectStreamableHTTP,
} from '../src/client-http-connection.js';
import type { MCPClientInternals } from '../src/client-internals.js';
import { closeClient } from '../src/client-lifecycle.js';
import { ServerRequestResponder } from '../src/elicitation.js';

describe('MCP HTTP transport close/connect ownership', () => {
  let url = '';
  let holdToolsList = false;
  let toolsListEntered: (() => void) | undefined;
  let toolsListRelease: (() => void) | undefined;
  const server = createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on('data', (c: Buffer) => chunks.push(c));
    req.on('end', () => {
      const body = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
      if (body.method === 'initialize') {
        res.writeHead(200, { 'Content-Type': 'application/json', 'mcp-session-id': 'sess-1' });
        res.end(
          JSON.stringify({
            jsonrpc: '2.0',
            id: body.id,
            result: {
              protocolVersion: '2024-11-05',
              capabilities: { tools: {} },
              serverInfo: { name: 'test-http', version: '1.0.0' },
            },
          }),
        );
        return;
      }
      if (body.method === 'notifications/initialized') {
        res.writeHead(202);
        res.end();
        return;
      }
      if (body.method === 'tools/list') {
        const send = () => {
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(
            JSON.stringify({
              jsonrpc: '2.0',
              id: body.id,
              result: {
                tools: [{ name: 'ping', inputSchema: { type: 'object', properties: {} } }],
              },
            }),
          );
        };
        if (holdToolsList) {
          toolsListEntered?.();
          new Promise<void>((r) => {
            toolsListRelease = r;
          }).then(send);
          return;
        }
        send();
        return;
      }
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ jsonrpc: '2.0', id: body.id ?? null, result: {} }));
    });
  });

  beforeAll(async () => {
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
    const addr = server.address();
    if (!addr || typeof addr === 'string') throw new Error('expected tcp address');
    url = `http://127.0.0.1:${addr.port}/mcp`;
  });

  afterAll(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });

  function makeHost(): ClientHttpConnectionHost & MCPClientInternals {
    return {
      opts: {
        name: 'http-srv',
        transport: 'streamable-http',
        url,
        protocolMode: 'legacy',
        allowPrivateNetworks: true,
      },
      state: 'connecting',
      sseTransport: undefined,
      httpTransport: undefined,
      child: undefined,
      disconnectListeners: new Set(),
      toolsChangedListeners: new Set(),
      _tools: [],
      _toolsCache: undefined,
      toolCatalogVersion: 1,
      toolCatalogRevision: 0,
      _serverMetadata: undefined,
      serverRequests: new ServerRequestResponder(),
      failPending: () => {},
      emitCapabilityChanged: () => {},
      emitResourceUpdated: () => {},
      emitProgress: () => {},
      emitLogMessage: () => {},
    } as unknown as ClientHttpConnectionHost & MCPClientInternals;
  }

  it('clears httpTransport on closeClient and keeps state disconnected when closed mid-connect', async () => {
    holdToolsList = false;
    const host = makeHost();
    await connectStreamableHTTP(host);
    expect(host.state).toBe('connected');
    expect(host.httpTransport).toBeDefined();

    await closeClient(host);
    expect(host.httpTransport).toBeUndefined();
    expect(host.state).toBe('disconnected');

    holdToolsList = true;
    const entered = new Promise<void>((r) => {
      toolsListEntered = r;
    });
    const racingHost = makeHost();
    const connectP = connectStreamableHTTP(racingHost).then(
      () => 'resolved',
      () => 'rejected',
    );
    await entered;
    const closeP = closeClient(racingHost);
    toolsListRelease?.();
    const [outcome] = await Promise.all([connectP, closeP]);

    expect(outcome).toBe('rejected');
    expect(racingHost.state).toBe('disconnected');
    expect(racingHost.httpTransport).toBeUndefined();
  });
});
