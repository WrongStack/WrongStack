import { ToolRegistry } from '@wrongstack/core/registry';
import { describe, expect, it, vi } from 'vitest';

/**
 * Pins the CLI adapter contract around canonical host tool registration:
 *
 *   1. The builtin tool pack is always registered (memory
 *      feature flag does not gate it).
 *   2. The context manager tool is always registered as a
 *      "default" tool, with the compactor passed through.
 *   3. The four memory tools (remember / forget / search /
 *      related) are only registered when both
 *      `config.features.memory === true` AND
 *      `memoryStore` is truthy. If memoryStore is null
 *      (the runtime null-case when the store is not yet
 *      bound), the memory tools are skipped silently.
 *   4. The coordination tools (mailbox / mail_send / mail_inbox /
 *      fleet_status / session_note) are always registered, regardless of
 *      the memory feature flag, with the events bus passed
 *      through.
 *
 * The test uses a fake `ToolRegistry` to assert adapter delegation without
 * coupling to the concrete registry implementation.
 */

const { registerBuiltinTools } = await import('../../src/boot/tool-registry.js');

function makeFakeToolRegistry() {
  const calls: { kind: string; toolName: string; isDefault: boolean; toolCount?: number }[] = [];
  const registeredTools: unknown[] = [];
  return {
    registry: {
      registerAllOrThrow: vi.fn((tools: unknown[], packName: string) => {
        registeredTools.push(...tools);
        calls.push({ kind: 'bulk', toolName: packName, isDefault: false, toolCount: tools.length });
      }),
      registerDefault: vi.fn((tool: unknown) => {
        registeredTools.push(tool);
        calls.push({ kind: 'default', toolName: '<default>', isDefault: true });
      }),
      register: vi.fn((tool: unknown) => {
        registeredTools.push(tool);
        // Record the tool's own name. Counting anonymous registrations was
        // the weaker assertion: adding `session_note` broke three tests with
        // "expected 5 to be 4", which says nothing about what changed.
        const name = (tool as { name?: unknown } | null)?.name;
        calls.push({
          kind: 'single',
          toolName: typeof name === 'string' ? name : '<tool>',
          isDefault: false,
        });
      }),
      list: vi.fn(() => registeredTools),
      setProviderToolNames: vi.fn(),
      setProviderToolExclusions: vi.fn(),
      setBrowserToolsEnabled: vi.fn(),
      setKanbanGovernanceRequired: vi.fn(),
      // The canonical registration path also configures the registry it is
      // handed. A fake that answers only the register* calls made
      // `registerCanonicalHostTools` throw on the first configuration step,
      // so none of the delegation this suite pins was ever reached.
      applyDisabled: vi.fn(),
      applyDisabledMeta: vi.fn(),
    },
    calls,
  };
}

/**
 * The coordination tools every host registers one by one, in registration
 * order. `session_note` is the same-session sibling of mailbox: in-process,
 * not persisted, and always available so an agent can reach its leader
 * without the durable cross-session channel.
 */
const COORDINATION_TOOLS = [
  'loom_search',
  'loom_inspect',
  'loom_run',
  'loom_status',
  'loom_result',
  'loom_control',
  'loom_outcomes',
  'loom_propose',
  'mailbox',
  'mail_send',
  'mail_inbox',
  'fleet_status',
  'session_note',
];

function coordinationNames(calls: ReadonlyArray<{ kind: string; toolName: string }>): string[] {
  return calls.filter((c) => c.kind === 'single').map((c) => c.toolName);
}

function makeEvents() {
  return { _kind: 'fakeEvents' };
}

function makeWpaths() {
  return { projectDir: '/tmp/project' };
}

