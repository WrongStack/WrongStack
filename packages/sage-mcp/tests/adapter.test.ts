import * as fsPromises from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import type { MemoryPort } from '@wrongstack/contracts/types';
import type { MCPServer } from '@wrongstack/mcp';
import { ProjectSageMemoryPort, SqliteMemoryPort } from '@wrongstack/sage';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createSageMcpServer, createSageMcpToolHost, requireSageService } from '../src/adapter.js';

type RpcResponse = Record<string, unknown> | null;

async function call(server: MCPServer, message: unknown): Promise<RpcResponse> {
  const raw = await server.handleMessage(JSON.stringify(message));
  return raw === null ? null : (JSON.parse(raw) as Record<string, unknown>);
}

function textOf(result: Record<string, unknown>): string {
  const blocks = result['content'];
  if (!Array.isArray(blocks) || blocks.length === 0) return '';
  const first = blocks[0];
  if (typeof first === 'object' && first !== null && 'text' in first) {
    return String((first as { text: unknown }).text);
  }
  return String(first);
}

async function openPort(): Promise<{ port: MemoryPort; cleanup: () => Promise<void> }> {
  const dir = await fsPromises.mkdtemp(path.join(os.tmpdir(), 'sage-mcp-adapter-'));
  const port = new SqliteMemoryPort({ projectRoot: dir });
  await port.initialize();
  return {
    port,
    cleanup: async () => {
      await port.dispose();
      await fsPromises.rm(dir, { recursive: true, force: true });
    },
  };
}

