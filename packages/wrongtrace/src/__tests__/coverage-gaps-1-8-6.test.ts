import { EventEmitter } from 'node:events';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { _connectSocket, createIpcTransport } from '../adapters/ipc.js';
import { createMcpTransport } from '../adapters/mcp.js';
import { getRecentActivity } from '../agent-helpers.js';
import { createWrongTraceClient } from '../client.js';
import { clampTimerMs, MAX_TIMER_MS } from '../constants.js';
import { defaultSocketPath, discover } from '../discovery.js';

describe('clampTimerMs', () => {
  it('clamps finite values, maps +Infinity to the timer ceiling and falls back otherwise', () => {
    expect(clampTimerMs(250, 9)).toBe(250);
    expect(clampTimerMs(-5, 9)).toBe(0);
    expect(clampTimerMs(MAX_TIMER_MS + 1, 9)).toBe(MAX_TIMER_MS);
    expect(clampTimerMs(Number.POSITIVE_INFINITY, 9)).toBe(MAX_TIMER_MS);
    expect(clampTimerMs(Number.NEGATIVE_INFINITY, 9)).toBe(9);
    expect(clampTimerMs(Number.NaN, 9)).toBe(9);
  });
});

describe('defaultSocketPath', () => {
  const saved = { HOME: process.env['HOME'], USERPROFILE: process.env['USERPROFILE'] };
  afterEach(() => {
    for (const [k, v] of Object.entries(saved)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  });

  it('falls back to /tmp when neither HOME nor USERPROFILE is set', () => {
    delete process.env['HOME'];
    delete process.env['USERPROFILE'];
    expect(defaultSocketPath(undefined, 'linux')).toBe('/tmp/wrongtrace.sock');
  });
});

describe('discover', () => {
  it('works with no options at all', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('offline'));
    try {
      expect((await discover()).available).toBe(false);
      expect(fetchSpy).toHaveBeenCalled();
    } finally {
      fetchSpy.mockRestore();
    }
  });
});

describe('getRecentActivity tie ordering', () => {
  it('orders undated events and same-instant events by label, descending', async () => {
    const filePath = 'src/tie.ts';
    const times = ['b-undated', 'd-undated', 'a-undated', 'c-undated'];
    const fetchImpl = (async (input: string | URL | Request) => {
      const { pathname } = new URL(String(input));
      if (pathname === '/api/health') return Response.json({ status: 'ok', socket_path: '' });
      if (pathname === '/api/metrics/friction') {
        return Response.json({
          edges: [],
          recent_collisions: times.map((overwriter_time) => ({
            file_path: filePath,
            overwriter_time,
          })),
        });
      }
      if (pathname === '/api/events/recent') {
        return Response.json([
          { event_id: 'x', file_path: filePath, event_time: '2026-10-09T08:00:00Z' },
          { event_id: 'y', file_path: filePath, event_time: '2026-10-09T10:00:00+02:00' },
        ]);
      }
      return new Response(null, { status: 404 });
    }) as typeof fetch;
    const client = await createWrongTraceClient({
      baseUrl: 'http://127.0.0.1:1',
      socketPath: '',
      fetchImpl,
    });
    const at = (await getRecentActivity(client, filePath, 10)).map((e) => e.at);
    expect(at).toEqual([
      '2026-10-09T10:00:00+02:00',
      '2026-10-09T08:00:00Z',
      'd-undated',
      'c-undated',
      'b-undated',
      'a-undated',
    ]);
  });
});

describe('IPC envelope filtering', () => {
  it('skips a JSON line that is not an object envelope', async () => {
    const origConnect = _connectSocket.connect;
    _connectSocket.connect = (() => {
      const sock = new EventEmitter() as EventEmitter & Record<string, unknown>;
      sock['destroy'] = vi.fn();
      sock['write'] = vi.fn((data: string) => {
        const { id } = JSON.parse(data) as { id: number };
        setTimeout(() => {
          sock.emit(
            'data',
            Buffer.from(
              `null\n[1]\n${JSON.stringify({ jsonrpc: '2.0', id, result: { ok: true } })}\n`,
            ),
          );
        }, 2);
      });
      sock[Symbol.asyncIterator as unknown as string] = async function* () {
        while (true) yield await new Promise((res) => sock.once('data', res));
      };
      setTimeout(() => sock.emit('connect'), 2);
      return sock;
    }) as unknown as typeof _connectSocket.connect;
    try {
      const res = await createIpcTransport('fake.pipe').call('test', {});
      expect(res.result).toEqual({ ok: true });
    } finally {
      _connectSocket.connect = origConnect;
    }
  });
});

describe('MCP tool bag', () => {
  it('returns null for an own tool key whose handler is missing', async () => {
    const transport = createMcpTransport({ lock_file: undefined } as never);
    expect(transport.isWired).toBe(false);
    expect(await transport.invoke('lock_file', {})).toBeNull();
  });
});
