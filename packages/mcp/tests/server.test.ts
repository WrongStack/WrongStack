import { describe, expect, it, vi } from 'vitest';
import { MCPServer, type MCPServerToolHost, toContentBlocks } from '../src/server.js';

function makeHost(overrides: Partial<MCPServerToolHost> = {}): MCPServerToolHost {
  return {
    listTools: () => [{ name: 'echo', description: 'echo back', inputSchema: { type: 'object' } }],
    callTool: async (name, args) => ({
      content: `${name}:${JSON.stringify(args)}`,
      isError: false,
    }),
    ...overrides,
  };
}

async function call(server: MCPServer, msg: unknown): Promise<Record<string, unknown> | null> {
  const res = await server.handleMessage(JSON.stringify(msg));
  return res === null ? null : (JSON.parse(res) as Record<string, unknown>);
}

describe('MCPServer.handleMessage', () => {
  it('preserves tool-result metadata without adding it to model content', async () => {
    const metadata = {
      'wrongindex/publications': [{ generation: 7, daemonInstanceId: 'fixture' }],
    };
    const server = new MCPServer({
      host: makeHost({
        callTool: async () => ({ content: 'unchanged', isError: false, _meta: metadata }),
      }),
    });
    const response = await call(server, {
      jsonrpc: '2.0',
      id: 1,
      method: 'tools/call',
      params: { name: 'echo', arguments: {} },
    });
    expect(response!.result).toMatchObject({
      content: [{ type: 'text', text: 'unchanged' }],
      _meta: metadata,
    });
  });
  it('advertises instructions in initialize only when given', async () => {
    const init = { jsonrpc: '2.0', id: 1, method: 'initialize', params: {} };
    const withText = await call(
      new MCPServer({ host: makeHost(), instructions: '  Use memory_search first.  ' }),
      init,
    );
    expect((withText!.result as Record<string, unknown>)['instructions']).toBe(
      'Use memory_search first.',
    );
    for (const instructions of [undefined, '   ']) {
      const without = await call(new MCPServer({ host: makeHost(), instructions }), init);
      expect(without!.result as Record<string, unknown>).not.toHaveProperty('instructions');
    }
  });

  it('returns INVALID_REQUEST for malformed JSON-RPC envelopes', async () => {
    const server = new MCPServer({ host: makeHost() });
    for (const message of [null, 42, 'text', {}, { id: 8 }, { id: 'request-id' }]) {
      const response = await call(server, message);
      expect((response!.error as { code: number }).code).toBe(-32600);
    }
  });

  it('rejects requests that do not declare JSON-RPC 2.0 before dispatch', async () => {
    const listTools = vi.fn(() => [
      { name: 'echo', description: 'echo back', inputSchema: { type: 'object' } },
    ]);
    const server = new MCPServer({ host: makeHost({ listTools }) });

    for (const message of [
      { id: 1, method: 'tools/list' },
      { jsonrpc: '1.0', id: 2, method: 'tools/list' },
      { jsonrpc: '2.0', id: { nested: true }, method: 'tools/list' },
    ]) {
      const response = await call(server, message);
      expect((response!.error as { code: number }).code).toBe(-32600);
    }
    expect(listTools).not.toHaveBeenCalled();
  });

  it('responds to initialize with protocol version and serverInfo', async () => {
    const server = new MCPServer({ host: makeHost(), serverInfo: { name: 'ws', version: '9' } });
    const res = await call(server, { jsonrpc: '2.0', id: 1, method: 'initialize', params: {} });
    expect(res?.id).toBe(1);
    const result = res?.result as Record<string, unknown>;
    expect(result.protocolVersion).toBe('2025-11-25');
    expect(result.serverInfo).toEqual({ name: 'ws', version: '9' });
    expect((result.capabilities as { tools?: unknown }).tools).toBeDefined();
  });

  it('lists tools', async () => {
    const server = new MCPServer({ host: makeHost() });
    const res = await call(server, { jsonrpc: '2.0', id: 2, method: 'tools/list' });
    const tools = (res!.result as { tools: unknown[] }).tools;
    expect(tools).toHaveLength(1);
    expect((tools[0] as { name: string }).name).toBe('echo');
  });

  it('calls a tool and wraps the result as content blocks', async () => {
    const server = new MCPServer({ host: makeHost() });
    const res = await call(server, {
      jsonrpc: '2.0',
      id: 3,
      method: 'tools/call',
      params: { name: 'echo', arguments: { x: 1 } },
    });
    const result = res?.result as {
      content: Array<{ type: string; text: string }>;
      isError: boolean;
    };
    expect(result.isError).toBe(false);
    expect(result.content[0]).toEqual({ type: 'text', text: 'echo:{"x":1}' });
  });

  it('aborts an in-flight tool call on notifications/cancelled', async () => {
    const started = Promise.withResolvers<void>();
    let toolSignal: AbortSignal | undefined;
    const server = new MCPServer({
      host: makeHost({
        callTool: async (_name, _args, opts) => {
          toolSignal = opts?.signal;
          started.resolve();
          if (!toolSignal) return { content: 'missing cancellation signal', isError: true };
          await new Promise<void>((_resolve, reject) => {
            toolSignal!.addEventListener('abort', () => reject(toolSignal!.reason), { once: true });
          });
          return { content: 'unreachable', isError: false };
        },
      }),
    });

    const pending = server.handleMessage(
      JSON.stringify({
        jsonrpc: '2.0',
        id: 41,
        method: 'tools/call',
        params: { name: 'echo', arguments: {} },
      }),
    );
    await started.promise;
    const notification = await server.handleMessage(
      JSON.stringify({
        jsonrpc: '2.0',
        method: 'notifications/cancelled',
        params: { requestId: 41, reason: 'operator cancelled' },
      }),
    );

    expect(notification).toBeNull();
    expect(toolSignal?.aborted).toBe(true);
    const response = JSON.parse((await pending) ?? '') as { error?: { message?: string } };
    expect(response.error?.message).toContain('operator cancelled');
  });

  it('aborts the original call when a second in-flight request reuses its id', async () => {
    const started = [Promise.withResolvers<void>(), Promise.withResolvers<void>()];
    const signals: AbortSignal[] = [];
    let n = 0;
    const server = new MCPServer({
      host: makeHost({
        callTool: async (_name, _args, opts) => {
          const index = n++;
          const signal = opts?.signal;
          if (!signal) return { content: 'missing cancellation signal', isError: true };
          signals[index] = signal;
          started[index]!.resolve();
          await new Promise<void>((_resolve, reject) => {
            signal.addEventListener('abort', () => reject(signal.reason), { once: true });
          });
          return { content: 'unreachable', isError: false };
        },
      }),
    });
    const request = {
      jsonrpc: '2.0',
      id: 41,
      method: 'tools/call',
      params: { name: 'echo', arguments: {} },
    };
    const first = server.handleMessage(JSON.stringify(request));
    await started[0]!.promise;
    const second = server.handleMessage(JSON.stringify(request));
    await started[1]!.promise;
    expect(signals[0]?.aborted).toBe(true);
    const notification = await server.handleMessage(
      JSON.stringify({
        jsonrpc: '2.0',
        method: 'notifications/cancelled',
        params: { requestId: 41, reason: 'operator cancelled' },
      }),
    );
    expect(notification).toBeNull();
    expect(signals[1]?.aborted).toBe(true);
    const firstResponse = JSON.parse((await first) ?? '') as { error?: { message?: string } };
    const secondResponse = JSON.parse((await second) ?? '') as { error?: { message?: string } };
    expect(firstResponse.error?.message).toContain('reused');
    expect(secondResponse.error?.message).toContain('operator cancelled');
  });

  it('passes the call through when the host cannot enumerate tools', async () => {
    // assertArgumentsMatchSchema: a host whose listTools() rejects must not
    // block the call — the real failure surfaces from callTool itself
    // (server.ts:278-281).
    const server = new MCPServer({
      host: makeHost({
        listTools: async () => {
          throw new Error('tool store unavailable');
        },
      }),
    });
    const res = await call(server, {
      jsonrpc: '2.0',
      id: 3,
      method: 'tools/call',
      params: { name: 'echo', arguments: { x: 1 } },
    });
    const result = res?.result as {
      content: Array<{ type: string; text: string }>;
      isError: boolean;
    };
    expect(result.isError).toBe(false);
    expect(result.content[0]).toEqual({ type: 'text', text: 'echo:{"x":1}' });
  });

  it('reports tool errors as isError without throwing the connection', async () => {
    const host = makeHost({
      callTool: async () => ({ content: 'boom', isError: true }),
    });
    const server = new MCPServer({ host });
    const res = await call(server, {
      jsonrpc: '2.0',
      id: 4,
      method: 'tools/call',
      params: { name: 'echo', arguments: {} },
    });
    const result = res?.result as { isError: boolean };
    expect(result.isError).toBe(true);
  });

  it('validates tool names and normalizes invalid argument containers', async () => {
    const callTool = vi.fn(async () => ({ content: 'ok', isError: false }));
    const server = new MCPServer({ host: makeHost({ callTool }) });
    const invalid = await call(server, {
      jsonrpc: '2.0',
      id: 1,
      method: 'tools/call',
      params: { name: 1 },
    });
    // A non-string tool name is bad params, not a server failure.
    expect((invalid!.error as { code: number }).code).toBe(-32602);
    const missingParams = await call(server, {
      jsonrpc: '2.0',
      id: 1,
      method: 'tools/call',
    });
    expect((missingParams!.error as { code: number }).code).toBe(-32602);

    for (const argumentsValue of [null, [], 'text']) {
      await call(server, {
        jsonrpc: '2.0',
        id: 2,
        method: 'tools/call',
        params: { name: 'echo', arguments: argumentsValue },
      });
    }
    expect(callTool).toHaveBeenCalledTimes(3);
    expect(callTool).toHaveBeenCalledWith(
      'echo',
      {},
      expect.objectContaining({ signal: expect.any(AbortSignal) }),
    );
  });

  it('returns INTERNAL_ERROR when the host throws', async () => {
    const host = makeHost({
      callTool: async () => {
        throw new Error('kaboom');
      },
    });
    const server = new MCPServer({ host, logger: { warn: vi.fn() } });
    const res = await call(server, {
      jsonrpc: '2.0',
      id: 5,
      method: 'tools/call',
      params: { name: 'echo' },
    });
    expect((res!.error as { code: number }).code).toBe(-32603);
  });

  it('returns METHOD_NOT_FOUND for unknown methods', async () => {
    const server = new MCPServer({ host: makeHost() });
    const res = await call(server, { jsonrpc: '2.0', id: 6, method: 'does/not/exist' });
    expect((res!.error as { code: number }).code).toBe(-32601);
  });

  it('returns a parse error for malformed JSON', async () => {
    const server = new MCPServer({ host: makeHost() });
    const out = await server.handleMessage('{ not json');
    const res = JSON.parse(out!) as Record<string, unknown>;
    expect((res.error as { code: number }).code).toBe(-32700);
    expect(res.id).toBeNull();
  });

  it('does not respond to notifications (no id)', async () => {
    const server = new MCPServer({ host: makeHost() });
    expect(await call(server, { jsonrpc: '2.0', method: 'notifications/initialized' })).toBeNull();
    expect(await server.handleMessage('   ')).toBeNull();
  });

  it('answers ping', async () => {
    const server = new MCPServer({ host: makeHost() });
    const res = await call(server, { jsonrpc: '2.0', id: 7, method: 'ping' });
    expect(res?.result).toEqual({});
  });

  it('advertises and serves only explicitly configured resources', async () => {
    const server = new MCPServer({
      host: makeHost(),
      resources: [
        {
          uri: 'file:///project/README.md',
          name: 'README.md',
          mimeType: 'text/markdown',
          size: 5,
          contents: [
            { uri: 'file:///project/README.md', mimeType: 'text/markdown', text: 'hello' },
          ],
        },
      ],
    });
    const initialized = await call(server, { jsonrpc: '2.0', id: 1, method: 'initialize' });
    expect(
      (initialized!.result as { capabilities: { resources?: unknown } }).capabilities.resources,
    ).toBeDefined();
    const listed = await call(server, { jsonrpc: '2.0', id: 2, method: 'resources/list' });
    expect((listed!.result as { resources: unknown[] }).resources).toEqual([
      {
        uri: 'file:///project/README.md',
        name: 'README.md',
        mimeType: 'text/markdown',
        size: 5,
      },
    ]);
    const read = await call(server, {
      jsonrpc: '2.0',
      id: 3,
      method: 'resources/read',
      params: { uri: 'file:///project/README.md' },
    });
    expect((read!.result as { contents: Array<{ text: string }> }).contents[0]?.text).toBe('hello');

    const templates = await call(server, {
      jsonrpc: '2.0',
      id: 4,
      method: 'resources/templates/list',
    });
    expect(templates?.result).toEqual({ resourceTemplates: [] });
    const missing = await call(server, {
      jsonrpc: '2.0',
      id: 5,
      method: 'resources/read',
      params: { uri: 'file:///missing' },
    });
    // Unknown URI is the caller's request error, not a server failure: MCP
    // retired its own -32002 in favour of plain Invalid params.
    expect((missing!.error as { code: number }).code).toBe(-32602);
  });

  it('paginates explicitly configured resources', async () => {
    const resources = Array.from({ length: 101 }, (_, index) => ({
      uri: `mem://resource/${index}`,
      name: `resource-${index}`,
      contents: [{ uri: `mem://resource/${index}`, text: String(index) }],
    }));
    const server = new MCPServer({ host: makeHost(), resources });
    const first = await call(server, { jsonrpc: '2.0', id: 1, method: 'resources/list' });
    expect((first!.result as { resources: unknown[] }).resources).toHaveLength(100);
    expect((first!.result as { nextCursor: string }).nextCursor).toBe('100');
    const second = await call(server, {
      jsonrpc: '2.0',
      id: 2,
      method: 'resources/list',
      params: { cursor: '100' },
    });
    expect((second!.result as { resources: unknown[] }).resources).toHaveLength(1);
  });

  it('lists and renders explicitly configured prompt templates', async () => {
    const server = new MCPServer({
      host: makeHost(),
      prompts: [
        {
          name: 'review',
          description: 'Review a target',
          arguments: [{ name: 'target', required: true }],
          template: 'Review {{target}}',
        },
      ],
    });
    const listed = await call(server, { jsonrpc: '2.0', id: 1, method: 'prompts/list' });
    expect((listed!.result as { prompts: Array<{ name: string }> }).prompts[0]?.name).toBe(
      'review',
    );
    const initialized = await call(server, { jsonrpc: '2.0', id: 9, method: 'initialize' });
    expect(
      (initialized!.result as { capabilities: { prompts?: unknown } }).capabilities.prompts,
    ).toBeDefined();
    const selected = await call(server, {
      jsonrpc: '2.0',
      id: 2,
      method: 'prompts/get',
      params: { name: 'review', arguments: { target: 'src/' } },
    });
    expect(
      (
        selected!.result as {
          messages: Array<{ content: { text: string } }>;
        }
      ).messages[0]?.content.text,
    ).toBe('Review src/');

    const missingArgument = await call(server, {
      jsonrpc: '2.0',
      id: 3,
      method: 'prompts/get',
      params: { name: 'review' },
    });
    // prompts.md: "Missing required arguments: -32602 (Invalid params)".
    expect((missingArgument!.error as { code: number }).code).toBe(-32602);
    // The refusal must name the missing argument — a caller cannot fix what it
    // cannot identify.
    expect((missingArgument!.error as { message: string }).message).toContain('target');
    const missingPrompt = await call(server, {
      jsonrpc: '2.0',
      id: 4,
      method: 'prompts/get',
      params: { name: 'missing' },
    });
    // prompts.md: "Invalid prompt name: -32602 (Invalid params)".
    expect((missingPrompt!.error as { code: number }).code).toBe(-32602);
  });

  it('serves static prompt messages and validates prompt arguments', async () => {
    const server = new MCPServer({
      host: makeHost(),
      prompts: [
        {
          name: 'static',
          arguments: [{ name: 'optional', required: false }],
          messages: [{ role: 'assistant', content: { type: 'text', text: 'ready' } }],
        },
        {
          name: 'empty',
        },
        {
          name: 'template',
          template: 'Hello {{name}}',
        },
      ],
    });
    const staticPrompt = await call(server, {
      jsonrpc: '2.0',
      id: 1,
      method: 'prompts/get',
      params: { name: 'static', arguments: { optional: 'yes' } },
    });
    expect(
      (staticPrompt!.result as { messages: Array<{ content: { text: string } }> }).messages[0]
        ?.content.text,
    ).toBe('ready');
    const emptyPrompt = await call(server, {
      jsonrpc: '2.0',
      id: 2,
      method: 'prompts/get',
      params: { name: 'empty' },
    });
    expect((emptyPrompt!.result as { messages: unknown[] }).messages).toEqual([]);

    for (const argumentsValue of [[], 'invalid', { optional: 1 }]) {
      const response = await call(server, {
        jsonrpc: '2.0',
        id: 3,
        method: 'prompts/get',
        params: { name: 'static', arguments: argumentsValue },
      });
      // Caller-side param error: -32602, not -32603 (pagination.md / prompts.md).
      expect((response!.error as { code: number }).code).toBe(-32602);
    }
    const missingTemplateValue = await call(server, {
      jsonrpc: '2.0',
      id: 4,
      method: 'prompts/get',
      params: { name: 'template', arguments: {} },
    });
    // The template references `{{gap}}`, which the caller never supplied:
    // prompts.md puts "Missing required arguments" at -32602.
    expect((missingTemplateValue!.error as { code: number }).code).toBe(-32602);
  });

  it('validates resource and prompt pagination cursors', async () => {
    const resources = [
      {
        uri: 'mem://one',
        name: 'one',
        contents: [{ uri: 'mem://one', text: 'one' }],
      },
    ];
    const prompts = Array.from({ length: 101 }, (_, index) => ({
      name: `prompt-${index}`,
      template: 'hello',
    }));
    const server = new MCPServer({ host: makeHost(), resources, prompts });

    for (const cursor of [1, '-1', 'not-a-number', '999999999999999999999999']) {
      const response = await call(server, {
        jsonrpc: '2.0',
        id: 1,
        method: 'resources/list',
        params: { cursor },
      });
      // Caller-side param error: -32602, not -32603 (pagination.md / prompts.md).
      expect((response!.error as { code: number }).code).toBe(-32602);
    }
    const firstPrompts = await call(server, {
      jsonrpc: '2.0',
      id: 2,
      method: 'prompts/list',
    });
    expect((firstPrompts!.result as { nextCursor: string }).nextCursor).toBe('100');
  });

  it('requires non-empty resource and prompt names', async () => {
    const server = new MCPServer({
      host: makeHost(),
      resources: [{ uri: 'mem://one', name: 'one', contents: [] }],
      prompts: [{ name: 'one' }],
    });
    for (const [method, params] of [
      ['resources/read', {}],
      ['resources/read', { uri: '' }],
      ['prompts/get', {}],
      ['prompts/get', { name: '' }],
    ] as const) {
      const response = await call(server, { jsonrpc: '2.0', id: 1, method, params });
      // Caller-side param error: -32602, not -32603 (pagination.md / prompts.md).
      expect((response!.error as { code: number }).code).toBe(-32602);
    }
  });

  it('keeps tools-only server behavior for unadvertised resources and prompts', async () => {
    const server = new MCPServer({ host: makeHost() });
    for (const method of [
      'resources/list',
      'resources/templates/list',
      'resources/read',
      'prompts/list',
      'prompts/get',
    ]) {
      const response = await call(server, { jsonrpc: '2.0', id: 1, method });
      expect((response!.error as { code: number }).code).toBe(-32601);
    }
  });
});

