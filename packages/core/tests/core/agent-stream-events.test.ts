import type { Container } from '@wrongstack/contracts/kernel/container';
import { TOKENS } from '@wrongstack/contracts/kernel/tokens';
import type {
  Capabilities,
  Provider,
  Request,
  Response,
  StreamEvent,
} from '@wrongstack/contracts/types/provider';
import { ProviderError } from '@wrongstack/contracts/types/provider';
import type { Tool } from '@wrongstack/contracts/types/tool';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { MockProvider, StreamingMockProvider } from '../helpers/mock-provider.js';

import { buildAgent, cleanupTestDirs } from './agent-fixture.js';

describe('Agent — sizeSignals coverage', () => {
  const cleanupDirs: string[] = [];
  afterEach(async () => {
    await cleanupTestDirs(cleanupDirs);
  });

  it('sizeSignals counts newlines for bash tool without trailing newline', async () => {
    const bashTool: Tool = {
      name: 'bash',
      description: '',
      inputSchema: { type: 'object' },
      permission: 'auto',
      mutating: false,
      async execute() {
        return 'line1\nline2\nline3'; // 2 newlines, 3 lines total
      },
    };
    const provider = new MockProvider([
      {
        content: [{ type: 'tool_use', id: 'u1', name: 'bash', input: { command: 'echo build' } }],
        stopReason: 'tool_use',
      },
      { content: [{ type: 'text', text: 'ok' }], stopReason: 'end_turn' },
    ]);
    const { agent, tmp } = await buildAgent(provider, [bashTool]);
    cleanupDirs.push(tmp);
    const executed: Array<{ name: string; outputLines: number | undefined }> = [];
    agent.events.on('tool.executed', (e) => {
      executed.push({
        name: e.name,
        outputLines: e.outputLines,
      });
    });
    await agent.run('go');
    expect(executed).toHaveLength(1);
    expect(executed[0]?.name).toBe('bash');
    expect(executed[0]?.outputLines).toBe(3);
  });

  it('sizeSignals returns undefined outputLines for object-returning tool', async () => {
    const customTool: Tool = {
      name: 'custom',
      description: '',
      inputSchema: { type: 'object' },
      permission: 'auto',
      mutating: false,
      async execute() {
        return { key: 'value' };
      },
    };
    const provider = new MockProvider([
      {
        content: [{ type: 'tool_use', id: 'u1', name: 'custom', input: {} }],
        stopReason: 'tool_use',
      },
      { content: [{ type: 'text', text: 'ok' }], stopReason: 'end_turn' },
    ]);
    const { agent, tmp } = await buildAgent(provider, [customTool]);
    cleanupDirs.push(tmp);
    const executed: Array<{ name: string; outputLines: number | undefined }> = [];
    agent.events.on('tool.executed', (e) => {
      executed.push({
        name: e.name,
        outputLines: e.outputLines,
      });
    });
    await agent.run('go');
    expect(executed).toHaveLength(1);
    expect(executed[0]?.outputLines).toBeUndefined();
  });

  it('sizeSignals counts lines for grep tool output', async () => {
    const grepTool: Tool = {
      name: 'grep',
      description: '',
      inputSchema: { type: 'object' },
      permission: 'auto',
      mutating: false,
      async execute() {
        return 'file1.ts:10:match\nfile2.ts:20:match'; // 1 newline, 2 lines
      },
    };
    const provider = new MockProvider([
      {
        content: [{ type: 'tool_use', id: 'u1', name: 'grep', input: {} }],
        stopReason: 'tool_use',
      },
      { content: [{ type: 'text', text: 'ok' }], stopReason: 'end_turn' },
    ]);
    const { agent, tmp } = await buildAgent(provider, [grepTool]);
    cleanupDirs.push(tmp);
    const executed: Array<{ name: string; outputLines: number | undefined }> = [];
    agent.events.on('tool.executed', (e) => {
      executed.push({
        name: e.name,
        outputLines: e.outputLines,
      });
    });
    await agent.run('go');
    expect(executed).toHaveLength(1);
    expect(executed[0]?.outputLines).toBe(2);
  });
});

