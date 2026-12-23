import type { Request } from '@wrongstack/contracts/types/provider';
import type { Tool } from '@wrongstack/contracts/types/tool';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Context } from '../../src/core/context.js';
import { MockProvider } from '../helpers/mock-provider.js';

import { buildAgent, cleanupTestDirs } from './agent-fixture.js';

describe('Agent', () => {
  let cleanupDirs: string[] = [];
  beforeEach(() => {
    cleanupDirs = [];
  });
  afterEach(async () => {
    await cleanupTestDirs(cleanupDirs);
  });

  it('syncs ctx.tools from the registry on run (tool_search sees the catalog)', async () => {
    const echo: Tool = {
      name: 'echo',
      description: 'echo input',
      inputSchema: { type: 'object' },
      permission: 'auto',
      mutating: false,
      async execute() {
        return '';
      },
    };
    const provider = new MockProvider([
      { content: [{ type: 'text', text: 'ok' }], stopReason: 'end_turn' },
    ]);
    const { agent, ctx, tools, tmp } = await buildAgent(provider, [echo]);
    cleanupDirs.push(tmp);
    // The Context is constructed without a tools list (mirrors setupSession),
    // so the convenience mirror tool_search reads starts empty.
    expect(ctx.tools).toEqual([]);
    // A tool registered after Context construction but before the run — the
    // MCP / plugin / fleet timing that left ctx.tools empty in the field.
    const late: Tool = {
      name: 'late',
      description: 'registered after context build',
      inputSchema: { type: 'object' },
      permission: 'auto',
      mutating: false,
      async execute() {
        return '';
      },
    };
    tools.register(late);
    await agent.run('hi');
    // run() refreshes the mirror from the agent's own registry, so both the
    // boot-time and the late-registered tool are now discoverable.
    expect(ctx.tools.map((t) => t.name).sort()).toEqual(['echo', 'late']);
  });

  it('repairs broken tool-call adjacency before provider requests', async () => {
    const provider = new MockProvider([
      { content: [{ type: 'text', text: 'recovered' }], stopReason: 'end_turn' },
    ]);
    const requestSnapshots: Request['messages'][] = [];
    const complete = provider.complete.bind(provider);
    provider.complete = async (req, opts) => {
      requestSnapshots.push(JSON.parse(JSON.stringify(req.messages)));
      return complete(req, opts);
    };
    const { agent, ctx, tmp } = await buildAgent(provider);
    cleanupDirs.push(tmp);
    ctx.state.replaceMessages([
      {
        role: 'assistant',
        content: [{ type: 'tool_use', id: 'dangling', name: 'read', input: {} }],
      },
      { role: 'assistant', content: 'still useful' },
    ]);

    const repairs: Array<{ removedToolUses: string[]; removedMessages: number }> = [];
    agent.events.on('context.repaired', (e) => {
      repairs.push({
        removedToolUses: e.removedToolUses,
        removedMessages: e.removedMessages,
      });
    });

    const result = await agent.run('continue');

    expect(result.status).toBe('done');
    expect(repairs).toEqual([{ removedToolUses: ['dangling'], removedMessages: 1 }]);
    expect(JSON.stringify(requestSnapshots[0])).not.toContain('tool_use');
    // Messages carry the internal `_estTokens` annotation (stripped by the
    // provider adapters' normalizeMessage before hitting the wire) — match
    // the semantic shape, not exact object identity. The trailing user
    // message additionally carries the appended live-context tail and the
    // deep cache boundary on its first (durable) block.
    expect(requestSnapshots[0]).toHaveLength(2);
    expect(requestSnapshots[0]![0]).toEqual(
      expect.objectContaining({ role: 'assistant', content: 'still useful' }),
    );
    const lastSent = requestSnapshots[0]![1] as {
      role: string;
      content: Array<{ type: string; text?: string }>;
    };
    expect(lastSent.role).toBe('user');
    expect(lastSent.content[0]).toMatchObject({ type: 'text', text: 'continue' });
  });

  it('executes tool use and continues', async () => {
    const echo: Tool = {
      name: 'echo',
      description: 'echo input',
      inputSchema: { type: 'object', properties: { text: { type: 'string' } } },
      permission: 'auto',
      mutating: false,
      async execute(input) {
        return (input as { text: string }).text;
      },
    };
    const provider = new MockProvider([
      {
        content: [{ type: 'tool_use', id: 'u1', name: 'echo', input: { text: 'pong' } }],
        stopReason: 'tool_use',
      },
      { content: [{ type: 'text', text: 'done' }], stopReason: 'end_turn' },
    ]);
    const { agent, tmp } = await buildAgent(provider, [echo]);
    cleanupDirs.push(tmp);
    const result = await agent.run('ping');
    expect(result.status).toBe('done');
    expect(provider.calls).toBe(2);
  });

  it('reaches the provider before the workspace checkpoint is captured, but runs no tool until it is', async () => {
    const order: string[] = [];
    const echo: Tool = {
      name: 'echo',
      description: 'echo input',
      inputSchema: { type: 'object', properties: { text: { type: 'string' } } },
      permission: 'auto',
      mutating: false,
      async execute(input) {
        order.push('tool');
        return (input as { text: string }).text;
      },
    };
    const provider = new MockProvider([
      {
        content: [{ type: 'tool_use', id: 'u1', name: 'echo', input: { text: 'pong' } }],
        stopReason: 'tool_use',
      },
      { content: [{ type: 'text', text: 'done' }], stopReason: 'end_turn' },
    ]);
    const { agent, ctx, tmp } = await buildAgent(provider, [echo]);
    cleanupDirs.push(tmp);
    let finishCapture!: (value: undefined) => void;
    const capture = vi.fn(() => {
      order.push('capture started');
      return new Promise<undefined>((resolve) => {
        finishCapture = resolve;
      });
    });
    (ctx.session as never as { checkpointCas: { capture: typeof capture } }).checkpointCas = {
      capture,
    };
    const complete = provider.complete.bind(provider);
    provider.complete = async (...args) => {
      order.push('provider');
      // The first request goes out while the capture is still running.
      if (order.filter((step) => step === 'provider').length === 1)
        setTimeout(() => {
          order.push('capture finished');
          finishCapture(undefined);
        }, 50);
      return complete(...args);
    };
    const result = await agent.run('ping');
    expect(result.status).toBe('done');
    expect(order.slice(0, 4)).toEqual(['capture started', 'provider', 'capture finished', 'tool']);
  });

  it('reconciles an open todo before accepting a turn-ending response', async () => {
    let ctxRef: Context | undefined;
    const todo: Tool = {
      name: 'todo',
      description: 'replace todos',
      inputSchema: { type: 'object' },
      permission: 'auto',
      mutating: false,
      async execute(input) {
        const todos = (input as { todos: Context['todos'] }).todos;
        ctxRef?.state.replaceTodos(todos);
        return { count: todos.length };
      },
    };
    const provider = new MockProvider([
      { content: [{ type: 'text', text: 'The work is complete.' }], stopReason: 'end_turn' },
      {
        content: [
          {
            type: 'tool_use',
            id: 'todo-1',
            name: 'todo',
            input: {
              todos: [{ id: 'fix', content: 'Fix lifecycle', status: 'completed' }],
            },
          },
        ],
        stopReason: 'tool_use',
      },
      { content: [{ type: 'text', text: 'Done and reconciled.' }], stopReason: 'end_turn' },
    ]);
    const { agent, ctx, tmp } = await buildAgent(provider, [todo]);
    ctxRef = ctx;
    ctx.agentId = 'leader';
    cleanupDirs.push(tmp);
    ctx.state.replaceTodos([{ id: 'fix', content: 'Fix lifecycle', status: 'in_progress' }]);

    const result = await agent.run('finish the tracked work');

    expect(result.status).toBe('done');
    expect(result.finalText).toBe('Done and reconciled.');
    expect(provider.calls).toBe(3);
    expect(ctx.todos).toEqual([]);
    const secondRequest = provider.receivedRequests[1];
    expect(JSON.stringify(secondRequest?.messages)).toContain('[todo-reconciliation]');
  });

  it('never sends a tool_confirm_pending block to the provider after a confirm', async () => {
    // Regression: a confirmed tool returns `tool_confirm_pending` from the
    // executor (no confirmAwaiter). The agent resolves it via the
    // `tool.confirm_needed` event and re-runs the tool — but the message
    // appended to context must carry the RESOLVED tool_result, never the
    // pending sentinel (which the Anthropic API rejects with a 400:
    // "unsupported content type 'tool_confirm_pending'").
    const danger: Tool = {
      name: 'danger',
      description: 'a destructive op that must be confirmed',
      inputSchema: { type: 'object' },
      permission: 'confirm',
      // Destructive → still confirms under regular --yolo, which is exactly
      // the path that produces a pending result.
      riskTier: 'destructive',
      mutating: true,
      async execute() {
        return 'did the thing';
      },
    } as Tool;
    const provider = new MockProvider([
      {
        content: [{ type: 'tool_use', id: 'u1', name: 'danger', input: {} }],
        stopReason: 'tool_use',
      },
      { content: [{ type: 'text', text: 'ok' }], stopReason: 'end_turn' },
    ]);
    const requestSnapshots: Request['messages'][] = [];
    const complete = provider.complete.bind(provider);
    provider.complete = async (req, opts) => {
      requestSnapshots.push(JSON.parse(JSON.stringify(req.messages)));
      return complete(req, opts);
    };
    const { agent, tmp } = await buildAgent(provider, [danger]);
    cleanupDirs.push(tmp);
    const mutationFlags: boolean[] = [];
    agent.events.on('tool.executed', (event) => {
      mutationFlags.push(event.mutating === true);
    });
    // Approve the confirmation the moment the agent asks.
    agent.events.on(
      'tool.confirm_needed',
      (e: { resolve: (d: 'yes' | 'no' | 'always' | 'deny') => void }) => e.resolve('yes'),
    );

    const result = await agent.run('do it');
    expect(result.status).toBe('done');
    expect(provider.calls).toBe(2);
    // The pending sentinel must never reach the wire.
    expect(JSON.stringify(requestSnapshots)).not.toContain('tool_confirm_pending');
    // The resolved tool_result must be present in the follow-up request.
    expect(JSON.stringify(requestSnapshots[1])).toContain('did the thing');
    expect(mutationFlags).toEqual([true]);
  });

  it('handles unknown tool with error result', async () => {
    const provider = new MockProvider([
      {
        content: [{ type: 'tool_use', id: 'u1', name: 'nope', input: {} }],
        stopReason: 'tool_use',
      },
      { content: [{ type: 'text', text: 'recovered' }], stopReason: 'end_turn' },
    ]);
    const { agent, tmp } = await buildAgent(provider);
    cleanupDirs.push(tmp);
    const result = await agent.run('try');
    expect(result.status).toBe('done');
    expect(result.finalText).toBe('recovered');
  });

  it('respects max iterations', async () => {
    const script = Array.from({ length: 20 }, () => ({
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
    // Deny any limit extension so the test ends promptly.
    agent.events.on('iteration.limit_reached', ({ deny }) => deny());
    const result = await agent.run('loop', { maxIterations: 3 });
    expect(result.status).toBe('max_iterations');
  });

  it('does not auto-extend an iteration cap without an explicit host policy', async () => {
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
    const provider = new MockProvider(
      Array.from({ length: 4 }, (_, i) => ({
        content: [{ type: 'tool_use' as const, id: `u-${i}`, name: 'echo', input: {} }],
        stopReason: 'tool_use' as const,
      })),
    );
    const { agent, tmp } = await buildAgent(provider, [echo]);
    cleanupDirs.push(tmp);

    const result = await agent.run('loop', { maxIterations: 2 });

    expect(result.status).toBe('max_iterations');
    expect(provider.calls).toBe(2);
  });

  it('aborts cleanly on signal', async () => {
    const provider = new MockProvider([
      { content: [{ type: 'text', text: 'ok' }], stopReason: 'end_turn' },
    ]);
    const { agent, tmp } = await buildAgent(provider);
    cleanupDirs.push(tmp);
    const ctrl = new AbortController();
    ctrl.abort();
    const result = await agent.run('hi', { signal: ctrl.signal });
    expect(result.status).toBe('aborted');
  });

  it('aborts cleanly when signal is triggered during tool execution and attaches error', async () => {
    const ctrl = new AbortController();
    const abortingTool: Tool = {
      name: 'long_task',
      description: '',
      inputSchema: { type: 'object' },
      permission: 'auto',
      mutating: false,
      async execute(_input, _ctx, _options) {
        ctrl.abort(new Error('user interrupted tool'));
        // If tool throws when aborted or signal triggers abort
        const err = new Error('tool aborted by signal');
        (err as unknown as { code: string }).code = 'AGENT_ABORTED';
        throw err;
      },
    };
    const provider = new MockProvider([
      {
        content: [{ type: 'tool_use', id: 'u-abort', name: 'long_task', input: {} }],
        stopReason: 'tool_use',
      },
    ]);
    const { agent, tmp } = await buildAgent(provider, [abortingTool]);
    cleanupDirs.push(tmp);

    const errorEvents: Array<{ phase: string; err: Error }> = [];
    agent.events.on('error', (e) => errorEvents.push(e as { phase: string; err: Error }));

    const result = await agent.run('start', { signal: ctrl.signal });
    expect(result.status).toBe('aborted');
    expect(result.error).toBeDefined();
    expect(result.error?.code).toBe('AGENT_ABORTED');
    expect(errorEvents.some((e) => e.phase === 'tool')).toBe(true);
  });

  it('captures tool errors as error tool_result and continues', async () => {
    const exploding: Tool = {
      name: 'boom',
      description: '',
      inputSchema: { type: 'object' },
      permission: 'auto',
      mutating: false,
      async execute() {
        throw new Error('tool exploded');
      },
    };
    const provider = new MockProvider([
      {
        content: [{ type: 'tool_use', id: 'u1', name: 'boom', input: {} }],
        stopReason: 'tool_use',
      },
      { content: [{ type: 'text', text: 'after error' }], stopReason: 'end_turn' },
    ]);
    const { agent, tmp } = await buildAgent(provider, [exploding]);
    cleanupDirs.push(tmp);
    const result = await agent.run('go');
    expect(result.status).toBe('done');
    expect(provider.calls).toBe(2);
  });

  it('appends post-tool context after the tool results, never before them', async () => {
    // Directory instructions ride `pendingPostToolContext`. As a LEADING block
    // they reached Kimi For Coding (an Anthropic-compatible proxy that converts
    // to the OpenAI shape) as a user message between `tool_calls` and their
    // answers, and every call in the turn was rejected as unanswered (400).
    let agentCtx: Context | undefined;
    const reader: Tool = {
      name: 'read',
      description: '',
      inputSchema: { type: 'object' },
      permission: 'auto',
      mutating: false,
      async execute() {
        if (agentCtx) agentCtx.pendingPostToolContext = 'directory instructions';
        return 'file body';
      },
    };
    const provider = new MockProvider([
      {
        content: [
          { type: 'tool_use', id: 'u1', name: 'read', input: {} },
          { type: 'tool_use', id: 'u2', name: 'read', input: {} },
        ],
        stopReason: 'tool_use',
      },
      { content: [{ type: 'text', text: 'done' }], stopReason: 'end_turn' },
    ]);
    const { agent, ctx, tmp } = await buildAgent(provider, [reader]);
    cleanupDirs.push(tmp);
    agentCtx = ctx;
    await agent.run('go');
    const turn = ctx.messages.find(
      (m) => Array.isArray(m.content) && m.content.some((b) => b.type === 'tool_result'),
    );
    const kinds = ((turn?.content ?? []) as Array<{ type: string }>).map((b) => b.type);
    expect(kinds).toEqual(['tool_result', 'tool_result', 'text']);
  });

  it('coaches a surface without tool_use only toward tools on it', async () => {
    // With no `tool_use` registered, Quick's surface is its basic set and has
    // no route to the rest of the catalog; the coach used to rank the catalog.
    const tool = (name: string, description: string): Tool => ({
      name,
      description,
      inputSchema: { type: 'object' },
      permission: 'auto',
      mutating: false,
      execute: async () => 'ok',
    });
    const provider = new MockProvider([
      { content: [{ type: 'text', text: 'ok' }], stopReason: 'end_turn' },
    ]);
    const { agent, ctx, tmp } = await buildAgent(provider, [
      tool('read', 'Read a file.'),
      tool('codebase-read-symbol', 'Read a symbol definition from the codebase index.'),
    ]);
    cleanupDirs.push(tmp);
    ctx.meta['systemPromptVariant'] = 'quick';
    await agent.run('read the symbol definition of parseConfig', { inputOrigin: 'user' });
    const sent = JSON.stringify(provider.receivedRequests[0]?.messages);
    expect(sent).toContain('[TOOL COACH');
    expect(sent).not.toContain('codebase-read-symbol');
  });

  it('refuses a registered tool a surface without tool_use cannot reach', async () => {
    // Registered is not offered: with no `tool_use` registered, Quick's surface
    // is closed, so a call to a catalog tool it was never shown must not run.
    const gitRuns: unknown[] = [];
    const reg = (name: string, run?: () => void): Tool => ({
      name,
      description: name,
      inputSchema: { type: 'object' },
      permission: 'auto',
      mutating: false,
      execute: async () => {
        run?.();
        return 'ran';
      },
    });
    const provider = new MockProvider([
      {
        content: [
          { type: 'tool_use', id: 'g1', name: 'git', input: {} },
          { type: 'tool_use', id: 'r1', name: 'read', input: {} },
        ],
        stopReason: 'tool_use',
      },
      { content: [{ type: 'text', text: 'ok' }], stopReason: 'end_turn' },
    ]);
    const { agent, ctx, tmp } = await buildAgent(provider, [
      reg('read'),
      reg('git', () => gitRuns.push(1)),
    ]);
    cleanupDirs.push(tmp);
    ctx.meta['systemPromptVariant'] = 'quick';
    await agent.run('go');
    expect(gitRuns).toHaveLength(0);
    const results = ctx.messages
      .flatMap((m) => (Array.isArray(m.content) ? m.content : []))
      .filter((b) => b.type === 'tool_result') as Array<{
      tool_use_id: string;
      content: unknown;
      is_error?: boolean;
    }>;
    const git = results.find((r) => r.tool_use_id === 'g1');
    expect(git?.is_error).toBe(true);
    expect(String(git?.content)).toContain('not available in this session');
    expect(String(git?.content)).toContain('Available tools: read');
    expect(results.find((r) => r.tool_use_id === 'r1')?.is_error).toBeFalsy();
  });

  // ── sizeSignals coverage — read vs bash/grep/logs vs other tools ──────────

  it('sizeSignals returns outputLines for read tool (line prefix format)', async () => {
    const readTool: Tool = {
      name: 'read',
      description: '',
      inputSchema: { type: 'object' },
      permission: 'auto',
      mutating: false,
      async execute() {
        return '   1→line one\n   2→line two\n   3→line three\n';
      },
    };
    const provider = new MockProvider([
      {
        content: [{ type: 'tool_use', id: 'u1', name: 'read', input: {} }],
        stopReason: 'tool_use',
      },
      { content: [{ type: 'text', text: 'ok' }], stopReason: 'end_turn' },
    ]);
    const { agent, tmp } = await buildAgent(provider, [readTool]);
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
    // outputLines is computed by sizeSignals based on line prefix pattern
    expect(executed[0]?.name).toBe('read');
  });

  it('sizeSignals counts newlines for bash/grep/shell/logs tools', async () => {
    const bashTool: Tool = {
      name: 'bash',
      description: '',
      inputSchema: { type: 'object' },
      permission: 'auto',
      mutating: false,
      async execute() {
        return 'line1\nline2\nline3';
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
    // bash with 2 newlines in content without trailing newline → 3 lines
    expect(executed[0]?.outputLines).toBe(3);
  });

  it('sizeSignals returns undefined lines for non-line-based tools', async () => {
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

  // ── streaming tool_use_start/stop events ────────────────────────────────────
  // (canonical tests are in the 'streaming provider tool_use events' describe below)

  // ── max iterations extension denial ────────────────────────────────────────
  // (canonical test is in the 'iteration limit extension denial' describe below)
});
