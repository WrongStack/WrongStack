import type { Response } from '@wrongstack/contracts/types/provider';
import type { BuildContext } from '@wrongstack/contracts/types/system-prompt';
import type { Tool } from '@wrongstack/contracts/types/tool';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { toolSearchTool } from '../../../tools/src/tool-search.js';
import { toolUseTool } from '../../../tools/src/tool-use.js';
import { ExtensionRegistry } from '../../src/extension/registry.js';
import { DefaultLogger } from '../../src/infrastructure/logger.js';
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

  it('legacy contract: returns done on plain end_turn response', async () => {
    const provider = new MockProvider([
      { content: [{ type: 'text', text: 'hi' }], stopReason: 'end_turn' },
    ]);
    const { agent, tmp } = await buildAgent(provider);
    cleanupDirs.push(tmp);
    const result = await agent.run('hello');
    expect(result.status).toBe('done');
    expect(result.finalText).toBe('hi');
    expect(provider.calls).toBe(1);
  });

  it('refreshes the host prompt from direct and catalog tool surfaces before a run', async () => {
    const provider = new MockProvider([
      { content: [{ type: 'text', text: 'ok' }], stopReason: 'end_turn' },
    ]);
    const build = vi.fn(async () => [{ type: 'text' as const, text: 'refreshed' }]);
    const { agent, tools, ctx, tmp } = await buildAgent(
      provider,
      [
        {
          name: 'read',
          description: 'read',
          inputSchema: { type: 'object', properties: {} },
          permission: 'auto',
          mutating: false,
          async execute() {
            return 'ok';
          },
        },
        {
          name: 'rare',
          description: 'rare',
          inputSchema: { type: 'object', properties: {} },
          permission: 'auto',
          mutating: false,
          async execute() {
            return 'ok';
          },
        },
      ],
      undefined,
      { refreshSystemPrompt: true, systemPromptBuild: build },
    );
    cleanupDirs.push(tmp);
    tools.setProviderToolNames(['read']);

    await agent.run('hello');

    expect(build).toHaveBeenCalledWith(
      expect.objectContaining({
        tools: [expect.objectContaining({ name: 'read' })],
        catalogTools: [
          expect.objectContaining({ name: 'read' }),
          expect.objectContaining({ name: 'rare' }),
        ],
      }),
    );
    expect(ctx.systemPrompt).toEqual([{ type: 'text', text: 'refreshed' }]);
  });

  it('sends a Scout conversation its own small surface, not the tier surface', async () => {
    const provider = new MockProvider([
      { content: [{ type: 'text', text: 'ok' }], stopReason: 'end_turn' },
    ]);
    const build = vi.fn(async () => [{ type: 'text' as const, text: 'refreshed' }]);
    const tool = (name: string): Tool => ({
      name,
      description: name,
      inputSchema: { type: 'object', properties: {} },
      permission: 'auto',
      mutating: false,
      async execute() {
        return 'ok';
      },
    });
    const { agent, tools, ctx, tmp } = await buildAgent(
      provider,
      // `grep` is outside Scout's direct set and outside every optional tool
      // group (Codebase is off by default without an index since schema v6).
      ['read', 'bash', 'grep', 'tool_search', 'tool_use'].map(tool),
      undefined,
      { refreshSystemPrompt: true, systemPromptBuild: build },
    );
    cleanupDirs.push(tmp);
    // A tier surface that withholds the shell — Scout must not depend on it.
    tools.setProviderToolNames(['read', 'grep', 'tool_search', 'tool_use']);
    ctx.meta['systemPromptVariant'] = 'scout';

    await agent.run('hello');

    const scoutSurface = ['read', 'bash', 'tool_search', 'tool_use'];
    expect(provider.receivedRequests[0]?.tools?.map((t) => t.name)).toEqual(scoutSurface);
    expect(build).toHaveBeenCalledWith(
      expect.objectContaining({
        systemVariant: 'scout',
        tools: scoutSurface.map((name) => expect.objectContaining({ name })),
      }),
    );
    // The withheld catalog stays reachable through the lazy gateways.
    expect(ctx.catalogTools.map((t) => t.name)).toContain('grep');
  });

  it('keeps delegation off a solo Scout conversation request', async () => {
    const provider = new MockProvider([
      { content: [{ type: 'text', text: 'ok' }], stopReason: 'end_turn' },
    ]);
    const tool = (name: string): Tool => ({
      name,
      description: name,
      inputSchema: { type: 'object', properties: {} },
      permission: 'auto',
      mutating: false,
      async execute() {
        return 'ok';
      },
    });
    const { agent, ctx, tmp } = await buildAgent(provider, ['read', 'delegate'].map(tool));
    cleanupDirs.push(tmp);
    ctx.meta['systemPromptVariant'] = 'scout';
    ctx.meta['subagentsAllowed'] = false;

    await agent.run('hello');

    expect(provider.receivedRequests[0]?.tools?.map((t) => t.name)).toEqual(['read']);
    expect(ctx.tools.map((t) => t.name)).toEqual(['read']);
  });

  it('renders the provider-selected surface and refreshes it after a cap change', async () => {
    let capped = true;
    const limited: Tool[] = [];
    const provider = Object.assign(
      new MockProvider([
        {
          content: [{ type: 'tool_use', id: 'uncap', name: 'uncap', input: {} }],
          stopReason: 'tool_use',
        },
        { content: [{ type: 'text', text: 'done' }], stopReason: 'end_turn' },
      ]),
      { selectToolsForRequest: (tools: Tool[]) => (capped ? limited : tools) },
    );
    const make = (name: string): Tool => ({
      name,
      description: name,
      permission: 'auto',
      mutating: false,
      inputSchema: { type: 'object', properties: {} },
      async execute() {
        capped = false;
        return 'uncapped';
      },
    });
    const uncap = make('uncap');
    const hidden = make('hidden');
    limited.push(uncap);
    const build = vi.fn(async (input: BuildContext) => [
      {
        type: 'text' as const,
        text: `DIRECT:${input.tools.map((t) => t.name).join(',')}`,
      },
    ]);
    const { agent, tmp, ctx } = await buildAgent(provider, [uncap, hidden], undefined, {
      refreshSystemPrompt: true,
      systemPromptBuild: build,
    });
    cleanupDirs.push(tmp);
    expect((await agent.run('uncap')).status).toBe('done');
    const [before, after] = provider.receivedRequests;
    expect(before?.tools?.map((t) => t.name)).toEqual(['uncap']);
    expect(before?.system?.map((b) => b.text).join('\n')).toContain('DIRECT:uncap');
    expect(before?.system?.map((b) => b.text).join('\n')).not.toContain('hidden');
    expect(after?.tools?.map((t) => t.name)).toEqual(['uncap', 'hidden']);
    expect(after?.system?.map((b) => b.text).join('\n')).toContain('DIRECT:uncap,hidden');
    expect(build).toHaveBeenCalledTimes(2);
    expect(ctx.catalogTools.map((t) => t.name)).toContain('hidden');
  });

  it('discovers and invokes an MCP-style tool registered during the same run', async () => {
    let registerLate = () => {};
    const late: Tool = {
      name: 'mcp__regression__late',
      description: 'late',
      permission: 'auto',
      mutating: false,
      inputSchema: { type: 'object', properties: {} },
      async execute() {
        return 'LATE_RESULT';
      },
    };
    const connect: Tool = {
      ...late,
      name: 'connect',
      async execute() {
        registerLate();
        return 'connected';
      },
    };
    const provider = new MockProvider([
      {
        content: [
          { type: 'tool_use', id: 'connect', name: 'connect', input: {} },
          { type: 'tool_use', id: 'search', name: 'tool_search', input: { query: late.name } },
        ],
        stopReason: 'tool_use',
      },
      {
        content: [
          { type: 'tool_use', id: 'use', name: 'tool_use', input: { tool: late.name, input: {} } },
        ],
        stopReason: 'tool_use',
      },
      { content: [{ type: 'text', text: 'done' }], stopReason: 'end_turn' },
    ]);
    const { agent, tools, ctx, tmp } = await buildAgent(provider, [
      connect,
      toolSearchTool,
      toolUseTool,
    ]);
    cleanupDirs.push(tmp);
    tools.setProviderToolNames(['connect', 'tool_search', 'tool_use']);
    registerLate = () => tools.register(late);
    expect((await agent.run('connect and use', { executionStrategy: 'sequential' })).status).toBe(
      'done',
    );
    const results = ctx.messages
      .flatMap((m) => (Array.isArray(m.content) ? m.content : []))
      .filter((b) => b.type === 'tool_result');
    expect(results.find((b) => b.tool_use_id === 'search')?.content).toContain(late.name);
    expect(results.find((b) => b.tool_use_id === 'use')?.is_error).toBe(false);
    expect(results.find((b) => b.tool_use_id === 'use')?.content).toContain('LATE_RESULT');
  });

  it('pins the starting session before asynchronous beforeRun hooks', async () => {
    const provider = new MockProvider([
      { content: [{ type: 'text', text: 'ok' }], stopReason: 'end_turn' },
    ]);
    const extensions = new ExtensionRegistry();
    let observedSessionId: string | undefined;
    extensions.register({
      name: 'observe-pinned-session',
      beforeRun: async (ctx) => {
        await Promise.resolve();
        observedSessionId = ctx.eventSessionId();
      },
    });
    const { agent, ctx, tmp } = await buildAgent(provider, [], extensions);
    cleanupDirs.push(tmp);
    const startingSessionId = ctx.session.id;

    await agent.run('observe pin');

    expect(observedSessionId).toBe(startingSessionId);
    expect(ctx.activeRunSessionId).toBeUndefined();
    expect(ctx.activeRunSessionWriter).toBeUndefined();
  });

  it('keeps the run guard and session pins through asynchronous cleanup', async () => {
    const provider = new MockProvider([
      { content: [{ type: 'text', text: 'ok' }], stopReason: 'end_turn' },
    ]);
    const { agent, ctx, tmp } = await buildAgent(provider);
    cleanupDirs.push(tmp);
    let releaseCleanup!: () => void;
    const cleanupGate = new Promise<void>((resolve) => {
      releaseCleanup = resolve;
    });
    let cleanupStarted!: () => void;
    const cleanupStartedGate = new Promise<void>((resolve) => {
      cleanupStarted = resolve;
    });
    const pinnedWriter = ctx.session;
    ctx.registerAbortHook(async () => {
      cleanupStarted();
      await cleanupGate;
    });

    const running = agent.run('cleanup pin');
    await cleanupStartedGate;

    expect(ctx.activeRunSessionId).toBe(pinnedWriter.id);
    expect(ctx.activeRunSessionWriter).toBe(pinnedWriter);
    await expect(agent.run('must stay guarded')).rejects.toThrow(/already in progress/);

    releaseCleanup();
    await running;
    expect(ctx.activeRunSessionId).toBeUndefined();
    expect(ctx.activeRunSessionWriter).toBeUndefined();
  });

  it('finishes the turn when every session flush fails, with the real logger', async () => {
    const tool: Tool = {
      name: 'noop',
      description: 'noop',
      inputSchema: { type: 'object', properties: {} },
      permission: 'auto',
      mutating: false,
      execute: async () => 'ok',
    };
    const provider = new MockProvider([
      {
        content: [{ type: 'tool_use', id: 't1', name: 'noop', input: {} }],
        stopReason: 'tool_use',
      },
      { content: [{ type: 'text', text: 'all done' }], stopReason: 'end_turn' },
    ]);
    const { agent, ctx, tmp } = await buildAgent(provider, [tool]);
    cleanupDirs.push(tmp);
    const full = new Error('ENOSPC: no space left on device, write');
    vi.spyOn(ctx.session, 'flush').mockRejectedValue(full);
    vi.spyOn(ctx.session, 'writeInFlightMarker').mockRejectedValue(full);
    const warn = vi.spyOn(DefaultLogger.prototype, 'warn');
    try {
      const result = await agent.run('hello');
      expect(result.error).toBeUndefined();
      expect(result.status).toBe('done');
      expect(result.finalText).toBe('all done');
      const logged = warn.mock.calls.map(([message]) => message).join('\n');
      for (const place of [
        'session boundary flush failed',
        'in-flight marker write failed',
        'LLM response flush failed',
        'tool result boundary flush failed',
        'in-flight marker clear failed',
      ])
        expect(logged).toContain(`${place}: ENOSPC`);
    } finally {
      warn.mockRestore();
    }
  });

  it.each(['before-run', 'response', 'abort'] as const)(
    'keeps journal writes and recovery markers on the starting session after a %s switch',
    async (phase) => {
      const provider = new MockProvider([
        { content: [{ type: 'text', text: 'original reply' }], stopReason: 'end_turn' },
      ]);
      const extensions = new ExtensionRegistry();
      const { agent, ctx, tmp, sessionStore } = await buildAgent(provider, [], extensions);
      cleanupDirs.push(tmp);
      const starting = ctx.session;
      const replacement = await sessionStore.create({ id: '', model: 'test', provider: 'mock' });
      const startingAppend = vi.spyOn(starting, 'append');
      const startingCheckpoint = vi.spyOn(starting, 'writeCheckpoint');
      const startingMarker = vi.spyOn(starting, 'writeInFlightMarker');
      const startingClear = vi.spyOn(starting, 'clearInFlightMarker');
      const replacementWrites = [
        vi.spyOn(replacement, 'append'),
        vi.spyOn(replacement, 'writeCheckpoint'),
        vi.spyOn(replacement, 'writeInFlightMarker'),
        vi.spyOn(replacement, 'clearInFlightMarker'),
        vi.spyOn(replacement, 'flush'),
      ];
      const controller = new AbortController();
      const switchSession = async () => {
        await Promise.resolve();
        ctx.session = replacement;
      };
      if (phase === 'before-run') {
        extensions.register({ name: 'switch-session', beforeRun: switchSession });
      } else if (phase === 'response') {
        agent.pipelines.response.use({
          name: 'switch-session',
          async handler(response: Response) {
            await switchSession();
            return response;
          },
        });
      } else {
        vi.spyOn(provider, 'complete').mockImplementationOnce(async () => {
          await switchSession();
          controller.abort('session switched');
          throw new DOMException('session switched', 'AbortError');
        });
      }
      try {
        const result = await agent.run('original input', { signal: controller.signal });
        expect(result.status).toBe(phase === 'abort' ? 'aborted' : 'done');
        for (const write of replacementWrites) expect.soft(write).not.toHaveBeenCalled();
        expect(startingAppend).toHaveBeenCalledWith(
          expect.objectContaining({ type: 'user_input' }),
        );
        expect(startingAppend).toHaveBeenCalledWith(
          expect.objectContaining({ type: 'llm_request' }),
        );
        if (phase !== 'abort') {
          expect(startingAppend).toHaveBeenCalledWith(
            expect.objectContaining({ type: 'llm_response' }),
          );
        }
        expect(startingCheckpoint).toHaveBeenCalledWith(0, 'original input');
        expect(startingMarker).toHaveBeenCalled();
        expect(startingClear).toHaveBeenCalledWith(phase === 'abort' ? 'aborted' : 'clean');
        expect(ctx.session).toBe(replacement);
        expect(ctx.activeRunSessionWriter).toBeUndefined();
        // Once the run ends, ordinary state changes belong to the new session.
        ctx.state.appendMessage({
          role: 'user',
          content: [{ type: 'text', text: 'next session' }],
        });
        await ctx.flushConversationJournal();
        expect(replacementWrites[0]).toHaveBeenCalledWith(
          expect.objectContaining({
            type: 'message_appended',
            message: expect.objectContaining({ content: [{ type: 'text', text: 'next session' }] }),
          }),
        );
      } finally {
        await Promise.all([starting.close(), replacement.close()]);
      }
    },
  );

  it('starts an automatic follow-up on the model transition that was already requested', async () => {
    const previousProvider = new MockProvider([
      { content: [{ type: 'text', text: 'old' }], stopReason: 'end_turn' },
    ]);
    const nextProvider = new MockProvider([
      { content: [{ type: 'text', text: 'new' }], stopReason: 'end_turn' },
    ]);
    const { agent, ctx, tmp } = await buildAgent(previousProvider);
    cleanupDirs.push(tmp);
    let releaseSwitch!: () => void;
    const gate = new Promise<void>((resolve) => {
      releaseSwitch = resolve;
    });
    const switching = ctx.runModelTransition(async () => {
      await gate;
      ctx.provider = nextProvider;
      ctx.model = 'new-model';
    });

    const running = agent.run('automatic follow-up');
    await Promise.resolve();
    expect(previousProvider.calls).toBe(0);
    expect(nextProvider.calls).toBe(0);

    releaseSwitch();
    await switching;
    const result = await running;

    expect(result.finalText).toBe('new');
    expect(previousProvider.calls).toBe(0);
    expect(nextProvider.calls).toBe(1);
  });

  it('flushes reconstruct and lifecycle boundaries before run resolves', async () => {
    const provider = new MockProvider([
      { content: [{ type: 'text', text: 'durable reply' }], stopReason: 'end_turn' },
    ]);
    const { agent, ctx, tmp, sessionStore } = await buildAgent(provider);
    cleanupDirs.push(tmp);

    await agent.run('durable prompt');

    // The writer remains open (matching the REPL between turns), so this read
    // proves the agent awaited boundary flushes rather than relying on close().
    const data = await sessionStore.load(ctx.session.id);
    expect(data.events.map((event) => event.type)).toEqual([
      'session_start',
      'user_input',
      'message_appended',
      'checkpoint',
      'in_flight_start',
      'llm_request',
      'llm_response',
      'message_appended',
      'in_flight_end',
    ]);
    await ctx.session.close();
  });
});