describe('Agent — streaming provider tool_use events', () => {
  const cleanupDirs: string[] = [];
  afterEach(async () => {
    await cleanupTestDirs(cleanupDirs);
  });

  it('streaming provider emits tool_use_start and tool_use_stop', async () => {
    const provider = new StreamingMockProvider([
      {
        content: [{ type: 'tool_use', id: 'u1', name: 'grep', input: { pattern: 'x' } }],
        stopReason: 'tool_use',
      },
      { content: [{ type: 'text', text: 'done' }], stopReason: 'end_turn' },
    ]);
    const { agent, tmp } = await buildAgent(provider as never as MockProvider);
    cleanupDirs.push(tmp);
    const toolStarts: Array<{ id: string; name: string }> = [];
    const toolStops: Array<{ id: string; name: string }> = [];
    agent.events.on('provider.tool_use_start', (p) => toolStarts.push({ id: p.id, name: p.name }));
    agent.events.on('provider.tool_use_stop', (p) => toolStops.push({ id: p.id, name: p.name }));
    const result = await agent.run('go');
    expect(result.status).toBe('done');
    expect(toolStarts).toEqual([{ id: 'u1', name: 'grep' }]);
    expect(toolStops).toEqual([{ id: 'u1', name: 'grep' }]);
  });

  // text_delta coverage is in 'additional coverage' describe below — that
  // version also asserts finalText for a more complete contract check.
});

describe('Agent — iteration limit extension denial', () => {
  const cleanupDirs: string[] = [];
  afterEach(async () => {
    await cleanupTestDirs(cleanupDirs);
  });

  it('honors iteration limit extension denial and stops at max', async () => {
    const script = Array.from({ length: 5 }, () => ({
      content: [{ type: 'tool_use' as const, id: 'u', name: 'echo', input: {} }],
      stopReason: 'tool_use' as const,
    }));
    const echo: Tool = {
      name: 'echo',
      description: '',
      inputSchema: { type: 'object' },
      permission: 'auto',
      mutating: false,
      async execute() {
        return '';
      },
    };
    const provider = new MockProvider(script);
    const { agent, tmp } = await buildAgent(provider, [echo]);
    cleanupDirs.push(tmp);
    agent.events.on('iteration.limit_reached', ({ deny }) => deny());
    const result = await agent.run('loop', { maxIterations: 3 });
    expect(result.status).toBe('max_iterations');
  });
});

