import { consumeStagedToolCallImages } from '@wrongstack/contracts/types';
import { describe, expect, it, vi } from 'vitest';
import { MCPBackgroundCallRegistry, resolveMcpAutoBackgroundMs } from '../src/background-calls.js';
import type { MCPClient } from '../src/client.js';
import { wrapMCPTool } from '../src/wrap-tool.js';

describe('MCP auto-backgrounding for long-running tool calls', () => {
  it('parses WRONGSTACK_MCP_AUTO_BACKGROUND_MS and CLAUDE_CODE_MCP_AUTO_BACKGROUND_MS', () => {
    expect(resolveMcpAutoBackgroundMs({})).toBe(0);
    expect(resolveMcpAutoBackgroundMs({ WRONGSTACK_MCP_AUTO_BACKGROUND_MS: '0' })).toBe(0);
    expect(resolveMcpAutoBackgroundMs({ WRONGSTACK_MCP_AUTO_BACKGROUND_MS: '120000' })).toBe(
      120_000,
    );
    expect(resolveMcpAutoBackgroundMs({ CLAUDE_CODE_MCP_AUTO_BACKGROUND_MS: '45000' })).toBe(
      45_000,
    );
  });

  it('returns normally when a call completes within autoBackgroundMs', async () => {
    const registry = new MCPBackgroundCallRegistry();
    const client = {
      callTool: vi.fn(async () => ({
        content: [{ type: 'text', text: 'fast-ok' }],
        isError: false,
      })),
    } as unknown as MCPClient;

    const tool = wrapMCPTool(
      'srv',
      { name: 'ping', inputSchema: { type: 'object', properties: {} } },
      client,
      'auto',
      false,
      undefined,
      undefined,
      { autoBackgroundMs: 200, registry },
    );
    const out = await tool.execute({}, {} as never, {} as never);
    expect(out).toBe('fast-ok');
    expect(registry.list()).toEqual([]);
  });

  it('moves slow calls to the background and records completion in the registry', async () => {
    const registry = new MCPBackgroundCallRegistry();
    let resolveCall!: (v: unknown) => void;
    const client = {
      callTool: vi.fn(
        () =>
          new Promise((resolve) => {
            resolveCall = resolve;
          }),
      ),
    } as unknown as MCPClient;

    const completed: string[] = [];
    const onFinish = vi.fn();
    const tool = wrapMCPTool(
      'srv',
      { name: 'slow_scan', inputSchema: { type: 'object', properties: {} } },
      client,
      'auto',
      false,
      { onStart: vi.fn(), onFinish },
      undefined,
      {
        autoBackgroundMs: 25,
        registry,
        onBackgroundComplete: (rec) => completed.push(`${rec.id}:${rec.status}:${rec.result}`),
      },
    );

    const notice = await tool.execute({}, {} as never, {} as never);
    expect(notice).toContain('moved to background');
    expect(notice).toContain('callId: mcp_bg_1');
    expect(registry.get('mcp_bg_1')?.status).toBe('running');
    expect(onFinish).not.toHaveBeenCalled();

    resolveCall({ content: [{ type: 'text', text: 'scan-complete' }], isError: false });
    await vi.waitFor(() => expect(registry.get('mcp_bg_1')?.status).toBe('completed'));
    expect(registry.get('mcp_bg_1')?.result).toBe('scan-complete');
    expect(completed).toEqual(['mcp_bg_1:completed:scan-complete']);
    expect(onFinish).toHaveBeenCalledTimes(1);
  });

  it('records failure status when a backgrounded call rejects', async () => {
    const registry = new MCPBackgroundCallRegistry();
    let rejectCall!: (err: Error) => void;
    const client = {
      callTool: vi.fn(
        () =>
          new Promise((_resolve, reject) => {
            rejectCall = reject;
          }),
      ),
    } as unknown as MCPClient;

    const tool = wrapMCPTool(
      'srv',
      { name: 'flaky_job', inputSchema: { type: 'object', properties: {} } },
      client,
      'auto',
      false,
      undefined,
      undefined,
      { autoBackgroundMs: 25, registry },
    );

    const notice = await tool.execute({}, {} as never, {} as never);
    expect(notice).toContain('callId: mcp_bg_1');

    rejectCall(new Error('upstream timeout'));
    await vi.waitFor(() => expect(registry.get('mcp_bg_1')?.status).toBe('failed'));
    expect(registry.get('mcp_bg_1')?.error).toBe('upstream timeout');
  });

  it('prefers evicting finished records over still-running records at capacity', () => {
    const registry = new MCPBackgroundCallRegistry();
    const running = registry.register({
      serverName: 'srv',
      toolName: 'long_scan',
      qualifiedName: 'mcp__srv__long_scan',
      startedAt: 1,
    });
    for (let i = 2; i <= 65; i++) {
      const rec = registry.register({
        serverName: 'srv',
        toolName: `short_${i}`,
        qualifiedName: `mcp__srv__short_${i}`,
        startedAt: i,
      });
      registry.complete(rec.id, `ok_${i}`, i + 1);
    }

    expect(registry.list()).toHaveLength(64);
    expect(registry.get(running.id)?.status).toBe('running');
    expect(registry.get('mcp_bg_2')).toBeUndefined();

    registry.complete(running.id, 'final-output', 100);
    expect(registry.get(running.id)?.result).toBe('final-output');
  });

  it('does not stage images onto ctx when a backgrounded call resolves after execute returns', async () => {
    const registry = new MCPBackgroundCallRegistry();
    const ctx = {};
    let resolveCall!: (v: unknown) => void;
    const client = {
      callTool: vi.fn(
        () =>
          new Promise((resolve) => {
            resolveCall = resolve;
          }),
      ),
    } as unknown as MCPClient;

    const tool = wrapMCPTool(
      'srv',
      { name: 'slow_screenshot', inputSchema: { type: 'object', properties: {} } },
      client,
      'auto',
      false,
      undefined,
      undefined,
      { autoBackgroundMs: 15, registry },
    );

    const notice = await tool.execute({}, ctx as never, { toolUseId: 'tu_bg_img' } as never);
    expect(notice).toContain('moved to background');

    resolveCall({
      content: [
        { type: 'text', text: 'late' },
        {
          type: 'image',
          mimeType: 'image/png',
          data: 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
        },
      ],
      isError: false,
    });
    await vi.waitFor(() => expect(registry.get('mcp_bg_1')?.status).toBe('completed'));
    expect(consumeStagedToolCallImages(ctx, 'tu_bg_img')).toEqual([]);
  });
});
