import { afterEach, describe, expect, it } from 'vitest';
import { MCPRegistry } from '../src/registry.js';
import { SSETransport } from '../src/transport-sse.js';
import { StreamableHTTPTransport } from '../src/transport-streamable.js';

const origFetch = globalThis.fetch;

afterEach(() => {
  globalThis.fetch = origFetch;
});

function makeTrackedResponse(status: number, statusText: string) {
  let cancelled = false;
  const body = new ReadableStream<Uint8Array>({
    start() {},
    cancel() {
      cancelled = true;
    },
  });
  return {
    response: new Response(body, { status, statusText }),
    wasCancelled: () => cancelled,
  };
}

describe('Round 5 MCP audit regressions (F3437, F3438)', () => {
  it('clears reconnectTimer and closes slot.client in MCPRegistry.forget() (F3437)', () => {
    const registry = new MCPRegistry({} as never);
    const servers = (registry as unknown as { servers: Map<string, Record<string, unknown>> })
      .servers;

    let closed = false;
    const timer = setTimeout(() => {}, 5000);
    servers.set('demo', {
      cfg: { name: 'demo', transport: 'stdio', command: 'echo' },
      state: 'connected',
      reconnectTimer: timer,
      client: {
        close: async () => {
          closed = true;
        },
      },
      toolNames: [],
    });

    registry.forget('demo');
    const timerActive = (timer as unknown as { _destroyed?: boolean })._destroyed === false;
    clearTimeout(timer);

    expect(closed).toBe(true);
    expect(timerActive).toBe(false);
    expect(servers.has('demo')).toBe(false);
  });

  it('cancels non-OK response bodies in SSETransport and StreamableHTTPTransport (F3438)', async () => {
    const sseTracked = makeTrackedResponse(503, 'Service Unavailable');
    globalThis.fetch = (async () => sseTracked.response) as typeof globalThis.fetch;
    const sse = new SSETransport({
      name: 'audit-f3438-sse',
      url: 'https://example.test/sse',
    });
    await sse.connect().catch(() => undefined);
    await sse.close();
    expect(sseTracked.wasCancelled()).toBe(true);

    const initTracked = makeTrackedResponse(503, 'Service Unavailable');
    globalThis.fetch = (async () => initTracked.response) as typeof globalThis.fetch;
    const httpInit = new StreamableHTTPTransport({
      name: 'audit-f3438-init',
      url: 'https://example.test/mcp',
      protocolMode: 'legacy',
    });
    await httpInit.connect().catch(() => undefined);
    await httpInit.close();
    expect(initTracked.wasCancelled()).toBe(true);

    const postTracked = makeTrackedResponse(500, 'Internal Server Error');
    globalThis.fetch = (async () => postTracked.response) as typeof globalThis.fetch;
    const httpPost = new StreamableHTTPTransport({
      name: 'audit-f3438-post',
      url: 'https://example.test/mcp',
      protocolMode: 'legacy',
    });
    await httpPost.request('tools/list', {}).catch(() => undefined);
    await httpPost.close();
    expect(postTracked.wasCancelled()).toBe(true);
  });
});