// Move the orphaned tests back inside the Agent describe block
describe('Agent — additional coverage', () => {
  let cleanupDirs: string[] = [];
  beforeEach(() => {
    cleanupDirs = [];
  });
  afterEach(async () => {
    await cleanupTestDirs(cleanupDirs);
  });

  it('accepts ContentBlock[] input including image blocks', async () => {
    const provider = new MockProvider([
      { content: [{ type: 'text', text: 'saw it' }], stopReason: 'end_turn' },
    ]);
    const { agent, ctx, tmp } = await buildAgent(provider);
    cleanupDirs.push(tmp);
    const result = await agent.run([
      { type: 'text', text: 'what is in this image?' },
      { type: 'image', source: { type: 'base64', media_type: 'image/png', data: 'AAAA' } },
    ]);
    expect(result.status).toBe('done');
    const firstUser = ctx.messages.find((m) => m.role === 'user');
    expect(firstUser).toBeDefined();
    expect(Array.isArray(firstUser!.content)).toBe(true);
    expect((firstUser!.content as unknown[]).length).toBe(2);
  });

  it('uses stream() path for streaming-capable providers and emits text_delta', async () => {
    const provider = new StreamingMockProvider([
      { content: [{ type: 'text', text: 'hello world' }], stopReason: 'end_turn' },
    ]);
    const { agent, tmp } = await buildAgent(provider as never as MockProvider);
    cleanupDirs.push(tmp);
    const deltas: string[] = [];
    agent.events.on('provider.text_delta', (p) => deltas.push(p.text));
    const result = await agent.run('hi');
    expect(result.status).toBe('done');
    expect(result.finalText).toBe('hello world');
    expect(deltas.length).toBeGreaterThanOrEqual(1);
    expect(deltas.join('')).toBe('hello world');
  });

  it('streams tool_use blocks and emits tool_use_start/stop events', async () => {
    const provider = new StreamingMockProvider([
      {
        content: [{ type: 'tool_use', id: 'u1', name: 'echo', input: { text: 'pong' } }],
        stopReason: 'tool_use',
      },
      { content: [{ type: 'text', text: 'done' }], stopReason: 'end_turn' },
    ]);
    const echo: Tool = {
      name: 'echo',
      description: '',
      inputSchema: { type: 'object' },
      permission: 'auto',
      mutating: false,
      async execute(input) {
        return (input as { text: string }).text;
      },
    };
    const { agent, tmp } = await buildAgent(provider as never as MockProvider, [echo]);
    cleanupDirs.push(tmp);
    const toolStarts: { id: string; name: string }[] = [];
    agent.events.on('provider.tool_use_start', (p) => toolStarts.push({ id: p.id, name: p.name }));
    const result = await agent.run('go');
    expect(result.status).toBe('done');
    expect(toolStarts).toEqual([{ id: 'u1', name: 'echo' }]);
  });

  it('preserves partial assistant text when aborted mid-stream', async () => {
    // Custom streaming provider that yields a few text deltas, then waits
    // long enough for the abort to fire mid-stream.
    const ctrlBox: { current?: AbortController } = {};
    const provider = {
      id: 'partial-mock',
      capabilities: {
        tools: false,
        parallelTools: false,
        vision: false,
        streaming: true,
        promptCache: false,
        systemPrompt: true,
        jsonMode: false,
        maxContext: 200_000,
        cacheControl: 'none' as const,
      },
      async *stream(_req: { model: string }, opts: { signal: AbortSignal }) {
        yield { type: 'message_start', model: 'm' };
        yield { type: 'text_delta', text: 'partial ' };
        yield { type: 'text_delta', text: 'answer' };
        // Abort happens here
        ctrlBox.current?.abort();
        // Wait a tick so the abort propagates before the next yield
        await new Promise((r) => setImmediate(r));
        if (opts.signal.aborted) throw new DOMException('aborted', 'AbortError');
        yield { type: 'text_delta', text: ' that should not appear' };
        yield { type: 'message_stop', stopReason: 'end_turn', usage: { input: 5, output: 3 } };
      },
      async complete() {
        throw new Error('unused');
      },
    } as never as MockProvider;
    const { agent, ctx, tmp } = await buildAgent(provider);
    cleanupDirs.push(tmp);
    const ctrl = new AbortController();
    ctrlBox.current = ctrl;
    const deltas: string[] = [];
    agent.events.on('provider.text_delta', (p) => deltas.push(p.text));
    const result = await agent.run('hi', { signal: ctrl.signal });
    expect(result.status).toBe('aborted');
    expect(result.finalText).toBe('partial answer');
    expect(deltas.join('')).toBe('partial answer');
    // Partial assistant message must be in the transcript so the next turn
    // has the context.
    const last = ctx.messages[ctx.messages.length - 1];
    expect(last?.role).toBe('assistant');
    const firstBlock = Array.isArray(last?.content) ? last.content[0] : undefined;
    expect(firstBlock).toMatchObject({ type: 'text', text: 'partial answer' });
  });

  it('an abort that severs a provider request reports AGENT_ABORTED, not the provider error', async () => {
    // The severed request throws a recoverable provider error. Carried as the
    // run's error, surfaces read the stop as a transient provider failure (the
    // WebUI armed its auto-continue countdown on it).
    const ctrlBox: { current?: AbortController } = {};
    const provider = {
      id: 'severed-mock',
      capabilities: {
        tools: false,
        parallelTools: false,
        vision: false,
        streaming: false,
        promptCache: false,
        systemPrompt: true,
        jsonMode: false,
        maxContext: 200_000,
        cacheControl: 'none' as const,
      },
      async complete() {
        ctrlBox.current?.abort();
        await new Promise((r) => setImmediate(r));
        throw new ProviderError('request severed HTTP 503', 503, true, 'severed-mock');
      },
    } as never as MockProvider;
    const { agent, tmp } = await buildAgent(provider);
    cleanupDirs.push(tmp);
    const ctrl = new AbortController();
    ctrlBox.current = ctrl;
    const result = await agent.run('hi', { signal: ctrl.signal });
    expect(result.status).toBe('aborted');
    expect(result.error?.code).toBe('AGENT_ABORTED');
    expect(result.error?.recoverable).toBe(false);
    expect(ProviderError.isProviderError(result.error?.cause)).toBe(true);
  });

  it('drains context abort hooks on normal completion', async () => {
    const provider = new StreamingMockProvider([
      { content: [{ type: 'text', text: 'ok' }], stopReason: 'end_turn' },
    ]);
    const { agent, ctx, tmp } = await buildAgent(provider as never as MockProvider);
    cleanupDirs.push(tmp);
    let hookFired = false;
    ctx.registerAbortHook(() => {
      hookFired = true;
    });
    await agent.run('hi');
    expect(hookFired).toBe(true);
  });

  it('serialises object tool results as JSON', async () => {
    const objTool: Tool = {
      name: 'objres',
      description: '',
      inputSchema: { type: 'object' },
      permission: 'auto',
      mutating: false,
      async execute() {
        return { foo: 1, bar: ['a', 'b'] };
      },
    };
    const provider = new MockProvider([
      {
        content: [{ type: 'tool_use', id: 'u1', name: 'objres', input: {} }],
        stopReason: 'tool_use',
      },
      { content: [{ type: 'text', text: 'k' }], stopReason: 'end_turn' },
    ]);
    const { agent, tmp } = await buildAgent(provider, [objTool]);
    cleanupDirs.push(tmp);
    const result = await agent.run('go');
    expect(result.status).toBe('done');
  });

  it('emits provider.retry on retryable ProviderError and recovers', async () => {
    class FlakyProvider implements Provider {
      readonly id = 'flaky';
      readonly capabilities: Capabilities = {
        tools: false,
        parallelTools: false,
        vision: false,
        streaming: false,
        promptCache: false,
        systemPrompt: true,
        jsonMode: false,
        maxContext: 100_000,
        cacheControl: 'none',
        reasoning: false,
      };
      calls = 0;
      async complete(req: Request): Promise<Response> {
        this.calls++;
        if (this.calls === 1) {
          throw new ProviderError('flaky HTTP 529', 529, true, 'flaky', {
            body: {
              type: 'overloaded_error',
              message: 'High traffic detected. Upgrade for highspeed model.',
              requestId: '06534785201de9c0',
            },
          });
        }
        return {
          content: [{ type: 'text', text: 'recovered' }],
          stopReason: 'end_turn',
          usage: { input: 1, output: 1 },
          model: req.model,
        };
      }
      // biome-ignore lint/correctness/useYield: stub
      async *stream(): AsyncIterable<StreamEvent> {
        throw new Error('not used');
      }
    }
    const provider = new FlakyProvider();
    const { agent, tmp, ctx } = await buildAgent(provider as never as MockProvider);
    cleanupDirs.push(tmp);
    // Override retry policy to a near-zero delay so the test runs fast.
    (agent as never as { container: Container }).container.override(TOKENS.RetryPolicy, () => ({
      shouldRetry: (err: Error | ProviderError, attempt: number) =>
        err instanceof ProviderError && err.retryable && attempt < 3,
      delayMs: () => 1,
      maxAttempts: () => 3,
    }));
    // Replace the context's provider with our flaky one.
    (ctx as never as { provider: Provider }).provider = provider;

    const retries: Array<{
      providerId: string;
      attempt: number;
      status: number;
      description: string;
    }> = [];
    const errors: Array<{ providerId: string; status: number; description: string }> = [];
    agent.events.on('provider.retry', (e) => retries.push(e));
    agent.events.on('provider.error', (e) => errors.push(e));

    const result = await agent.run('ping');
    expect(result.status).toBe('done');
    expect(provider.calls).toBe(2);
    expect(retries).toHaveLength(1);
    expect(retries[0]?.providerId).toBe('flaky');
    expect(retries[0]?.status).toBe(529);
    expect(retries[0]?.attempt).toBe(1);
    expect(retries[0]?.description).toContain('overloaded (529)');
    expect(retries[0]?.description).toContain('High traffic detected');
    expect(errors).toHaveLength(0);
  });

  it('emits tool.executed with truncated output preview', async () => {
    const longOutput = 'A'.repeat(2000);
    const echo: Tool = {
      name: 'echo',
      description: 'returns big string',
      inputSchema: { type: 'object', properties: { text: { type: 'string' } } },
      permission: 'auto',
      mutating: false,
      async execute() {
        return longOutput;
      },
    };
    const provider = new MockProvider([
      {
        content: [{ type: 'tool_use', id: 'u1', name: 'echo', input: { text: 'big' } }],
        stopReason: 'tool_use',
      },
      { content: [{ type: 'text', text: 'ok' }], stopReason: 'end_turn' },
    ]);
    const { agent, tmp } = await buildAgent(provider, [echo]);
    cleanupDirs.push(tmp);

    const executed: Array<{
      name: string;
      output?: string | undefined;
      input?: unknown | undefined;
      ok: boolean;
      mutating?: boolean | undefined;
    }> = [];
    agent.events.on('tool.executed', (e) => {
      executed.push({
        name: e.name,
        output: e.output,
        input: e.input,
        ok: e.ok,
        mutating: e.mutating,
      });
    });

    const result = await agent.run('go');
    expect(result.status).toBe('done');
    expect(executed).toHaveLength(1);
    expect(executed[0]?.name).toBe('echo');
    expect(executed[0]?.input).toEqual({ text: 'big' });
    expect(executed[0]?.mutating).toBe(false);
    // Capped at 400 with trailing ellipsis.
    expect(executed[0]?.output?.length).toBe(400);
    expect(executed[0]?.output?.endsWith('…')).toBe(true);
  });

  it('gives diff-producing tools a larger event-preview cap (no mid-diff …)', async () => {
    // A file-mutating tool's output is a unified diff the UIs render as a
    // colored diff block. The default 400-char cap would slice the last
    // visible diff line mid-word; edit/write/replace/patch/diff get a much
    // larger budget so the shown hunk survives intact.
    // Kept under the serializer's 260-line compaction threshold so the full
    // body is emitted — ~50 lines × ~30 chars is well past the 400-char
    // default cap but nowhere near the raised diff cap.
    const bigDiff = ['--- a/foo.ts', '+++ b/foo.ts', '@@ -1,1 +1,50 @@']
      .concat(Array.from({ length: 50 }, (_, i) => `+line ${i} ${'x'.repeat(20)}`))
      .join('\n');
    const edit: Tool = {
      name: 'edit',
      description: 'returns a big diff',
      inputSchema: { type: 'object', properties: { path: { type: 'string' } } },
      permission: 'auto',
      mutating: true,
      async execute() {
        return { path: 'foo.ts', replacements: 1, diff: bigDiff };
      },
    };
    const provider = new MockProvider([
      {
        content: [{ type: 'tool_use', id: 'u1', name: 'edit', input: { path: 'foo.ts' } }],
        stopReason: 'tool_use',
      },
      { content: [{ type: 'text', text: 'ok' }], stopReason: 'end_turn' },
    ]);
    const { agent, tmp } = await buildAgent(provider, [edit]);
    cleanupDirs.push(tmp);

    const executed: Array<{ name: string; output: string | undefined }> = [];
    agent.events.on('tool.executed', (e) => {
      executed.push({ name: e.name, output: e.output });
    });

    const result = await agent.run('go');
    expect(result.status).toBe('done');
    expect(executed).toHaveLength(1);
    // Well beyond the 400-char default — the diff body is preserved.
    expect(executed[0]?.output?.length ?? 0).toBeGreaterThan(1000);
    expect(executed[0]?.output).toContain('line 0 ');
  });
});
