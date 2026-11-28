import { vi } from 'vitest';

/**
 * The input `createAgentServices` takes, as a plain object of doubles.
 *
 * `backend-services.test.ts` builds every fixture from here. The doubles carry
 * only the members the factory reads; a test narrows or overrides what it needs.
 */
export function makeInput(): any {
  return {
    trustBoundary: { authorize: vi.fn(async () => ({ allowed: true })) },
    config: {
      provider: 'openai',
      model: 'gpt-4o',
      providers: {},
      context: { strategy: 'hybrid', autoCompact: true, effectiveMaxContext: 128000 },
      features: { memory: false, memoryConsolidation: false },
      brain: {},
      fallbackModels: [],
      tools: {},
    },
    wpaths: {
      projectDir: '/tmp/proj/.wrongstack',
      projectAutophase: '/tmp/proj/.wrongstack/autophase',
      projectSpecs: '/tmp/proj/.wrongstack/specs',
      projectTaskGraphs: '/tmp/proj/.wrongstack/task-graphs',
      projectSddBoards: '/tmp/proj/.wrongstack/sdd-boards',
      projectSddSession: '/tmp/proj/.wrongstack/sdd-session',
      globalSkills: '/tmp/skills',
    },
    logger: {
      info: vi.fn(),
      warn: vi.fn(),
      error: vi.fn(),
      debug: vi.fn(),
      child: vi.fn(function (this: any) {
        return this;
      }),
    },
    projectRoot: '/tmp/proj',
    workingDir: '/tmp/proj',
    context: {
      projectRoot: '/tmp/proj',
      cwd: '/tmp/proj',
      provider: { id: 'openai', capabilities: { maxContext: 128000 } },
      model: 'gpt-4o',
      session: { id: 'sess-1' },
      meta: {},
      todos: [],
      tools: [],
      state: { replaceTodos: vi.fn() },
    },
    provider: { id: 'openai', capabilities: { maxContext: 128000, tools: true } },
    container: {
      resolve: vi.fn(() => ({})),
      safeResolve: vi.fn(() => undefined),
      has: vi.fn(() => false),
      bind: vi.fn(),
    },
    // `createAgentServices` registers `context_manager` here (it owns the
    // compactor; the canonical registration in pre-context-services runs
    // before one exists), so the double needs the two registry methods that
    // late registration uses.
    toolRegistry: {
      get: vi.fn(() => undefined),
      registerDefault: vi.fn(),
      exposeToProvider: vi.fn(),
    } as any,
    providerRegistry: { create: vi.fn(() => ({ id: 'openai' })) } as any,
    modelsRegistry: {
      refresh: vi.fn(async () => undefined),
      getModel: vi.fn(async () => undefined),
      getProvider: vi.fn(async () => undefined),
    } as any,
    events: { on: vi.fn(() => () => undefined), emit: vi.fn(), off: vi.fn() } as any,
    mcpRegistry: {} as any,
    memoryStore: { readAll: vi.fn(async () => '') } as any,
    modeStore: {
      list: vi.fn(async () => []),
      get: vi.fn(async () => null),
      set: vi.fn(),
      remove: vi.fn(),
    } as any,
    customModeStore: { list: vi.fn(async () => []), get: vi.fn(async () => null) } as any,
    skillLoader: undefined,
    skillInstaller: undefined,
    tokenCounter: { count: vi.fn(() => 0) } as any,
    pipelines: {
      toolCall: { use: vi.fn(), prepend: vi.fn() },
      request: { use: vi.fn() },
      userInput: { use: vi.fn() },
      response: { use: vi.fn() },
      contextWindow: { use: vi.fn() },
    },
    modelCapabilitiesRef: { current: undefined },
    sessionGetter: () => ({ id: 'sess-1' }),
    sessionReader: { read: vi.fn(async () => []) } as any,
    annotationsStore: { add: vi.fn(), list: vi.fn(async () => []) } as any,
  };
}
