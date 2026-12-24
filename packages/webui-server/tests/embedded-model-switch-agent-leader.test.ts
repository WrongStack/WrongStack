/**
 * Choosing `wrongforge/<model>` (or an ACP agent) in a WebUI/desktop
 * conversation must keep the leader's own capabilities. The catalog has no
 * entry for an agent leader, so the overlay would replace them with the
 * unsupported-family defaults (`streaming: false`), and the loop would call
 * `complete()` for every leader turn: WrongForge's one-step, tool-less side
 * path ("Use no tools."), where it can never call a tool.
 *
 * Runs the real `withCatalogCapabilities` and the real leader provider.
 */
import { Context } from '@wrongstack/core/agent';
import { DefaultTokenCounter } from '@wrongstack/core/infrastructure';
import { createAcpLeaderProviderFactory } from '@wrongstack/runtime/acp-leader';
import { createWrongForgeLeaderProviderFactory } from '@wrongstack/runtime/wrongforge-leader';
import { describe, expect, it, vi } from 'vitest';
import type { WebSocket } from 'ws';
import { applyEmbeddedModelSwitch } from '../src/server/embedded-host-adapters.js';
import { createModelOperations } from '../src/server/model-operations.js';

function catalogWithoutLeader(): any {
  return {
    refresh: vi.fn(async () => undefined),
    getProvider: vi.fn(async () => undefined),
    getModel: vi.fn(async () => undefined),
    listProviders: vi.fn(async () => []),
  };
}

function mockAgent(): any {
  return {
    ctx: {
      projectRoot: '/tmp/proj',
      provider: { id: 'openai', capabilities: { maxContext: 128000, streaming: true } },
      model: 'gpt-4o',
      session: { id: 'sess-1' },
      meta: {},
      tools: [],
      runModelTransition: async (fn: () => Promise<void>) => fn(),
    },
  };
}

function buildLeader(id: string): any {
  const opts = { bootConfig: {} as never, buildProvider: () => undefined };
  if (id === 'wrongforge') {
    return createWrongForgeLeaderProviderFactory(opts).create({ type: id } as never);
  }
  if (id === 'acp') {
    // The ACP leader reads the leading agent from the config's model.
    return createAcpLeaderProviderFactory({
      ...opts,
      bootConfig: { model: 'claude-code' } as never,
    }).create({ type: id } as never);
  }
  return undefined;
}

async function switchTo(providerId: string, modelId: string): Promise<any> {
  const agent = mockAgent();
  await applyEmbeddedModelSwitch(
    {
      agent,
      modeStore: undefined,
      buildSessionStart: vi.fn(async () => ({})),
      loadSavedProviders: vi.fn(async () => ({})),
      modelsRegistry: catalogWithoutLeader(),
      buildProvider: buildLeader,
      send: vi.fn(),
      broadcast: vi.fn(),
      log: vi.fn(),
    },
    providerId,
    modelId,
  );
  return agent;
}

