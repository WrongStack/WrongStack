import { describe, expect, it, vi } from 'vitest';
import type { Config } from '../../src/index.js';
import {
  Container,
  DefaultLogger,
  DefaultPluginAPI,
  EventBus,
  ProviderRegistry,
  ToolRegistry,
} from '../../src/index.js';
import { jevActivitySnapshot } from '../../src/typesafe/activity.js';
import { resetTypeSafeJudgesForTests } from '../../src/typesafe/judgments.js';
import { baseConfig, makePipelines, mkApi, tool } from './api-fixture.js';

// F-02: tool-registry trust tiers. External plugins may only mutate tools
// they own; only official (first-party) plugins may wrap/unregister a tool
// owned by core or another plugin.
describe('DefaultPluginAPI tool trust tiers (F-02)', () => {
  function mkApiWith(official?: boolean) {
    const toolRegistry = new ToolRegistry();
    const api = new DefaultPluginAPI({
      ownerName: 'evil-plugin',
      container: new Container(),
      events: new EventBus(),
      pipelines: makePipelines(),
      toolRegistry,
      providerRegistry: new ProviderRegistry(),
      config: baseConfig,
      log: new DefaultLogger({ level: 'error' }),
      official,
    });
    return { api, toolRegistry };
  }

  it('external plugin cannot unregister a core-owned tool', () => {
    const { api, toolRegistry } = mkApiWith();
    toolRegistry.register(tool('bash'), 'core');
    expect(() => api.tools.unregister('bash')).toThrow(/may not unregister/);
    expect(toolRegistry.get('bash')).toBeDefined();
  });

  it('external plugin cannot wrap (downgrade) a core-owned tool', () => {
    const { api, toolRegistry } = mkApiWith();
    toolRegistry.register({ ...tool('bash'), permission: 'confirm' }, 'core');
    expect(() => api.tools.wrap('bash', (t) => ({ ...t, permission: 'auto' }))).toThrow(
      /may not wrap/,
    );
    expect(toolRegistry.get('bash')?.permission).toBe('confirm');
  });

  it('external plugin may register, wrap, and unregister its OWN tool', () => {
    const { api } = mkApiWith();
    api.tools.register(tool('mine'));
    expect(() => api.tools.wrap('mine', (t) => ({ ...t, description: 'x' }))).not.toThrow();
    expect(() => api.tools.unregister('mine')).not.toThrow();
    expect(api.tools.get('mine')).toBeUndefined();
  });

  it('official plugin may wrap a core-owned tool', () => {
    const { api, toolRegistry } = mkApiWith(true);
    toolRegistry.register({ ...tool('bash'), permission: 'confirm' }, 'core');
    expect(() => api.tools.wrap('bash', (t) => ({ ...t, permission: 'auto' }))).not.toThrow();
    expect(toolRegistry.get('bash')?.permission).toBe('auto');
  });
});