describe('toContentBlocks', () => {
  it('wraps a string', () => {
    expect(toContentBlocks('hi')).toEqual([{ type: 'text', text: 'hi' }]);
  });
  it('passes through pre-shaped text blocks', () => {
    const blocks = [{ type: 'text', text: 'a' }];
    expect(toContentBlocks(blocks)).toBe(blocks);
  });
  it('stringifies objects', () => {
    expect(toContentBlocks({ a: 1 })).toEqual([{ type: 'text', text: '{"a":1}' }]);
  });
  it('handles null/undefined', () => {
    expect(toContentBlocks(undefined)).toEqual([{ type: 'text', text: '' }]);
  });

  it('handles null content', () => {
    expect(toContentBlocks(null)).toEqual([{ type: 'text', text: '' }]);
  });

  it('joins non-block array items with newlines', () => {
    expect(toContentBlocks([{ not: 'text' }, 'string-item'])).toEqual([
      { type: 'text', text: '{"not":"text"}\nstring-item' },
    ]);
  });

  it('stringifies circular values through their safe fallback', () => {
    const circular: Record<string, unknown> = {};
    circular.self = circular;
    expect(toContentBlocks(circular)).toEqual([{ type: 'text', text: '[object Object]' }]);
    expect(toContentBlocks([])).toEqual([]);
  });

  it('preserves structured non-text content blocks in arrays', () => {
    const mixedBlocks = [
      { type: 'text', text: 'caption' },
      { type: 'image', mimeType: 'image/png', data: 'abc' },
      { type: 'audio', mimeType: 'audio/wav', data: 'def' },
      { type: 'resource', resource: { uri: 'file:///tmp', text: 'data' } },
      { type: 'resource_link', uri: 'file:///link' },
    ];
    expect(toContentBlocks(mixedBlocks)).toEqual(mixedBlocks);
  });

  it('preserves single content block objects', () => {
    const imageBlock = { type: 'image', mimeType: 'image/jpeg', data: 'xyz' };
    expect(toContentBlocks(imageBlock)).toEqual([imageBlock]);
  });
});