describe('applyEmbeddedModelSwitch to an agent leader', () => {
  it('commits without catalog IO or waiting for the session snapshot, and drops stale snapshots', async () => {
    const agent = mockAgent();
    const registry = catalogWithoutLeader();
    const snapshot = Promise.withResolvers<unknown>();
    const broadcast = vi.fn();
    const ctx = {
      agent,
      modeStore: undefined,
      modelsRegistry: registry,
      buildProvider: buildLeader,
      buildSessionStart: vi.fn(() => snapshot.promise),
      loadSavedProviders: async () => ({}),
      persistPrefs: vi.fn(async () => {}),
      broadcast,
      send: vi.fn(),
      log: vi.fn(),
    };
    const done = vi.fn();
    const pending = applyEmbeddedModelSwitch(ctx, 'acp', 'claude-code').then(done);
    await new Promise<void>((resolve) => setImmediate(resolve));
    try {
      expect(done).toHaveBeenCalledOnce();
      expect(ctx.buildSessionStart).toHaveBeenCalledOnce();
      expect(ctx.persistPrefs).toHaveBeenCalledWith({ provider: 'acp', model: 'claude-code' });
      expect(registry.refresh).not.toHaveBeenCalled();
      expect(registry.getModel).not.toHaveBeenCalled();
      expect(agent.ctx.model).toBe('claude-code');
    } finally {
      agent.ctx.model = 'newer';
      snapshot.resolve({ model: 'claude-code' });
      await pending;
      await new Promise<void>((resolve) => setImmediate(resolve));
    }
    expect(broadcast).not.toHaveBeenCalledWith(expect.objectContaining({ type: 'session.start' }));
  });

  it('leaves the saved default alone when a reopened conversation restores its own model', async () => {
    const agent = mockAgent();
    const persistPrefs = vi.fn(async () => {});
    const ctx = {
      agent,
      modeStore: undefined,
      modelsRegistry: catalogWithoutLeader(),
      buildProvider: buildLeader,
      buildSessionStart: vi.fn(async () => ({})),
      loadSavedProviders: async () => ({}),
      persistPrefs,
      broadcast: vi.fn(),
      send: vi.fn(),
      log: vi.fn(),
    };
    await applyEmbeddedModelSwitch(ctx, 'acp', 'claude-code', agent.ctx, undefined, false);
    expect(agent.ctx.model).toBe('claude-code');
    expect(persistPrefs).not.toHaveBeenCalled();
  });

  it('reports the live predecessor for queued switches, failures and duplicate replies', async () => {
    const agent = mockAgent();
    const context = new Context({
      session: agent.ctx.session,
      provider: agent.ctx.provider,
      model: agent.ctx.model,
      tokenCounter: new DefaultTokenCounter(),
      systemPrompt: [],
      signal: new AbortController().signal,
      cwd: process.cwd(),
      projectRoot: process.cwd(),
    });
    agent.ctx = context;
    const gate = Promise.withResolvers<void>();
    const persistPrefs = vi
      .fn(async () => {})
      .mockReturnValueOnce(gate.promise)
      .mockRejectedValueOnce(Error('write failed'));
    const host = {
      agent,
      modeStore: undefined,
      persistPrefs,
      buildProvider: buildLeader,
      loadSavedProviders: async () => ({}),
      buildSessionStart: async () => ({}),
      broadcast: vi.fn(),
      send: vi.fn(),
      log: vi.fn(),
    };
    const replies: unknown[] = [];
    const ops = createModelOperations({
      context,
      getConfig: () => undefined,
      getLiveProviderId: () => context.provider.id,
      buildProvider: buildLeader,
      applyModelSwitch: (provider, model, _session, onTransitionStart) =>
        applyEmbeddedModelSwitch(host, provider, model, context, onTransitionStart),
      send: (_ws, message) => replies.push(message.payload),
    });
    const pick = (requestId: string, provider: string, model: string) =>
      ops.switchModel({} as WebSocket, { requestId, provider, model });
    const switches = [
      pick('first', 'acp', 'claude-code'),
      pick('failed', 'wrongforge', 'missing'),
      pick('second', 'wrongforge', 'claude-opus-5-5'),
      pick('return', 'acp', 'claude-code'),
      pick('duplicate', 'acp', 'claude-code'),
    ];
    const continuation = context.waitForModelTransition().then(() => context.model);
    gate.resolve();
    await Promise.all(switches);
    expect(await continuation).toBe('claude-code');
    expect(persistPrefs).toHaveBeenCalledTimes(4);
    expect(replies).toMatchObject([
      { requestId: 'first', success: true, previousProvider: 'openai', previousModel: 'gpt-4o' },
      {
        requestId: 'failed',
        success: false,
        previousProvider: 'acp',
        previousModel: 'claude-code',
      },
      { requestId: 'second', success: true, previousProvider: 'acp', previousModel: 'claude-code' },
      {
        requestId: 'return',
        success: true,
        previousProvider: 'wrongforge',
        previousModel: 'claude-opus-5-5',
      },
      {
        requestId: 'duplicate',
        success: true,
        previousProvider: 'wrongforge',
        previousModel: 'claude-opus-5-5',
      },
    ]);
  });

  it('keeps both tab selections without letting the older build overwrite the newer default', async () => {
    const agent = mockAgent();
    const other = mockAgent().ctx;
    other.session.id = 'other';
    const slow = Promise.withResolvers<Record<string, never>>();
    const ctx = {
      agent,
      modeStore: undefined,
      modelsRegistry: catalogWithoutLeader(),
      buildProvider: buildLeader,
      buildSessionStart: async (target?: Record<string, unknown>) => target,
      loadSavedProviders: vi.fn(async () => ({})).mockReturnValueOnce(slow.promise),
      persistPrefs: vi.fn(async () => {}),
      broadcast: vi.fn(),
      send: vi.fn(),
      log: vi.fn(),
    };
    const first = applyEmbeddedModelSwitch(ctx, 'acp', 'claude-code');
    try {
      await applyEmbeddedModelSwitch(ctx, 'acp', 'codex-acp', other);
      expect(other.model).toBe('codex-acp');
      expect(agent.ctx.model).toBe('gpt-4o');
    } finally {
      slow.resolve({});
      await first;
    }
    expect(agent.ctx.model).toBe('claude-code');
    expect(ctx.persistPrefs).toHaveBeenCalledOnce();
    expect(ctx.persistPrefs).toHaveBeenCalledWith({ provider: 'acp', model: 'codex-acp' });
    expect(ctx.broadcast).toHaveBeenCalledWith({
      type: 'session.start',
      payload: { sessionId: 'other' },
    });
    ctx.persistPrefs.mockRejectedValueOnce(Error('write failed'));
    await expect(applyEmbeddedModelSwitch(ctx, 'acp', 'claude-code', other)).rejects.toThrow(
      'write failed',
    );
    expect(other.model).toBe('codex-acp');
  });

  it('keeps WrongForge streaming and tool-capable when the catalog has no entry for it', async () => {
    const agent = await switchTo('wrongforge', 'claude-opus-5-5');
    expect(agent.ctx.provider.id).toBe('wrongforge');
    expect(agent.ctx.model).toBe('claude-opus-5-5');
    expect(agent.ctx.provider.capabilities.streaming).toBe(true);
    expect(agent.ctx.provider.capabilities.tools).toBe(true);
  });

  // Without the guard an ACP leader's turns go to `complete()`, which throws
  // "Set acp.leader.sideModel …" when no side model is configured.
  it('keeps the ACP leader streaming when the catalog has no entry for it', async () => {
    const agent = await switchTo('acp', 'claude-code');
    expect(agent.ctx.provider.id).toBe('acp');
    expect(agent.ctx.provider.capabilities.streaming).toBe(true);
  });
});