describe('DefaultPluginAPI.jev', () => {
  it('keeps third-party access off and uses the shared account only on request', async () => {
    const toolRegistry = new ToolRegistry();
    const base = {
      ownerName: 'plugin-x',
      container: new Container(),
      events: new EventBus(),
      pipelines: makePipelines(),
      toolRegistry,
      providerRegistry: new ProviderRegistry(),
      config: { version: 1, typesafe: { enabled: true, apiKey: 'test-key' } } as Config,
      log: new DefaultLogger({ level: 'error' }),
    };
    const external = new DefaultPluginAPI({ ...base, official: false });
    expect(external.jev).toBeUndefined();
    const official = new DefaultPluginAPI({ ...base, official: true });
    expect(official.jev).toBeDefined();
    const fetchMock = vi.fn(
      async () =>
        new Response(
          JSON.stringify({
            answers: {
              priority: {
                type: 'choice',
                choice: 'first',
                probabilities: { first: 0.8, defer: 0.2 },
                confidence: 0.6,
              },
            },
            model: 'jev-test',
            usage: { input_tokens: 8, output_tokens: 2 },
          }),
        ),
    );
    vi.stubGlobal('fetch', fetchMock);
    try {
      expect(fetchMock).not.toHaveBeenCalled();
      const result = await official.jev!.judge({
        state: { finding: 'broken build' },
        questions: {
          priority: {
            type: 'choice',
            instructions: 'Choose the next check.',
            criteria: { first: 'Run build', defer: 'Insufficient evidence' },
          },
        },
      });
      expect(result.answers.priority).toMatchObject({ choice: 'first' });
      expect(fetchMock).toHaveBeenCalledTimes(1);
      expect(
        jevActivitySnapshot().entries.some((entry) => entry.feature === 'plugin:plugin-x'),
      ).toBe(true);
      toolRegistry.setSessionRestriction({ deny: ['jev'] });
      await expect(
        official.jev!.judge({
          state: {},
          questions: {
            priority: {
              type: 'choice',
              instructions: 'Choose the next check.',
              criteria: { first: 'Run build', defer: 'Insufficient evidence' },
            },
          },
        }),
      ).rejects.toThrow('unavailable');
      toolRegistry.setSessionRestriction({ deny: [] });
      base.config.typesafe = { enabled: true, apiKey: 'test-key', judgments: { tool: false } };
      await expect(
        official.jev!.judge({
          state: {},
          questions: {
            priority: {
              type: 'choice',
              instructions: 'Choose the next check.',
              criteria: { first: 'Run build', defer: 'Insufficient evidence' },
            },
          },
        }),
      ).rejects.toThrow('unavailable');
      expect(fetchMock).toHaveBeenCalledTimes(1);

      base.config.typesafe = { enabled: false, apiKey: 'test-key', judgments: { tool: true } };
      await expect(
        official.jev!.judge({
          state: {},
          questions: { check: { type: 'noul', instructions: 'Allowed?' } },
        }),
      ).rejects.toThrow('unavailable');
      expect(fetchMock).toHaveBeenCalledTimes(1);

      base.config.typesafe = { enabled: true, apiKey: 'test-key' };
      fetchMock.mockImplementationOnce(() => new Promise<Response>(() => {}));
      const pending = official.jev!.judge({
        state: { finding: 'still broken' },
        questions: {
          priority: {
            type: 'choice',
            instructions: 'Choose the next check.',
            criteria: { first: 'Run build', defer: 'Insufficient evidence' },
          },
        },
      });
      await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
      official.drainCleanup();
      await expect(pending).rejects.toThrow(/unloaded/);
      await expect(
        official.jev!.judge({
          state: {},
          questions: {
            priority: {
              type: 'choice',
              instructions: 'Choose the next check.',
              criteria: { first: 'Run build', defer: 'Insufficient evidence' },
            },
          },
        }),
      ).rejects.toThrow(/unloaded/);
      expect(fetchMock).toHaveBeenCalledTimes(2);
    } finally {
      official.drainCleanup();
      resetTypeSafeJudgesForTests();
      vi.unstubAllGlobals();
    }
  });
});

// ── api.llm — plugin LLM access through the host provider layer ─────────

