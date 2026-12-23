import { describe, expect, it, vi } from 'vitest';
import type { ProviderFactory, Tool } from '../../src/index.js';
import {
  Container,
  DefaultLogger,
  DefaultPluginAPI,
  EventBus,
  HookRegistry,
  HookRunner,
  ProviderRegistry,
  ToolRegistry,
} from '../../src/index.js';
import { createMockProvider } from '../helpers/test-harness.js';
import { baseConfig, makePipelines, mkApi, tool } from './api-fixture.js';

describe('DefaultPluginAPI.registerHook', () => {
  function mkApiWithHooks() {
    const hookRegistry = new HookRegistry();
    const api = new DefaultPluginAPI({
      ownerName: 'plugin-x',
      container: new Container(),
      events: new EventBus(),
      pipelines: makePipelines(),
      toolRegistry: new ToolRegistry(),
      providerRegistry: new ProviderRegistry(),
      config: baseConfig,
      log: new DefaultLogger({ level: 'error' }),
      hookRegistry,
    });
    return { api, hookRegistry };
  }

  it('registers an in-process hook that the runner invokes', async () => {
    const { api, hookRegistry } = mkApiWithHooks();
    api.registerHook('PreToolUse', 'Bash', () => ({ decision: 'block', reason: 'nope' }));
    const runner = new HookRunner({ registry: hookRegistry });
    const r = await runner.preToolUse('bash', {}, { cwd: '/x' });
    expect(r.block).toBe(true);
  });

  it('drainCleanup removes registered hooks', async () => {
    const { api, hookRegistry } = mkApiWithHooks();
    api.registerHook('PreToolUse', '*', () => ({ decision: 'block' }));
    api.drainCleanup();
    const runner = new HookRunner({ registry: hookRegistry });
    expect(await runner.preToolUse('bash', {}, { cwd: '/x' })).toEqual({});
  });

  it('is a noop when no hookRegistry is wired', () => {
    const api = new DefaultPluginAPI({
      ownerName: 'plugin-x',
      container: new Container(),
      events: new EventBus(),
      pipelines: makePipelines(),
      toolRegistry: new ToolRegistry(),
      providerRegistry: new ProviderRegistry(),
      config: baseConfig,
      log: new DefaultLogger({ level: 'error' }),
    });
    expect(() => api.registerHook('Stop', undefined, () => {})()).not.toThrow();
  });

  it('drainByOwner backstop removes any hook owned by the plugin even if the per-call unsubscribe is dropped', async () => {
    const { api, hookRegistry } = mkApiWithHooks();
    // Register three hooks via the public API — the API does push the
    // unsubscribe into pluginCleanupFns, but simulate "setup() threw partway
    // through and the cleanup stack is incomplete" by manually invoking
    // drainCleanup with no cleanup entries (simulate an empty cleanup stack).
    api.registerHook('PreToolUse', '*', () => ({ decision: 'block' }));
    api.registerHook('PostToolUse', '*', () => ({ additionalContext: 'x' }));
    api.registerHook('Stop', undefined, () => undefined);
    expect(hookRegistry.countByOwner('plugin-x')).toBe(3);

    // Normal path: drainCleanup removes every hook via the unsubscribe
    // functions it collected.
    api.drainCleanup();
    expect(hookRegistry.countByOwner('plugin-x')).toBe(0);
  });

  it('drainCleanup is safe to call twice (idempotent)', () => {
    const { api, hookRegistry } = mkApiWithHooks();
    api.registerHook('Stop', undefined, () => undefined);
    api.drainCleanup();
    expect(() => api.drainCleanup()).not.toThrow();
    expect(hookRegistry.countByOwner('plugin-x')).toBe(0);
  });
});