describe('registerBuiltinTools', () => {
  it('always registers the builtin tool pack and the context manager default', () => {
    const { registry, calls } = makeFakeToolRegistry();
    registerBuiltinTools({
      toolRegistry: registry as never,
      compactor: { _kind: 'fakeCompactor' },
      config: { features: { memory: false } },
      memoryStore: null,
      events: makeEvents() as never,
      wpaths: makeWpaths() as never,
    });
    expect(calls.some((c) => c.kind === 'bulk')).toBe(true);
    expect(calls.some((c) => c.kind === 'default')).toBe(true);
  });

  // Only the TUI applied it on start, so the REPL, `-p` and `--webui` ran unprotected.
  it('applies the saved circuit breaker settings', async () => {
    const { getProcessRegistry } = await import('@wrongstack/tools');
    const apply = vi.spyOn(getProcessRegistry(), 'setBreakerConfig').mockReturnValue();
    try {
      registerBuiltinTools({
        toolRegistry: makeFakeToolRegistry().registry as never,
        compactor: {},
        config: {
          features: { memory: false },
          circuitBreaker: { enabled: true, autoKillResetMs: 5_000 },
        },
        memoryStore: null,
        events: makeEvents() as never,
        wpaths: makeWpaths() as never,
      });
      expect(apply).toHaveBeenCalledWith({ enabled: true, autoKillResetMs: 5_000 });
    } finally {
      apply.mockRestore();
    }
  });

  it('hands the configured exec sandbox policy to the sandbox choke point', async () => {
    const { getResolvedSandboxConfig, resetSandboxPolicy } = await import(
      '@wrongstack/core/sandbox'
    );
    resetSandboxPolicy();
    try {
      const { registry } = makeFakeToolRegistry();
      registerBuiltinTools({
        toolRegistry: registry as never,
        compactor: {},
        config: {
          features: { memory: false },
          tools: { sandbox: { mode: 'enforced', tier: 'read-only' } },
        } as never,
        memoryStore: null,
        events: makeEvents() as never,
        wpaths: makeWpaths() as never,
      });
      expect(getResolvedSandboxConfig()).toMatchObject({ mode: 'enforced', tier: 'read-only' });
    } finally {
      resetSandboxPolicy();
    }
  });

  it('registers the skill tool the progressive manifest points at when given a skill loader', () => {
    // Regression: this registration was lost with a deleted wiring module, so
    // the default prompt told the model to "call the `skill` tool" that no host
    // registered.
    const withLoader = makeFakeToolRegistry();
    registerBuiltinTools({
      toolRegistry: withLoader.registry as never,
      compactor: {},
      config: { features: { memory: false } },
      memoryStore: null,
      skillLoader: { find: vi.fn(), readBody: vi.fn() } as never,
      events: makeEvents() as never,
      wpaths: makeWpaths() as never,
    });
    expect(coordinationNames(withLoader.calls)).toEqual(['skill', ...COORDINATION_TOOLS]);

    const withoutLoader = makeFakeToolRegistry();
    registerBuiltinTools({
      toolRegistry: withoutLoader.registry as never,
      compactor: {},
      config: { features: { memory: false } },
      memoryStore: null,
      events: makeEvents() as never,
      wpaths: makeWpaths() as never,
    });
    expect(coordinationNames(withoutLoader.calls)).toEqual(COORDINATION_TOOLS);
  });

  it('skips memory tools when config.features.memory is false', () => {
    const { registry, calls } = makeFakeToolRegistry();
    registerBuiltinTools({
      toolRegistry: registry as never,
      compactor: {},
      config: { features: { memory: false } },
      memoryStore: { _kind: 'fakeStore', getCapability: () => undefined } as never,
      events: makeEvents() as never,
      wpaths: makeWpaths() as never,
    });
    // Only the coordination tools; no memory tools.
    expect(coordinationNames(calls)).toEqual(COORDINATION_TOOLS);
  });

  it('skips memory tools when memoryStore is null even if features.memory is true', () => {
    const { registry, calls } = makeFakeToolRegistry();
    registerBuiltinTools({
      toolRegistry: registry as never,
      compactor: {},
      config: { features: { memory: true } },
      memoryStore: null,
      events: makeEvents() as never,
      wpaths: makeWpaths() as never,
    });
    // Memory flag is on but the store is null \u2014 the helper
    // silently skips the memory tools. This matches the
    // pre-refactor inline behavior: `if
    // (config.features.memory)` would have crashed with
    // a TypeError on `rememberTool(memoryStore)` when
    // memoryStore is null. The refactor tightens this:
    // features.memory && memoryStore \u2014 the null case
    // is now a no-op.
    expect(coordinationNames(calls)).toEqual(COORDINATION_TOOLS);
  });

  it('hands the host event bus to the memory search tool', async () => {
    const { registry } = makeFakeToolRegistry();
    const emit = vi.fn();
    registerBuiltinTools({
      toolRegistry: registry as never,
      compactor: {},
      config: { features: { memory: true } },
      memoryStore: { getCapability: () => ({}), search: async () => [] } as never,
      events: { ...makeEvents(), emit } as never,
      wpaths: makeWpaths() as never,
    });
    const compat = registry.registerAllOrThrow.mock.calls.find(
      ([, pack]) => pack === 'sage-compatibility',
    );
    const search = compat?.[0][0] as { execute(input: unknown, ctx: unknown): Promise<unknown> };
    await search.execute({ query: 'x' }, { session: { id: 's' }, meta: {} });
    expect(emit).toHaveBeenCalled();
  });

  it('registers all four memory tools when features.memory is true AND memoryStore is provided', () => {
    const { registry, calls } = makeFakeToolRegistry();
    registerBuiltinTools({
      toolRegistry: registry as never,
      compactor: {},
      config: { features: { memory: true } },
      memoryStore: { _kind: 'fakeStore', getCapability: () => undefined } as never,
      events: makeEvents() as never,
      wpaths: makeWpaths() as never,
    });
    const memoryBatch = calls.find((c) => c.kind === 'bulk' && c.toolName === 'legacy-memory');
    expect(memoryBatch?.toolCount).toBe(4);

    // Coordination tools remain individual host registrations.
    expect(coordinationNames(calls)).toEqual(COORDINATION_TOOLS);
  });

  it('applies configured tool description modes to the real registry', () => {
    const registry = new ToolRegistry();
    registerBuiltinTools({
      toolRegistry: registry,
      compactor: {},
      config: {
        features: { memory: false },
        tools: { descriptionMode: { read: 'simple' } },
      },
      memoryStore: null,
      events: makeEvents() as never,
      wpaths: makeWpaths() as never,
    });
    expect(registry.getDescriptionMode('read')).toBe('simple');
  });

  it.each(['minimal', 'light', 'medium'] as const)(
    "registers the complete codebase index lifecycle in the '%s' tier",
    (tokenSavingMode) => {
      const registry = new ToolRegistry();
      registerBuiltinTools({
        toolRegistry: registry,
        compactor: {},
        config: { features: { memory: false, tokenSavingMode } },
        memoryStore: null,
        events: makeEvents() as never,
        wpaths: makeWpaths() as never,
      });

      expect(registry.get('codebase-stats')).toBeDefined();
      expect(registry.get('codebase-search')).toBeDefined();
      expect(registry.get('codebase-index')).toBeDefined();
    },
  );
});