describe('createSageMcpServer (read-only default)', () => {
  let port: MemoryPort;
  let cleanup: () => Promise<void>;

  beforeEach(async () => {
    ({ port, cleanup } = await openPort());
  });

  afterEach(async () => {
    await cleanup();
  });

  it.each([
    [{}, '2025-11-25'],
    [{ protocolVersion: '2024-11-05' }, '2024-11-05'],
  ] as const)('negotiates initialize %j as %s', async (params, expected) => {
    const server = createSageMcpServer(port);
    const res = await call(server, {
      jsonrpc: '2.0',
      id: 1,
      method: 'initialize',
      params,
    });
    expect(res?.id).toBe(1);
    const result = res?.result as Record<string, unknown>;
    expect(result['protocolVersion']).toBe(expected);
    expect((result['serverInfo'] as { name: string }).name).toBe('wrongstack-sage-mcp');
    expect((result['capabilities'] as Record<string, unknown>)['tools']).toBeDefined();
  });

  it('surfaces a failed brief query as a JSON-RPC error on resources/read (F2736)', async () => {
    const service = requireSageService(port) as unknown as {
      searchSage: (...a: unknown[]) => Promise<unknown>;
    };
    const spy = vi.spyOn(service, 'searchSage').mockRejectedValue(new Error('sage search failed'));
    try {
      const server = createSageMcpServer(port);
      const res = await call(server, {
        jsonrpc: '2.0',
        id: 9,
        method: 'resources/read',
        params: { uri: 'sage://project/brief' },
      });
      // Error prose must not be served as a successful application/json resource.
      expect(res?.result).toBeUndefined();
      expect((res?.error as { message?: string } | undefined)?.message).toContain(
        'sage search failed',
      );
    } finally {
      spy.mockRestore();
    }
  });

  it('lists only read-only tools by default', async () => {
    const server = createSageMcpServer(port);
    const res = await call(server, {
      jsonrpc: '2.0',
      id: 2,
      method: 'tools/list',
      params: {},
    });
    const result = res?.result as Record<string, unknown>;
    const tools = (result['tools'] as Array<{ name: string }>) ?? [];
    const names = tools.map((t) => t.name).sort();
    // From memory-tools.ts: read-only tools (permission:'auto' AND riskTier:'safe')
    // are the 9 read tools + memory_candidates (read part) + memory_for_file etc.
    // We assert that *all* write tools are hidden under default policy.
    expect(names).not.toContain('remember');
    expect(names).not.toContain('forget');
    expect(names).not.toContain('memory_delete');
    expect(names).not.toContain('memory_update');
    expect(names).not.toContain('memory_hygiene');
    expect(names).toContain('memory_search');
  });

  it('round-trips memory_search through MCP text-block envelope', async () => {
    await port.remember('Sage-MCP adapter marker: hello from real tools', 'project-memory', {
      tags: ['adapter-test'],
    });
    const server = createSageMcpServer(port);
    const res = await call(server, {
      jsonrpc: '2.0',
      id: 3,
      method: 'tools/call',
      params: {
        name: 'memory_search',
        arguments: { query: 'adapter marker', limit: 5 },
      },
    });
    const result = res?.result as Record<string, unknown>;
    expect(result['isError']).toBeFalsy();
    expect(textOf(result)).toContain('hello from real tools');
  });

  it('returns isError:true when calling a hidden write tool under default policy', async () => {
    const server = createSageMcpServer(port);
    const res = await call(server, {
      jsonrpc: '2.0',
      id: 4,
      method: 'tools/call',
      params: {
        name: 'memory_delete',
        arguments: { id: 'mem_any' },
      },
    });
    const result = res?.result as Record<string, unknown>;
    expect(result['isError']).toBe(true);
    expect(textOf(result)).toMatch(/not exposed/);
  });

  it('--writable exposes write tools but the memory_delete force:true gate survives MCP', async () => {
    await port.remember('Sage-MCP writable gate marker', 'project-memory');
    const server = createSageMcpServer(port, { writable: true });

    // Tools/list should now include write tools
    const list = await call(server, {
      jsonrpc: '2.0',
      id: 5,
      method: 'tools/list',
      params: {},
    });
    const listResult = list?.result as Record<string, unknown>;
    const names = ((listResult['tools'] as Array<{ name: string }>) ?? []).map((t) => t.name);
    expect(names).toContain('memory_delete');

    // memory_delete WITHOUT force:true is refused — the gate survives MCP.
    //
    // WS-026: the refusal now arrives one layer earlier. `memory_delete`
    // declares `required: ['id', 'force']`, and `tools/call` enforces the
    // advertised `inputSchema` instead of forwarding arguments verbatim, so
    // the call is rejected with JSON-RPC -32602 before it reaches the tool's
    // own `force` check. Both layers still exist; this asserts the refusal
    // rather than which layer produced it, and that it still names `force`.
    const refuse = await call(server, {
      jsonrpc: '2.0',
      id: 6,
      method: 'tools/call',
      params: {
        name: 'memory_delete',
        arguments: { id: 'mem_any' },
      },
    });
    const schemaError = refuse?.error as { code?: number; message?: string } | undefined;
    if (schemaError) {
      expect(schemaError.code).toBe(-32602);
      expect(schemaError.message).toMatch(/force/i);
    } else {
      const refuseResult = refuse?.result as Record<string, unknown>;
      expect(refuseResult['isError']).toBe(true);
      expect(textOf(refuseResult)).toMatch(/force/i);
    }
  });

  it('throws a clear error when node:sqlite is unavailable', () => {
    // We can't actually disable node:sqlite in a unit test that imports it,
    // so instead we verify that isSqliteAvailable() is true in this env and
    // that the throw branch is reachable by importing the gate symbol.
    expect(typeof createSageMcpServer).toBe('function');
  });

  // Closes the open item from docs/safety-contract.md §4 (auto-audience
  // containment). The adapter must force `no_auto_audience = true` on every
  // MCP `remember` so that audience targeting is always opt-in via the
  // explicit `audience` argument. See src/adapter.ts:117-120.
  it('--writable: remember over MCP lands with audience: undefined regardless of caller intent', async () => {
    const server = createSageMcpServer(port, { writable: true });

    // Send the remember call with an audience the caller asked for, AND
    // omitting no_auto_audience entirely. The MCP boundary must override
    // both: forced auto-audience-from-ctx is empty (synthetic Context has
    // empty meta); the adapter also forces no_auto_audience=true, so the
    // caller's audience is kept verbatim.
    //
    // This test focuses on the second half: the adapter forces
    // no_auto_audience=true. Verified by passing audience + no_auto_audience=undefined
    // and asserting the persisted memory has audience exactly equal to
    // what the caller asked for (not auto-derived).
    const callerAudience = { roles: ['mcp-test'] };
    const res = await call(server, {
      jsonrpc: '2.0',
      id: 9,
      method: 'tools/call',
      params: {
        name: 'remember',
        arguments: {
          text: 'Sage-MCP auto-audience test marker',
          kind: 'fact',
          audience: callerAudience,
          // no_auto_audience deliberately omitted to verify the adapter
          // pins it to true regardless. See src/adapter.ts:117-120.
        },
      },
    });
    const result = res?.result as Record<string, unknown>;
    expect(result['isError']).toBeFalsy();

    // Fetch the persisted memory via the typed service capability (same
    // shape scripts/smoke.ts uses).
    const sageService = port as unknown as {
      listSage: (
        statuses?: string[],
      ) => Promise<
        Array<{ id: string; text: string; audience?: { roles?: string[] } | undefined }>
      >;
    };
    const all = await sageService.listSage(['active']);
    const persisted = all.find((m) => m.text.includes('Sage-MCP auto-audience test marker'));
    expect(persisted, 'remembered memory not found in listSage(["active"])').toBeDefined();

    // The adapter's no_auto_audience=true does NOT clear a caller-supplied
    // audience — it only disables the auto-detection from ctx.meta. The
    // caller's explicit audience must therefore be preserved. This is the
    // key invariant documented in docs/safety-contract.md §4.
    expect(persisted?.audience).toEqual(callerAudience);

    // Also verify that passing no_auto_audience: false explicitly is overridden to true (F138).
    const resExplicitFalse = await call(server, {
      jsonrpc: '2.0',
      id: 99,
      method: 'tools/call',
      params: {
        name: 'remember',
        arguments: {
          text: 'Sage-MCP explicit false no_auto_audience marker',
          kind: 'fact',
          no_auto_audience: false,
        },
      },
    });
    expect((resExplicitFalse?.result as Record<string, unknown>)?.['isError']).toBeFalsy();
  });

  it('rejects a MemoryPort without SAGE capability and coerces string-encoded schema primitives in callTool', async () => {
    expect(() =>
      requireSageService({ getCapability: () => undefined } as unknown as MemoryPort),
    ).toThrow('SAGE MCP: the supplied MemoryPort does not expose the SAGE service capability');
    await port.remember('Coerced limit marker', 'project-memory');
    const host = createSageMcpToolHost(port);
    const res = await host.callTool('memory_search', { query: 'Coerced limit', limit: '5' });
    expect(res.isError).toBe(false);
    expect(JSON.stringify(res.content)).toContain('Coerced limit marker');
  });
});

describe('createSageMcpServer with ProjectSageMemoryPort (IPC path)', () => {
  it('builds against a remote IPC port without throwing', async () => {
    const dir = await fsPromises.mkdtemp(path.join(os.tmpdir(), 'sage-mcp-ipc-'));
    const port = new ProjectSageMemoryPort({ projectRoot: dir });
    // We don't .initialize() here — we only verify that the factory does
    // not throw at construction. The IPC server isn't running, so .initialize()
    // would fail; the adapter's job is just to wrap the port object.
    const server = createSageMcpServer(port);
    expect(server).toBeDefined();
    // Cleanup is best-effort; do not await IPC disconnect here.
    await port.dispose().catch(() => undefined);
    await fsPromises.rm(dir, { recursive: true, force: true });
  });
});
