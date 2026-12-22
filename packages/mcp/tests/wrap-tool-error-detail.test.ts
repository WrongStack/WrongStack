import { ToolExecutor } from '@wrongstack/core/execution';
import { ToolRegistry } from '@wrongstack/core/registry';
import { DefaultSecretScrubber } from '@wrongstack/core/security';
import { describe, expect, it } from 'vitest';
import type { MCPClient } from '../src/client.js';
import { toToolCallResult } from '../src/tool-schema.js';
import { wrapMCPTool } from '../src/wrap-tool.js';

const failure = { error: { code: 'mesh.rate_limited', params: { retry_after_s: 1 } } };

async function errorOf(response: Parameters<typeof toToolCallResult>[0]): Promise<string> {
  const client = { callTool: async () => toToolCallResult(response) } as unknown as MCPClient;
  const tool = wrapMCPTool('mesh', { name: 'status', inputSchema: { type: 'object' } }, client);
  const signal = new AbortController().signal;
  return tool.execute({}, {} as never, { signal }).then(
    () => 'no error',
    (error: Error) => error.message,
  );
}

describe('MCP tool error text', () => {
  it('adds the code a server sent beside a bare "error"', async () => {
    const content = [{ type: 'text', text: 'error' }];
    const expected = 'error: mesh.rate_limited {"retry_after_s":1}';
    expect(await errorOf({ result: { content, structuredContent: failure, isError: true } })).toBe(
      expected,
    );
    expect(await errorOf({ error: { message: 'error', code: -32000, data: failure.error } })).toBe(
      expected,
    );
  });

  it('names the JSON-RPC code when that is all the server sent', async () => {
    // Agora sends the fixed message "error", and no data for a protocol error.
    expect(await errorOf({ error: { message: 'error', code: -32602 } })).toBe(
      'error (JSON-RPC error -32602: invalid params)',
    );
    expect(await errorOf({ error: { message: 'error', code: -32001 } })).toBe(
      'error (JSON-RPC error -32001)',
    );
    const data = { code: 'agent.ask_refused', reason: 'busy' };
    expect(await errorOf({ error: { message: 'error', code: -32001, data } })).toBe(
      'error: agent.ask_refused {"reason":"busy"}',
    );
  });

  it('uses the structured error when the result has no text', async () => {
    const result = { content: [], structuredContent: failure, isError: true };
    expect(await errorOf({ result })).toBe('mesh.rate_limited {"retry_after_s":1}');
  });

  it('does not repeat a code the text already has, or invent one', async () => {
    const text = JSON.stringify(failure);
    const content = [{ type: 'text', text }];
    expect(await errorOf({ result: { content, structuredContent: failure, isError: true } })).toBe(
      text,
    );
    expect(await errorOf({ error: { message: 'Invalid params', data: { path: 'a' } } })).toBe(
      'Invalid params',
    );
  });

  it('reaches the model with its code when the text is the JSON error', async () => {
    // The exact answer of the Agora mesh server.
    const text = JSON.stringify({ error: { code: 'board.unavailable', params: { id: 'p' } } });
    const callTool = async () => ({ content: [{ type: 'text', text }], isError: true });
    const tools = new ToolRegistry();
    const definition = { name: 'team_status', inputSchema: { type: 'object' as const } };
    tools.register(wrapMCPTool('mesh', definition, { callTool } as unknown as MCPClient, 'auto'));
    const executor = new ToolExecutor(tools, {
      permissionPolicy: {
        evaluate: async () => ({ permission: 'auto', source: 'yolo' }),
      } as never,
      secretScrubber: new DefaultSecretScrubber(),
      perIterationOutputCapBytes: 200_000,
      maxToolTimeoutMs: 30_000,
    });
    const batch = await executor.executeBatch(
      [{ type: 'tool_use', id: 'a', name: 'mcp__mesh__team_status', input: {} }],
      { meta: {}, signal: new AbortController().signal } as never,
      'sequential',
    );
    expect(batch.outputs[0]?.result).toMatchObject({ is_error: true, content: `Error: ${text}` });
  });

  it('removes secrets and caps long parameters', async () => {
    const token = 'sk-ant-api03-abcdefghijklmnopqrstuvwxyz0123456789';
    const params = { token, note: 'x'.repeat(5_000) };
    const message = await errorOf({
      error: { message: 'error', data: { code: 'denied', params } },
    });
    expect(message).toContain('error: denied {');
    expect(message).not.toContain('abcdefghij');
    expect(message.length).toBeLessThan(400);
  });
});
