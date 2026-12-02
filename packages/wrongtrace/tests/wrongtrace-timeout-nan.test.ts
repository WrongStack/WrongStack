import { EventEmitter } from 'node:events';
import { describe, expect, it } from 'vitest';
import { _connectSocket, createIpcTransport } from '../src/adapters/ipc.js';
import { createMcpTransport } from '../src/adapters/mcp.js';
import { DEFAULT_TRANSPORT_TIMEOUT_MS } from '../src/constants.js';
import { discover } from '../src/discovery.js';

describe('discover non-finite timeoutMs guard', () => {
  it('falls back to 1000ms default when timeoutMs is NaN', async () => {
    let seenMs: number | undefined;
    const origSetTimeout = globalThis.setTimeout;
    (globalThis as { setTimeout: typeof setTimeout }).setTimeout = ((
      fn: TimerHandler,
      ms?: number,
      ...args: unknown[]
    ) => {
      seenMs = ms;
      return origSetTimeout(fn, ms, ...args);
    }) as typeof setTimeout;
    try {
      await discover({
        timeoutMs: Number.NaN,
        fetchImpl: (async () =>
          new Response(JSON.stringify({ ok: true }), { status: 200 })) as unknown as typeof fetch,
      });
    } finally {
      globalThis.setTimeout = origSetTimeout;
    }
    expect(seenMs).toBe(1000);
  });

  it('falls back to defaults when MCP or IPC timeouts are NaN', async () => {
    const captured: number[] = [];
    const origSetTimeout = globalThis.setTimeout;
    const origConnect = _connectSocket.connect;
    (globalThis as { setTimeout: typeof setTimeout }).setTimeout = ((
      fn: TimerHandler,
      ms?: number,
      ...args: unknown[]
    ) => {
      captured.push(ms ?? -1);
      return origSetTimeout(fn, ms, ...args);
    }) as typeof setTimeout;
    _connectSocket.connect = (() => {
      const sock = new EventEmitter() as unknown as ReturnType<typeof origConnect>;
      (sock as unknown as { write: () => void }).write = () => {};
      (sock as unknown as { destroy: () => void }).destroy = () => {};
      (sock as unknown as Record<symbol, unknown>)[Symbol.asyncIterator] = async function* () {
        yield Buffer.from('{"jsonrpc":"2.0","id":1,"result":{"ok":true}}\n');
      };
      queueMicrotask(() => sock.emit('connect'));
      return sock;
    }) as typeof origConnect;
    try {
      const mcp = createMcpTransport({ get_atlas: async () => ({ ok: true }) }, Number.NaN);
      await mcp.invoke('get_atlas', {});
      const ipc = createIpcTransport('\\\\.\\pipe\\test-nan', {
        connectTimeoutMs: Number.NaN,
        readTimeoutMs: Number.NaN,
      });
      await ipc.call('telemetry/file_health', {});
    } finally {
      _connectSocket.connect = origConnect;
      globalThis.setTimeout = origSetTimeout;
    }
    expect(captured).toEqual([DEFAULT_TRANSPORT_TIMEOUT_MS, 2000, 5000]);
  });
});
