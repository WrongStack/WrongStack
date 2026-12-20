import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { handleMcpDiscover, handleMcpSleep, handleMcpWake } from '@wrongstack/webui-server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

let tmp: string;
let configPath: string;

beforeEach(async () => {
  tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'mcp-h-'));
  configPath = path.join(tmp, 'config.json');
  await fs.writeFile(configPath, JSON.stringify({ version: 1 }));
});

afterEach(async () => {
  await fs.rm(tmp, { recursive: true, force: true });
});

/** Fake OPEN WebSocket that records every JSON message it's sent. */
function fakeWs() {
  const sent: Array<{ type: string; payload?: unknown }> = [];
  return {
    readyState: 1, // WebSocket.OPEN
    send: (data: string) => sent.push(JSON.parse(data)),
    sent,
  };
}

function makeRegistry(overrides: Record<string, unknown> = {}) {
  return {
    ensureConnected: vi.fn().mockResolvedValue({ refreshTools: vi.fn() }),
    start: vi.fn().mockResolvedValue(undefined),
    stop: vi.fn().mockResolvedValue(undefined),
    restart: vi.fn().mockResolvedValue(undefined),
    list: vi.fn().mockReturnValue([]),
    ...overrides,
  } as never;
}

const msg = (type: string, payload?: unknown) => ({ type, payload }) as never;
const types = (ws: ReturnType<typeof fakeWs>) => ws.sent.map((m) => m.type);
const result = (ws: ReturnType<typeof fakeWs>) =>
  ws.sent.find((m) => m.type === 'mcp.operation_result')?.payload as {
    success: boolean;
    message: string;
  };

async function readServers() {
  const raw = JSON.parse(await fs.readFile(configPath, 'utf8'));
  return raw.mcpServers ?? {};
}

async function seed(servers: Record<string, unknown>) {
  await fs.writeFile(configPath, JSON.stringify({ version: 1, mcpServers: servers }));
}

// ── mcp.add ───────────────────────────────────────────────────────────────────

describe('mcp.wake / mcp.sleep / mcp.discover (server card buttons)', () => {
  beforeEach(async () => {
    await seed({ github: { name: 'github', transport: 'stdio', command: 'npx', enabled: true } });
  });

  it('wake does not restart an active server or manufacture a connection event', async () => {
    const ws = fakeWs();
    const registry = makeRegistry({
      list: () => [{ name: 'github', state: 'connected', toolCount: 0, tools: [] }],
    });
    await handleMcpWake(ws as never, msg('mcp.wake', { name: 'github' }), configPath, registry);
    expect(types(ws)).toEqual(['mcp.server.waking', 'mcp.list', 'mcp.operation_result']);
    expect((registry as { restart: unknown }).restart).not.toHaveBeenCalled();
    expect(result(ws).success).toBe(true);
  });

  it('sleep stops the process but KEEPS enabled:true in config', async () => {
    const ws = fakeWs();
    const registry = makeRegistry();
    await handleMcpSleep(ws as never, msg('mcp.sleep', { name: 'github' }), configPath, registry);
    expect((registry as { stop: ReturnType<typeof vi.fn> }).stop).toHaveBeenCalledWith('github');
    // Sleep is NOT disable — config stays enabled.
    expect((await readServers()).github.enabled).toBe(true);
    expect(types(ws)).not.toContain('mcp.server.sleeping');
    expect(result(ws).success).toBe(true);
  });

  it('discover reports live tools from the server', async () => {
    const ws = fakeWs();
    const registry = makeRegistry({
      list: () => [{ name: 'github', state: 'connected', toolCount: 3, tools: ['x', 'y', 'z'] }],
    });
    await handleMcpDiscover(
      ws as never,
      msg('mcp.discover', { name: 'github' }),
      configPath,
      registry,
    );
    const d = ws.sent.find((m) => m.type === 'mcp.server.discovered')?.payload as {
      tools: string[];
    };
    expect(d).toMatchObject({ status: 'connected' });
    expect(d.tools).toEqual(['x', 'y', 'z']);
    expect(result(ws).success).toBe(true);
  });

  it('discover carries the annotations map for annotated tools', async () => {
    const ws = fakeWs();
    const registry = makeRegistry({
      list: () => [{ name: 'github', state: 'connected', toolCount: 1, tools: ['x'] }],
      describeTools: () => [
        { name: 'x', inputSchema: {}, annotations: { readOnlyHint: true, title: 'Read X' } },
      ],
    });
    await handleMcpDiscover(
      ws as never,
      msg('mcp.discover', { name: 'github' }),
      configPath,
      registry,
    );
    const d = ws.sent.find((m) => m.type === 'mcp.server.discovered')?.payload as {
      tools: string[];
      toolAnnotations?: Record<string, unknown>;
    };
    expect(d).toMatchObject({ status: 'connected' });
    expect(d.tools).toEqual(['x']);
    // Hints the SERVER claimed, keyed by tool name — display-only data.
    expect(d.toolAnnotations).toEqual({ x: { readOnlyHint: true, title: 'Read X' } });
  });

  it('discover omits toolAnnotations when the server claims none', async () => {
    const ws = fakeWs();
    const registry = makeRegistry({
      list: () => [{ name: 'github', state: 'connected', toolCount: 1, tools: ['x'] }],
      describeTools: () => [{ name: 'x', inputSchema: {} }],
    });
    await handleMcpDiscover(
      ws as never,
      msg('mcp.discover', { name: 'github' }),
      configPath,
      registry,
    );
    const d = ws.sent.find((m) => m.type === 'mcp.server.discovered')?.payload as Record<
      string,
      unknown
    >;
    // Absent, not empty: absence of a hint is not a safety claim.
    expect('toolAnnotations' in d).toBe(false);
  });

  it('wake reports failure (not crash) when the server fails to connect', async () => {
    const ws = fakeWs();
    const registry = makeRegistry({
      list: () => [{ name: 'github', state: 'connected', toolCount: 0, tools: [] }],
      ensureConnected: vi.fn().mockRejectedValue(new Error('boom')),
    });
    await handleMcpWake(ws as never, msg('mcp.wake', { name: 'github' }), configPath, registry);
    expect(result(ws).success).toBe(false);
    expect(types(ws)).toContain('mcp.server.error');
    expect(result(ws).message).toContain('boom');
  });
});
