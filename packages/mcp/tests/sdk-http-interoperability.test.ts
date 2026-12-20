import { once } from 'node:events';
import { createServer } from 'node:http';
import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { SSEServerTransport } from '@modelcontextprotocol/sdk/server/sse.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { CallToolRequestSchema, ListToolsRequestSchema } from '@modelcontextprotocol/sdk/types.js';
import { expect, it, vi } from 'vitest';
import { MCPClient } from '../src/client.js';

it.each([
  { transport: 'streamable-http', failStartup: false },
  { transport: 'sse', failStartup: false },
  { transport: 'streamable-http', failStartup: true },
  { transport: 'sse', failStartup: true },
] as const)(
  'SDK $transport: paginated discovery and recovery (startup failure: $failStartup)',
  async ({ transport, failStartup }) => {
    const peer = new Server({ name: 'local', version: '1' }, { capabilities: { tools: {} } });
    let revision = 'original';
    const tool = (name: string) => ({ name, inputSchema: { type: 'object' as const } });
    peer.setRequestHandler(ListToolsRequestSchema, async ({ params }) => {
      if (failStartup) throw new Error('Temporary discovery outage');
      if (params?.cursor === 'tail') {
        if (revision === 'partial') throw new Error('Second page unavailable');
        return { tools: [tool('tail')] };
      }
      return { tools: [tool(revision)], nextCursor: 'tail' };
    });
    peer.setRequestHandler(CallToolRequestSchema, async ({ params }, extra) => {
      const progressToken = params._meta?.progressToken;
      if (progressToken !== undefined)
        await extra.sendNotification({
          method: 'notifications/progress',
          params: { progressToken, progress: 1, total: 2 },
        });
      return {
        content: [{ type: 'text', text: 'reply' }],
        isError: params.arguments?.fail === true,
      };
    });
    const http = new StreamableHTTPServerTransport({
      sessionIdGenerator: () => crypto.randomUUID(),
    });
    let sse: SSEServerTransport | undefined;
    const errors: unknown[] = [];
    const listener = createServer((req, res) => {
      const route = async () => {
        if (transport === 'streamable-http') return http.handleRequest(req, res);
        if (req.method === 'GET') {
          sse = new SSEServerTransport('/messages', res);
          return peer.connect(sse);
        }
        if (!sse) throw new Error('Missing SSE stream');
        await sse.handlePostMessage(req, res);
      };
      void route().catch((error) => {
        errors.push(error);
        res.destroy();
      });
    });
    let client: MCPClient | undefined;
    try {
      if (transport === 'streamable-http') await peer.connect(http);
      listener.listen(0, '127.0.0.1');
      await once(listener, 'listening');
      const address = listener.address();
      if (!address || typeof address === 'string') throw new Error('Expected TCP listener');
      client = new MCPClient({
        name: 'sdk',
        requireToolCatalog: true,
        transport,
        url: `http://127.0.0.1:${address.port}/mcp`,
        allowPrivateNetworks: true,
        startupTimeoutMs: 4000,
        requestTimeoutMs: 2000,
      });
      const progress = vi.fn();
      client.addProgressListener(progress);
      if (failStartup) {
        await expect(client.connect()).rejects.toThrow(/tools\/list/);
        expect(client.getState()).toBe('failed');
        return;
      }
      await client.connect();
      expect(client.getServerMetadata()?.protocolVersion).toBe('2025-11-25');
      expect(client.listTools().map((t) => t.name)).toEqual(['original', 'tail']);
      expect((await client.callTool('original', {})).content).toEqual([
        { type: 'text', text: 'reply' },
      ]);
      expect(progress).toHaveBeenCalledWith(
        'sdk',
        expect.objectContaining({ progress: 1, total: 2 }),
      );
      expect((await client.callTool('original', { fail: true })).isError).toBe(true);
      revision = 'partial';
      await expect(client.refreshTools()).rejects.toThrow(/Incomplete/);
      expect(client.listTools().map((t) => t.name)).toEqual(['original', 'tail']);
      revision = 'recovered';
      await client.refreshTools();
      expect(client.listTools().map((t) => t.name)).toEqual(['recovered', 'tail']);
      expect(errors).toEqual([]);
    } finally {
      try {
        await client?.close();
      } finally {
        listener.closeAllConnections();
        await peer.close();
        if (listener.listening)
          await new Promise<void>((resolve) => listener.close(() => resolve()));
      }
    }
  },
  15000,
);
