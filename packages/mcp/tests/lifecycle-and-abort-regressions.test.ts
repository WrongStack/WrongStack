import { afterEach, describe, expect, it, vi } from 'vitest';
import { MCPClient } from '../src/client.js';
import { MCPUnsupportedProtocolVersionError } from '../src/constants.js';
import { MCPRegistry } from '../src/registry.js';
import { attemptConnectSlot } from '../src/registry-connect-loop.js';
import { StreamableHTTPTransport } from '../src/transport-streamable.js';

function deferred<T>() {
  let resolve!: (v: T) => void;
  const promise = new Promise<T>((res) => {
    resolve = res;
  });
  return { promise, resolve };
}

describe('mcp lifecycle, pre-abort, and stale-start regressions', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('F33: closes prior slot client and detaches listeners on terminal reconnect failure', async () => {
    vi.spyOn(MCPClient.prototype, 'connect').mockRejectedValue(
      new MCPUnsupportedProtocolVersionError('srv', '1999-01-01', '2024-11-05'),
    );

    const priorClient = {
      close: vi.fn(async () => {}),
      removeExitListener: vi.fn(),
      removeDisconnectListener: vi.fn(),
      removeToolsChangedListener: vi.fn(),
      listTools: () => [],
    };
    const removeCatalogListeners = vi.fn();
    const slot = {
      cfg: {
        name: 'srv',
        transport: 'streamable-http',
        url: 'http://127.0.0.1:9999/mcp',
        enabled: true,
      },
      state: 'disconnected',
      client: priorClient,
      onDisconnect: vi.fn(),
      toolNames: [],
      lazyTools: [],
      attempts: 0,
      reconnectPending: false,
      reconnectCycles: 0,
      startupGeneration: 1,
      lazy: false,
      lastUsed: Date.now(),
      registeredLazy: false,
      operations: { active: 0, waiters: [] },
    };
    const ctx = {
      servers: new Map([['srv', slot]]),
      events: { emit: vi.fn() },
      toolRegistry: { register: vi.fn(), unregister: vi.fn() },
      log: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() },
      recordFailure: vi.fn(),
      onChildExit: vi.fn(),
      onToolsChanged: vi.fn(),
      onTransportDisconnect: vi.fn(),
      attachCatalogListeners: vi.fn(),
      removeCatalogListeners,
      scheduleReconnect: vi.fn(),
      registerClientTools: vi.fn(),
      persistManifest: vi.fn(),
      refreshSlotToolRegistry: vi.fn(),
      clientOptions: {},
    };

    await attemptConnectSlot(ctx as never, slot as never);

    expect(slot.state).toBe('failed');
    expect(slot.client).toBeUndefined();
    expect(slot.onDisconnect).toBeUndefined();
    expect(priorClient.close).toHaveBeenCalledTimes(1);
    expect(priorClient.removeExitListener).toHaveBeenCalledTimes(1);
    expect(priorClient.removeDisconnectListener).toHaveBeenCalledTimes(1);
    expect(priorClient.removeToolsChangedListener).toHaveBeenCalledTimes(1);
    expect(removeCatalogListeners).toHaveBeenCalledWith(priorClient);
  });

  it('F34: pre-aborted callTool on StreamableHTTPTransport does not POST notifications/cancelled', async () => {
    const postedMethods: string[] = [];
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (_input, init) => {
      const body = init?.body ? JSON.parse(String(init.body)) : {};
      if (body.method) postedMethods.push(body.method);
      if (body.method === 'initialize') {
        return new Response(
          JSON.stringify({
            jsonrpc: '2.0',
            id: body.id,
            result: {
              protocolVersion: '2024-11-05',
              capabilities: {},
              serverInfo: { name: 'fake', version: '1.0.0' },
            },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (body.method === 'notifications/initialized') return new Response(null, { status: 202 });
      return new Response(JSON.stringify({ jsonrpc: '2.0', id: body.id, result: { tools: [] } }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    });

    const transport = new StreamableHTTPTransport({
      name: 'test-http',
      url: 'http://127.0.0.1:9999/mcp',
      protocolMode: 'legacy',
    });
    try {
      await transport.connect();
      postedMethods.length = 0;

      await expect(
        transport.callTool('echo', {}, { signal: AbortSignal.abort() }),
      ).rejects.toMatchObject({ name: 'AbortError' });
      for (let i = 0; i < 6; i++) await Promise.resolve();
      expect(postedMethods).toEqual([]);
    } finally {
      await transport.close();
    }
  });

  it('F35: superseded start({ activate: true }) does not activate or expose a replacement slot', async () => {
    let gate: ReturnType<typeof deferred<void>> | null = deferred<void>();
    const firstGate = gate;
    vi.spyOn(MCPClient.prototype, 'connect').mockImplementation(async () => {
      if (gate) {
        const g = gate;
        gate = null;
        await g.promise;
      }
    });
    vi.spyOn(MCPClient.prototype, 'listTools').mockReturnValue([
      { name: 't1', description: 'tool 1', inputSchema: { type: 'object', properties: {} } },
    ] as never);
    vi.spyOn(MCPClient.prototype, 'close').mockResolvedValue();

    const exposed: string[][] = [];
    const tools = new Map<string, unknown>();
    const toolRegistry = {
      register: (t: { name: string }) => tools.set(t.name, t),
      unregister: (n: string) => tools.delete(n),
      get: (n: string) => tools.get(n),
      list: () => [...tools.values()],
      exposeToProvider: (names: string[]) => exposed.push([...names]),
    };
    const reg = new MCPRegistry({
      toolRegistry: toolRegistry as never,
      events: { emit: vi.fn(), on: vi.fn(() => () => {}) } as never,
      log: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() } as never,
      lazyMode: true,
      idleTimeoutMs: 0,
    });

    try {
      const p1 = reg.start(
        {
          name: 'srv',
          transport: 'streamable-http',
          url: 'http://127.0.0.1:9998/mcp',
          enabled: true,
          lazy: false,
        } as never,
        { activate: true, exposeToProvider: true },
      );
      for (let i = 0; i < 6; i++) await Promise.resolve();

      await reg.stop('srv');
      reg.forget('srv');
      await reg.start({
        name: 'srv',
        transport: 'streamable-http',
        url: 'http://127.0.0.1:9999/mcp',
        enabled: true,
      } as never);

      firstGate.resolve();
      await p1;

      expect(reg.isActivated('srv')).toBe(false);
      expect(exposed).toEqual([]);
    } finally {
      await reg.stopAll();
    }
  });
});