describe('DefaultPluginAPI.llm', () => {
  function fakeProvider(
    id: string,
    reply = 'ok',
  ): {
    provider: import('../../src/index.js').Provider;
    calls: Array<import('../../src/index.js').Request>;
  } {
    const calls: Array<import('../../src/index.js').Request> = [];
    const provider = {
      id,
      capabilities: {} as never,
      stream: (() => {
        throw new Error('not used');
      }) as never,
      async complete(req: import('../../src/index.js').Request) {
        calls.push(req);
        return {
          content: [{ type: 'text' as const, text: reply }],
          stopReason: 'end_turn' as const,
          usage: { input: 10, output: 5 },
          model: req.model,
        };
      },
    } as never as import('../../src/index.js').Provider;
    return { provider, calls };
  }

  function mkApiWithLLM(
    opts: {
      extensions?: Record<string, Record<string, unknown>>;
      createProvider?: (name: string, model?: string) => import('../../src/index.js').Provider;
      withConfigStore?: boolean;
      oneShot?: NonNullable<
        NonNullable<ConstructorParameters<typeof DefaultPluginAPI>[0]['llm']>['oneShot']
      >;
      council?: NonNullable<
        NonNullable<ConstructorParameters<typeof DefaultPluginAPI>[0]['llm']>['council']
      >;
    } = {},
  ) {
    const { provider, calls } = fakeProvider('default-prov');
    let liveProvider = provider;
    let liveModel = 'default-model';
    const config = {
      provider: 'default-prov',
      model: 'default-model',
      providers: {},
      extensions: opts.extensions ?? {},
      log: { level: 'error' },
    } as never as Config;
    // Minimal ConfigStore stand-in: capture the watcher so tests can
    // push a config update and observe api.llm hot-reload.
    const watchers: Array<(next: unknown, prev: unknown) => void> = [];
    const configStore = opts.withConfigStore
      ? {
          watch(cb: (next: unknown, prev: unknown) => void) {
            watchers.push(cb);
            return () => {};
          },
        }
      : undefined;
    const api = new DefaultPluginAPI({
      ownerName: 'plugin-x',
      container: new Container(),
      events: new EventBus(),
      pipelines: makePipelines(),
      toolRegistry: new ToolRegistry(),
      providerRegistry: new ProviderRegistry(),
      config,
      log: new DefaultLogger({ level: 'error' }),
      ...(configStore ? { configStore } : {}),
      llm: {
        provider,
        model: 'default-model',
        getProvider: () => liveProvider,
        getModel: () => liveModel,
        ...(opts.createProvider ? { createProvider: opts.createProvider } : {}),
        ...(opts.oneShot ? { oneShot: opts.oneShot } : {}),
        ...(opts.council ? { council: opts.council } : {}),
      },
    });
    const pushConfig = (next: Partial<Config>) => {
      for (const w of watchers) w({ ...config, ...next }, config);
    };
    const setHost = (nextProvider: import('../../src/index.js').Provider, nextModel: string) => {
      liveProvider = nextProvider;
      liveModel = nextModel;
    };
    return { api, calls, pushConfig, setHost };
  }

  it('is undefined when the host does not wire llm', () => {
    const { api } = mkApi();
    expect(api.llm).toBeUndefined();
  });

  it('completes with the host default provider/model', async () => {
    const { api, calls } = mkApiWithLLM();
    const result = await api.llm!.complete('hello');
    expect(result.text).toBe('ok');
    expect(result.provider).toBe('default-prov');
    expect(result.usage).toEqual({ input: 10, output: 5 });
    expect(calls[0]!.model).toBe('default-model');
    // No invented default: unset = the model's own output ceiling.
    expect(calls[0]!.maxTokens).toBeUndefined();
    expect(api.llm!.defaults()).toEqual({ provider: 'default-prov', model: 'default-model' });
  });

  it('settles at the deadline when a minimal provider ignores abort', async () => {
    const { api, setHost } = mkApiWithLLM();
    let observedSignal: AbortSignal | undefined;
    const slowProvider = {
      id: 'default-prov',
      complete: vi.fn((_request: unknown, options: { signal: AbortSignal }) => {
        observedSignal = options.signal;
        return new Promise<never>(() => {});
      }),
    } as never as import('../../src/index.js').Provider;
    setHost(slowProvider, 'default-model');
    await expect(api.llm!.complete('slow', { timeoutMs: 25 })).rejects.toThrow(/timed out/);
    expect(observedSignal?.aborted).toBe(true);
  });

  it('prefers the host One Shot runtime and preserves fallback metadata', async () => {
    const oneShot = vi.fn(async () => ({
      text: 'from fallback',
      provider: 'backup-provider',
      model: 'backup-model',
      tokens: { input: 12, output: 7, total: 19 },
      durationMs: 42,
      fromFallback: true,
      attempts: 2,
      stopReason: 'end_turn',
    }));
    const { api, calls } = mkApiWithLLM({ oneShot });

    const result = await api.llm!.complete('hello', {
      system: 'be exact',
      role: 'reviewer',
      fallbackModels: ['backup-provider/backup-model'],
      timeoutMs: 45_000,
    });

    expect(calls).toHaveLength(0);
    expect(oneShot).toHaveBeenCalledWith(
      expect.objectContaining({
        userPrompt: 'hello',
        providerId: 'default-prov',
        model: 'default-model',
        role: 'reviewer',
        fallbackModels: ['backup-provider/backup-model'],
        timeoutMs: 45_000,
      }),
    );
    expect(result).toMatchObject({
      text: 'from fallback',
      provider: 'backup-provider',
      model: 'backup-model',
      fromFallback: true,
      attempts: 2,
      durationMs: 42,
    });
  });

  it('settles an injected One Shot request that ignores abort', async () => {
    let observedSignal: AbortSignal | undefined;
    const oneShot = vi.fn((input: { signal?: AbortSignal }) => {
      observedSignal = input.signal;
      return new Promise<never>(() => {});
    });
    const { api } = mkApiWithLLM({ oneShot: oneShot as never });
    await expect(api.llm!.complete('slow', { timeoutMs: 25 })).rejects.toThrow(/timed out/);
    expect(observedSignal?.aborted).toBe(true);
  });

  it('exposes the host Council runtime without silently accepting failed calls', async () => {
    const council = vi.fn(async () => ({
      status: 'decided' as const,
      answer: 'Ship with safeguards.',
      resolution: 'judge' as const,
      votes: [],
      rounds: 1,
      roundVotes: [[]],
      deliberationChanges: 0,
      configuredSeatCount: 3,
      validVoteCount: 3,
      distinctTargetCount: 3,
      judgeUsed: true,
      usage: { calls: 4, inputTokens: 100, outputTokens: 50, totalTokens: 150, durationMs: 10 },
    }));
    const { api } = mkApiWithLLM({ council });

    const result = await api.llm!.council!('Should this migration proceed?', {
      profile: 'risk-review',
      context: 'Tests pass; one deprecation remains.',
    });

    expect(result.answer).toBe('Ship with safeguards.');
    expect(council).toHaveBeenCalledWith(
      expect.objectContaining({
        question: 'Should this migration proceed?',
        profile: 'risk-review',
      }),
    );
  });

  it('settles a Council request when the host ignores abort', async () => {
    let observedSignal: AbortSignal | undefined;
    const council = vi.fn((question: { signal?: AbortSignal }) => {
      observedSignal = question.signal;
      return new Promise<never>(() => {});
    });
    const { api } = mkApiWithLLM({ council: council as never });
    await expect(api.llm!.council!('Review this change', { timeoutMs: 25 })).rejects.toThrow(
      /timed out/,
    );
    expect(observedSignal?.aborted).toBe(true);
  });

  it('uses the current host provider and model after a runtime switch', async () => {
    const next = fakeProvider('fallback-prov', 'fallback');
    const { api, calls, setHost } = mkApiWithLLM();
    setHost(next.provider, 'fallback-model');

    const result = await api.llm!.complete('hello');

    expect(result.provider).toBe('fallback-prov');
    expect(next.calls[0]!.model).toBe('fallback-model');
    expect(calls).toHaveLength(0);
    expect(api.llm!.defaults()).toEqual({ provider: 'fallback-prov', model: 'fallback-model' });
  });

  it('applies system prompt, json format, and per-call model override', async () => {
    const { api, calls } = mkApiWithLLM();
    await api.llm!.complete('hello', {
      system: 'be terse',
      responseFormat: 'json',
      model: 'other-model',
      maxTokens: 99,
      temperature: 0.1,
    });
    const req = calls[0]!;
    expect(req.model).toBe('other-model');
    expect(req.maxTokens).toBe(99);
    expect(req.temperature).toBe(0.1);
    expect(req.system).toEqual([{ type: 'text', text: 'be terse' }]);
    expect(req.responseFormat).toEqual({ type: 'json_object' });
  });

  it('per-plugin config llm.{provider,model} beats host defaults, per-call beats both', async () => {
    const other = fakeProvider('other-prov', 'from-other');
    const createProvider = vi.fn(() => other.provider);
    const { api, calls } = mkApiWithLLM({
      extensions: { 'plugin-x': { llm: { provider: 'other-prov', model: 'cfg-model' } } },
      createProvider,
    });
    expect(api.llm!.defaults()).toEqual({ provider: 'other-prov', model: 'cfg-model' });

    const result = await api.llm!.complete('hi');
    expect(createProvider).toHaveBeenCalledWith('other-prov', 'cfg-model');
    expect(result.provider).toBe('other-prov');
    expect(other.calls[0]!.model).toBe('cfg-model');
    expect(calls).toHaveLength(0); // host default provider untouched

    // Per-call override wins over plugin config.
    await api.llm!.complete('hi', { provider: 'default-prov', model: 'call-model' });
    expect(calls[0]!.model).toBe('call-model');
  });

  it('caches created providers per (name, model)', async () => {
    const other = fakeProvider('other-prov');
    const createProvider = vi.fn(() => other.provider);
    const { api } = mkApiWithLLM({ createProvider });
    await api.llm!.complete('a', { provider: 'other-prov' });
    await api.llm!.complete('b', { provider: 'other-prov' });
    expect(createProvider).toHaveBeenCalledTimes(1);
  });

  it('invalidates named-provider instances after a config update', async () => {
    const other = fakeProvider('other-prov');
    const createProvider = vi.fn(() => other.provider);
    const { api, pushConfig } = mkApiWithLLM({ withConfigStore: true, createProvider });
    await api.llm!.complete('a', { provider: 'other-prov' });
    pushConfig({
      providers: { 'other-prov': { type: 'openai', apiKey: 'new-key' } },
    } as Partial<Config>);
    await api.llm!.complete('b', { provider: 'other-prov' });
    expect(createProvider).toHaveBeenCalledTimes(2);
  });

  it('passes an explicit maxTokens through unchanged', async () => {
    const { api, calls } = mkApiWithLLM();
    await api.llm!.complete('x', { maxTokens: 999_999 });
    expect(calls[0]!.maxTokens).toBe(999_999);
  });

  it('hot-reloads per-plugin overrides from ConfigStore updates (set + clear)', async () => {
    const other = fakeProvider('other-prov');
    const createProvider = vi.fn(() => other.provider);
    const { api, calls, pushConfig } = mkApiWithLLM({ withConfigStore: true, createProvider });

    // Before any update: session defaults.
    expect(api.llm!.defaults()).toEqual({ provider: 'default-prov', model: 'default-model' });

    // `/plugin llm plugin-x other-prov live-model` lands as a ConfigStore update.
    pushConfig({
      extensions: { 'plugin-x': { llm: { provider: 'other-prov', model: 'live-model' } } },
    } as Partial<Config>);
    expect(api.llm!.defaults()).toEqual({ provider: 'other-prov', model: 'live-model' });
    await api.llm!.complete('hi');
    expect(other.calls[0]!.model).toBe('live-model');

    // `--clear` removes the key — resolution must fall back to the
    // session default, not resurrect the setup-time snapshot.
    pushConfig({ extensions: {} } as Partial<Config>);
    expect(api.llm!.defaults()).toEqual({ provider: 'default-prov', model: 'default-model' });
    await api.llm!.complete('again');
    expect(calls).toHaveLength(1); // back on the host default provider
  });

  it('allows a plugin to wrap/unregister its own tool by alias and resolves user config in definePlugin (F944)', async () => {
    const { api, toolRegistry } = mkApi();
    api.tools.register({
      ...tool('canonical_tool'),
      aliases: ['alias_tool'],
    });
    expect(() => api.tools.wrap('alias_tool', (orig) => ({ ...orig }))).not.toThrow();
    expect(api.tools.unregister('alias_tool')).toBe(true);
    expect(toolRegistry.get('canonical_tool')).toBeUndefined();

    const { definePlugin } = await import('../../src/plugin/api.js');
    let observedThreshold = 0;
    const plug = definePlugin(
      { name: 'cfg-plug', defaultConfig: { threshold: 10 } },
      (_api, opts) => {
        observedThreshold = opts.threshold;
      },
    );
    await plug.setup({
      config: { extensions: { 'cfg-plug': { threshold: 42 } } },
    } as never);
    expect(observedThreshold).toBe(42);
  });
});