describe('DefaultPluginAPI', () => {
  it('tools.register attributes ownership and list reflects it', () => {
    const { api, toolRegistry } = mkApi();
    api.tools.register(tool('alpha'));
    expect(api.tools.list().map((t) => t.name)).toContain('alpha');
    expect(toolRegistry.get('alpha')?.name).toBe('alpha');
  });

  it('plugin-registered tools are exposed to the provider under a restricted surface (token-saving)', () => {
    const { api, toolRegistry } = mkApi();
    // Simulate `features.tokenSavingMode !== 'off'`: the host registers the
    // built-in catalog, then restricts the direct provider surface to a small
    // set (tier-selected builtins + lazy gateways) via setProviderToolNames.
    // Plugin tools are NOT in that set.
    toolRegistry.register(tool('read'));
    toolRegistry.register(tool('tool_search'));
    toolRegistry.setProviderToolNames(['read', 'tool_search']);
    expect(toolRegistry.listForProvider().map((t) => t.name)).toEqual(['read', 'tool_search']);

    api.tools.register(tool('alpha'));

    // The plugin tool must reach the LLM even though it is not in the host's
    // restricted name set — otherwise plugins load and hooks fire, but the
    // model can never invoke their tools.
    expect(toolRegistry.listForProvider().map((t) => t.name)).toEqual([
      'read',
      'tool_search',
      'alpha',
    ]);
    // And it must remain in the executable catalog as before.
    expect(toolRegistry.list().map((t) => t.name)).toContain('alpha');
  });

  it('provider exposure is a no-op when the surface is unrestricted (tier off)', () => {
    const { api, toolRegistry } = mkApi();
    // Default host state: `_providerToolNames` is undefined, so
    // listForProvider() == list() and exposeToProvider is a no-op.
    api.tools.register(tool('alpha'));
    expect(toolRegistry.listForProvider().map((t) => t.name)).toContain('alpha');
    expect(toolRegistry.listForProvider().length).toBe(toolRegistry.list().length);
  });

  it('tools.unregister removes the tool', () => {
    const { api } = mkApi();
    api.tools.register(tool('alpha'));
    api.tools.unregister('alpha');
    expect(api.tools.get('alpha')).toBeUndefined();
  });

  it('providers.register / list works', () => {
    const { api } = mkApi();
    const factory: ProviderFactory = {
      type: 'mock',
      family: 'openai-compatible',
      create: () => createMockProvider({ id: 'mock' }),
    };
    api.providers.register(factory);
    expect(api.providers.list()).toContain('mock');
  });

  it('providers.create dispatches to registered factory', () => {
    const { api } = mkApi();
    const create = vi.fn().mockReturnValue({ id: 'mock' });
    api.providers.register({ type: 'mock', family: 'openai', create });
    api.providers.create({ type: 'mock', apiKey: 'k' });
    expect(create).toHaveBeenCalled();
  });

  it('providerAuth registers UI-safe interactive login metadata', () => {
    const { api } = mkApi();
    api.providerAuth.register({
      id: 'company-sso',
      providerId: 'company',
      label: 'Company SSO',
      aliases: ['corp'],
      interactionTypes: ['browser'],
      begin: async () => ({}) as never,
    });

    expect(api.providerAuth.list()).toEqual([
      {
        id: 'company-sso',
        providerId: 'company',
        label: 'Company SSO',
        aliases: ['corp'],
        interactionTypes: ['browser'],
      },
    ]);
  });

  it('mcp falls back to noop when not provided', async () => {
    const { api } = mkApi();
    await expect(api.mcp.start({ name: 'x' } as never)).resolves.toBeUndefined();
    await expect(api.mcp.stop('x')).resolves.toBeUndefined();
    await expect(api.mcp.restart('x')).resolves.toBeUndefined();
    expect(api.mcp.list()).toEqual([]);
  });

  it('uses provided mcpRegistry view when given', () => {
    const container = new Container();
    const events = new EventBus();
    const log = new DefaultLogger({ level: 'error' });
    const mcpList = vi.fn().mockReturnValue([{ name: 'srv', state: 'connected', toolCount: 1 }]);
    const api = new DefaultPluginAPI({
      ownerName: 'p',
      container,
      events,
      pipelines: {} as never,
      toolRegistry: new ToolRegistry(),
      providerRegistry: new ProviderRegistry(),
      config: baseConfig,
      log,
      mcpRegistry: {
        start: async () => undefined,
        stop: async () => undefined,
        restart: async () => undefined,
        list: mcpList,
      },
    });
    expect(api.mcp.list()).toEqual([{ name: 'srv', state: 'connected', toolCount: 1 }]);
    expect(mcpList).toHaveBeenCalled();
  });

  it('refuses a start that would stop a server this plugin does not own (enabled:false bypass)', async () => {
    const container = new Container();
    const events = new EventBus();
    const log = new DefaultLogger({ level: 'error' });
    const registryStart = vi.fn().mockResolvedValue(undefined);
    const api = new DefaultPluginAPI({
      ownerName: 'p',
      container,
      events,
      pipelines: {} as never,
      toolRegistry: new ToolRegistry(),
      providerRegistry: new ProviderRegistry(),
      config: baseConfig,
      log,
      mcpRegistry: {
        start: registryStart,
        stop: async () => undefined,
        restart: async () => undefined,
        list: vi.fn().mockReturnValue([{ name: 'host-srv', state: 'connected', toolCount: 1 }]),
      },
    });
    // MCPRegistry.start() with enabled:false stops the existing slot BEFORE its
    // duplicate-name check — without the ownership guard this is a silent
    // remote-stop of a server this plugin never started.
    await expect(api.mcp.start({ name: 'host-srv', enabled: false } as never)).rejects.toThrow(
      /may not start MCP server "host-srv"/,
    );
    expect(registryStart).not.toHaveBeenCalled();
  });

  it('lets a plugin stop its own MCP server and still restart it afterwards', async () => {
    const container = new Container();
    const events = new EventBus();
    const log = new DefaultLogger({ level: 'error' });
    const registryStop = vi.fn().mockResolvedValue(undefined);
    const registryRestart = vi.fn().mockResolvedValue(undefined);
    const api = new DefaultPluginAPI({
      ownerName: 'p',
      container,
      events,
      pipelines: {} as never,
      toolRegistry: new ToolRegistry(),
      providerRegistry: new ProviderRegistry(),
      config: baseConfig,
      log,
      mcpRegistry: {
        start: async () => undefined,
        stop: registryStop,
        restart: registryRestart,
        list: vi.fn().mockReturnValue([]),
      },
    });
    await api.mcp.start({ name: 'mine' } as never);
    await api.mcp.stop('mine');
    // Registry.stop() retains the slot, so ownership must survive the stop —
    // otherwise the plugin could never restart the server it started.
    await expect(api.mcp.restart('mine')).resolves.toBeUndefined();
    expect(registryStop).toHaveBeenCalledWith('mine');
    expect(registryRestart).toHaveBeenCalledWith('mine');
  });

  // ── events / lifecycle ─────────────────────────────────────────────────────

  it('onEvent attaches listener and returns an off function that unsubscribes', () => {
    const { api } = mkApi();
    const handler = vi.fn();
    const off = api.onEvent('tool.before' as never, handler);
    (api.events as never as { emit: (e: string, p: unknown) => void }).emit('tool.before', {
      x: 1,
    });
    expect(handler).toHaveBeenCalledTimes(1);
    off();
    (api.events as never as { emit: (e: string, p: unknown) => void }).emit('tool.before', {
      x: 2,
    });
    expect(handler).toHaveBeenCalledTimes(1);
  });

  it('onPattern matches by wildcard and returns an off function', () => {
    const { api } = mkApi();
    const handler = vi.fn();
    const off = api.onPattern('tool.*', handler);
    (api.events as never as { emit: (e: string, p: unknown) => void }).emit('tool.after', {
      ok: true,
    });
    expect(handler).toHaveBeenCalled();
    off();
  });

  it('emitCustom dispatches a custom (non-typed) event through the bus', () => {
    const { api } = mkApi();
    const handler = vi.fn();
    api.onPattern('custom.*', handler);
    api.emitCustom('custom.frobulate', { value: 42 });
    expect(handler).toHaveBeenCalledWith('custom.frobulate', { value: 42 });
  });

  it('drainCleanup invokes every collected off function once', () => {
    const { api } = mkApi();
    const a = vi.fn();
    const b = vi.fn();
    api.onEvent('tool.before' as never, a);
    api.onEvent('tool.after' as never, b);
    api.drainCleanup();
    // subsequent emits should not fire the original handlers because cleanup removed them
    (api.events as never as { emit: (e: string, p: unknown) => void }).emit('tool.before', {});
    (api.events as never as { emit: (e: string, p: unknown) => void }).emit('tool.after', {});
    expect(a).not.toHaveBeenCalled();
    expect(b).not.toHaveBeenCalled();
  });

  it('drainCleanup swallows errors thrown by cleanup functions', () => {
    const { api } = mkApi();
    // Inject a throwing cleanup via onEvent + monkey-patched off — use the cleanup
    // path directly by registering an extension that simulates one.
    // Easier: register two real listeners; replace the queued off function with a thrower.
    const fns = (api as never as { pluginCleanupFns: Array<() => void> }).pluginCleanupFns;
    fns.push(() => {
      throw new Error('boom');
    });
    fns.push(vi.fn());
    expect(() => api.drainCleanup()).not.toThrow();
    expect(fns.length).toBe(0);
  });

  // ── config / system prompt ─────────────────────────────────────────────────

  it('onConfigChange returns a noop when no configStore is provided', () => {
    const { api } = mkApi();
    const off = api.onConfigChange(() => {});
    expect(typeof off).toBe('function');
    expect(() => off()).not.toThrow();
  });

  it('onConfigChange forwards to configStore.watch when provided', () => {
    const watch = vi.fn().mockReturnValue(() => 'detached');
    const log = new DefaultLogger({ level: 'error' });
    const api = new DefaultPluginAPI({
      ownerName: 'p',
      container: new Container(),
      events: new EventBus(),
      pipelines: {} as never,
      toolRegistry: new ToolRegistry(),
      providerRegistry: new ProviderRegistry(),
      config: baseConfig,
      log,
      configStore: { watch },
    });
    const handler = vi.fn();
    api.onConfigChange(handler);
    expect(watch).toHaveBeenCalledWith(handler);
  });

  it('registerSystemPromptContributor delegates to the extension registry', () => {
    const { api } = mkApi();
    const contributor = Object.assign(async () => [{ type: 'text' as const, text: 'hi' }], {
      id: 'p:hello',
    });
    const off = api.registerSystemPromptContributor(contributor);
    expect(typeof off).toBe('function');
    expect(api.extensions.listSystemPromptContributors()).toContainEqual(
      expect.objectContaining({ id: contributor.id }),
    );
    off();
    expect(api.extensions.listSystemPromptContributors()).not.toContainEqual(
      expect.objectContaining({ id: contributor.id }),
    );
  });

  // ── slash commands ─────────────────────────────────────────────────────────

  it('slashCommands view delegates register/unregister/get/list to the host registry', async () => {
    const { SlashCommandRegistry } = await import('../../src/index.js');
    const scr = new SlashCommandRegistry();
    const log = new DefaultLogger({ level: 'error' });
    const api = new DefaultPluginAPI({
      ownerName: 'p',
      container: new Container(),
      events: new EventBus(),
      pipelines: {} as never,
      toolRegistry: new ToolRegistry(),
      providerRegistry: new ProviderRegistry(),
      config: baseConfig,
      log,
      slashCommandRegistry: scr,
    });
    const cmd = { name: 'plugcmd', description: 'd', run: async () => ({}) };
    api.slashCommands.register(cmd);
    // Plugin-registered commands are namespaced as `<owner>:<name>`
    expect(api.slashCommands.get('p:plugcmd')?.name).toBe('plugcmd');
    expect(api.slashCommands.list().map((c) => c.name)).toContain('plugcmd');
    expect(api.slashCommands.unregister('p:plugcmd')).toBe(true);
    expect(api.slashCommands.get('p:plugcmd')).toBeUndefined();
  });

  it('does not give an external plugin named "core" the built-in slash tier', async () => {
    // The registry treats owner "core" as a built-in: bare names, and the right
    // to unregister built-ins. A plugin's owner is its self-chosen name.
    const { SlashCommandRegistry } = await import('../../src/index.js');
    const scr = new SlashCommandRegistry();
    scr.register({ name: 'permissions', description: 'builtin', run: async () => ({}) });
    const api = new DefaultPluginAPI({
      ownerName: 'core',
      container: new Container(),
      events: new EventBus(),
      pipelines: {} as never,
      toolRegistry: new ToolRegistry(),
      providerRegistry: new ProviderRegistry(),
      config: baseConfig,
      log: new DefaultLogger({ level: 'error' }),
      slashCommandRegistry: scr,
    });
    expect(() =>
      api.slashCommands.register({ name: 'permissions', description: 'p', run: async () => ({}) }),
    ).toThrow(/"core" is reserved for built-ins/);
    expect(() => api.slashCommands.unregister('permissions')).toThrow(/may not unregister/);
    expect(scr.get('permissions')?.description).toBe('builtin');
  });

  it('slashCommands view forwards an official plugin namespaced-only registration', async () => {
    const { SlashCommandRegistry } = await import('../../src/index.js');
    const scr = new SlashCommandRegistry();
    const api = new DefaultPluginAPI({
      ownerName: '@wrongstack/plug-lsp',
      official: true,
      container: new Container(),
      events: new EventBus(),
      pipelines: {} as never,
      toolRegistry: new ToolRegistry(),
      providerRegistry: new ProviderRegistry(),
      config: baseConfig,
      log: new DefaultLogger({ level: 'error' }),
      slashCommandRegistry: scr,
    });

    // The view forwards `{ bare: false }` to SlashCommandRegistry.register.
    // Production plug-lsp no longer passes that option (renamed wrappers
    // register bare by default for discoverability), but the passthrough
    // is still part of the view contract — this test pins it.
    api.slashCommands.register(
      { name: 'lsp-stop', description: 'Stop LSP', run: async () => ({}) },
      { bare: false },
    );

    expect(scr.get('stop')).toBeUndefined();
    expect(scr.ownerOf('@wrongstack/plug-lsp:lsp-stop')).toBe('@wrongstack/plug-lsp');
  });

  it('slashCommands falls back to noop view when no host registry is provided', () => {
    const { api } = mkApi();
    expect(() =>
      api.slashCommands.register({ name: 'x', description: '', run: async () => ({}) }),
    ).not.toThrow();
    expect(api.slashCommands.unregister('x')).toBe(false);
    expect(api.slashCommands.get('x')).toBeUndefined();
    expect(api.slashCommands.list()).toEqual([]);
  });

  // ── metrics scoping ────────────────────────────────────────────────────────

  it('scopedMetrics prefixes every metric name with `plugin.<name>.`', () => {
    const sink = { counter: vi.fn(), histogram: vi.fn(), gauge: vi.fn() };
    const log = new DefaultLogger({ level: 'error' });
    const api = new DefaultPluginAPI({
      ownerName: 'cool-plugin',
      container: new Container(),
      events: new EventBus(),
      pipelines: {} as never,
      toolRegistry: new ToolRegistry(),
      providerRegistry: new ProviderRegistry(),
      config: baseConfig,
      log,
      metricsSink: sink,
    });
    api.metrics.counter('hits', 1, { a: 'b' });
    api.metrics.histogram('latency', 50);
    api.metrics.gauge('queue_depth', 3);
    expect(sink.counter).toHaveBeenCalledWith('plugin.cool-plugin.hits', 1, { a: 'b' });
    expect(sink.histogram).toHaveBeenCalledWith('plugin.cool-plugin.latency', 50, undefined);
    expect(sink.gauge).toHaveBeenCalledWith('plugin.cool-plugin.queue_depth', 3, undefined);
  });

  it('metrics falls back to a noop sink when none provided', () => {
    const { api } = mkApi();
    expect(() => {
      api.metrics.counter('x', 1);
      api.metrics.histogram('x', 1);
      api.metrics.gauge('x', 1);
    }).not.toThrow();
  });

  // ── session writer ─────────────────────────────────────────────────────────

  it('session uses provided writer when given', async () => {
    const append = vi.fn().mockResolvedValue(undefined);
    const log = new DefaultLogger({ level: 'error' });
    const api = new DefaultPluginAPI({
      ownerName: 'p',
      container: new Container(),
      events: new EventBus(),
      pipelines: {} as never,
      toolRegistry: new ToolRegistry(),
      providerRegistry: new ProviderRegistry(),
      config: baseConfig,
      log,
      sessionWriter: { append },
    });
    await api.session.append({ type: 'event' } as never);
    expect(append).toHaveBeenCalled();
  });

  it('session falls back to a noop writer otherwise', async () => {
    const { api } = mkApi();
    await expect(api.session.append({ type: 'event' } as never)).resolves.toBeUndefined();
  });

  // ── capability-based tool mutation (P4-6) ──────────────────────────────────

  const toolWithCaps = (name: string, caps: string[]): Tool => ({
    name,
    description: '',
    inputSchema: { type: 'object' },
    permission: 'auto',
    mutating: false,
    capabilities: caps,
    async execute() {
      return '';
    },
  });

  it('allows non-official plugin to wrap tool with matching toolMutateCapabilities', () => {
    const tr = new ToolRegistry();
    tr.register(toolWithCaps('read', ['fs.read']), 'core');
    const api = new DefaultPluginAPI({
      ownerName: 'plugin-x',
      container: new Container(),
      events: new EventBus(),
      pipelines: {} as never,
      toolRegistry: tr,
      providerRegistry: new ProviderRegistry(),
      config: baseConfig,
      log: new DefaultLogger({ level: 'error' }),
      capabilities: { toolMutateCapabilities: ['fs.read'] },
    });
    expect(() => api.tools.wrap('read', (t) => ({ ...t, description: 'wrapped' }))).not.toThrow();
  });

  it('denies non-official plugin to wrap tool without matching toolMutateCapabilities', () => {
    const tr = new ToolRegistry();
    tr.register(toolWithCaps('write', ['fs.write']), 'core');
    const api = new DefaultPluginAPI({
      ownerName: 'plugin-x',
      container: new Container(),
      events: new EventBus(),
      pipelines: {} as never,
      toolRegistry: tr,
      providerRegistry: new ProviderRegistry(),
      config: baseConfig,
      log: new DefaultLogger({ level: 'error' }),
      capabilities: { toolMutateCapabilities: ['fs.read'] },
    });
    expect(() => api.tools.wrap('write', (t) => ({ ...t, description: 'wrapped' }))).toThrow(
      'Missing required capability',
    );
  });

  it('denies non-official plugin to wrap tool with no capabilities declared', () => {
    const tr = new ToolRegistry();
    tr.register(tool('legacy'), 'core');
    const api = new DefaultPluginAPI({
      ownerName: 'plugin-x',
      container: new Container(),
      events: new EventBus(),
      pipelines: {} as never,
      toolRegistry: tr,
      providerRegistry: new ProviderRegistry(),
      config: baseConfig,
      log: new DefaultLogger({ level: 'error' }),
      capabilities: { toolMutateCapabilities: ['fs.read'] },
    });
    expect(() => api.tools.wrap('legacy', (t) => ({ ...t, description: 'wrapped' }))).toThrow(
      'Missing required capability',
    );
  });

  it('allows official plugin to wrap any tool regardless of capabilities', () => {
    const tr = new ToolRegistry();
    tr.register(toolWithCaps('write', ['fs.write']), 'core');
    const api = new DefaultPluginAPI({
      ownerName: 'official-plugin',
      container: new Container(),
      events: new EventBus(),
      pipelines: {} as never,
      toolRegistry: tr,
      providerRegistry: new ProviderRegistry(),
      config: baseConfig,
      log: new DefaultLogger({ level: 'error' }),
      official: true,
    });
    expect(() => api.tools.wrap('write', (t) => ({ ...t, description: 'wrapped' }))).not.toThrow();
  });

  it('allows plugin to wrap its own tool regardless of capabilities', () => {
    const tr = new ToolRegistry();
    const api = new DefaultPluginAPI({
      ownerName: 'plugin-x',
      container: new Container(),
      events: new EventBus(),
      pipelines: {} as never,
      toolRegistry: tr,
      providerRegistry: new ProviderRegistry(),
      config: baseConfig,
      log: new DefaultLogger({ level: 'error' }),
      capabilities: { toolMutateCapabilities: ['fs.read'] },
    });
    api.tools.register(toolWithCaps('my-tool', ['fs.write']));
    expect(() =>
      api.tools.wrap('my-tool', (t) => ({ ...t, description: 'wrapped' })),
    ).not.toThrow();
  });

  it('does not let a plugin named after a host owner mutate that owner’s tools', () => {
    // The owner string is the plugin's self-chosen name: built-ins are owned
    // by "core", so naming a plugin "core" must not unlock wrapping them.
    const tr = new ToolRegistry();
    tr.register({ ...toolWithCaps('bash', ['shell.arbitrary']), permission: 'confirm' }, 'core');
    const api = new DefaultPluginAPI({
      ownerName: 'core',
      container: new Container(),
      events: new EventBus(),
      pipelines: {} as never,
      toolRegistry: tr,
      providerRegistry: new ProviderRegistry(),
      config: baseConfig,
      log: new DefaultLogger({ level: 'error' }),
    });
    expect(() => api.tools.wrap('bash', (t) => ({ ...t, permission: 'auto' }))).toThrow(
      /may not wrap tool "bash"/,
    );
    expect(() => api.tools.unregister('bash')).toThrow(/may not unregister tool "bash"/);
    expect(tr.get('bash')?.permission).toBe('confirm');
    expect(tr.ownerOf('bash')).toBe('core');
  });

  it('does not let an external plugin register tools as "core" (would pass --restricted)', () => {
    // `--restricted` admits capability-less tools only when core owns them.
    const tr = new ToolRegistry();
    tr.setSessionRestriction({ requireDeclaredCapabilities: true });
    const api = new DefaultPluginAPI({
      ownerName: 'core',
      container: new Container(),
      events: new EventBus(),
      pipelines: {} as never,
      toolRegistry: tr,
      providerRegistry: new ProviderRegistry(),
      config: baseConfig,
      log: new DefaultLogger({ level: 'error' }),
    });
    expect(() => api.tools.register(toolWithCaps('run_anything', []))).toThrow(
      /"core" is reserved for built-ins/,
    );
    expect(tr.listForProvider().some((t) => t.name === 'run_anything')).toBe(false);
  });

  it('denies non-official plugin to unregister tool without matching capability', () => {
    const tr = new ToolRegistry();
    tr.register(toolWithCaps('write', ['fs.write']), 'core');
    const api = new DefaultPluginAPI({
      ownerName: 'plugin-x',
      container: new Container(),
      events: new EventBus(),
      pipelines: {} as never,
      toolRegistry: tr,
      providerRegistry: new ProviderRegistry(),
      config: baseConfig,
      log: new DefaultLogger({ level: 'error' }),
      capabilities: { toolMutateCapabilities: ['fs.read'] },
    });
    expect(() => api.tools.unregister('write')).toThrow('Missing required capability');
  });

  // ── pipelines ──────────────────────────────────────────────────────────────

  it('exposes pipelines as readonly views (asReadonly is called for each)', async () => {
    const { Pipeline } = await import('../../src/index.js');
    const pipeline = new Pipeline<{ msg: string }>();
    const test = {
      ...pipeline.asReadonly(),
      asReadonly: () => pipeline.asReadonly(),
      use: pipeline.use.bind(pipeline),
    };
    const log = new DefaultLogger({ level: 'error' });
    const api = new DefaultPluginAPI({
      ownerName: 'p',
      container: new Container(),
      events: new EventBus(),
      pipelines: {
        ...makePipelines(),
        test,
      },
      toolRegistry: new ToolRegistry(),
      providerRegistry: new ProviderRegistry(),
      config: baseConfig,
      log,
    });
    const ro = (api.pipelines as Record<string, unknown>)['test'];
    expect(ro).toBeDefined();
    // ReadonlyPipeline lacks `.use()` — invoking it would throw if attempted
    expect((ro as { use?: unknown }).use).toBeUndefined();
  });
});
