import { Container, EventBus, TOKENS } from '@wrongstack/contracts/kernel';
import type { Config, SubagentConfig, Tool } from '@wrongstack/contracts/types';
import { FLEET_ROSTER } from '@wrongstack/coordination';
import { DefaultErrorHandler, DefaultRetryPolicy } from '@wrongstack/core/execution';
import { DefaultLogger } from '@wrongstack/core/infrastructure';
import { ProviderRegistry, ToolRegistry } from '@wrongstack/core/registry';
import { DefaultSecretScrubber } from '@wrongstack/core/security';
import { describe, expect, it, vi } from 'vitest';
import { buildSubagentToolFlowPrimingBlock } from '../src/toolflow-subagent-priming.js';

vi.mock('@wrongstack/coordination', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@wrongstack/coordination')>();
  return {
    ...actual,
    getSharedProjectMailbox: () => {
      throw new Error('no mailbox in tests');
    },
  };
});

vi.mock('../src/host-provider.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../src/host-provider.js')>();
  return {
    ...actual,
    buildHostSubagentProvider: vi.fn(async () => ({
      id: 'fake',
      capabilities: { streaming: false },
    })),
    resolveHostSubagentReasoningConfig: vi.fn(async () => undefined),
  };
});

const { createHostSubagentFactory } = await import('../src/host-subagent-factory.js');

function fakeTool(name: string, description: string, props: Record<string, unknown> = {}): Tool {
  return {
    name,
    description,
    permission: 'auto',
    mutating: false,
    inputSchema: {
      type: 'object',
      properties: props,
    },
    execute: async () => '',
  } as unknown as Tool;
}

const CATALOG: Tool[] = [
  fakeTool('tool_script', 'Run JavaScript scripts calling registered tools'),
  fakeTool('read', 'Read a file from disk', { path: { type: 'string' } }),
  fakeTool('grep', 'Search files by regex pattern', { pattern: { type: 'string' } }),
  fakeTool('git_status', 'Inspect git working tree status'),
  fakeTool('git_diff', 'Inspect git diff across commits or working tree', {
    ref: { type: 'string' },
  }),
  fakeTool('memory_search', 'Search project memories', { query: { type: 'string' } }),
];

function createFactoryHarness(tools: Tool[]) {
  const container = new Container();
  container.bind(TOKENS.Logger, () => new DefaultLogger({ level: 'error', stderr: false }));
  container.bind(TOKENS.ErrorHandler, () => new DefaultErrorHandler());
  container.bind(TOKENS.RetryPolicy, () => new DefaultRetryPolicy());
  const config = { provider: 'fake', model: 'fake-model', apiKey: 'x' } as unknown as Config;
  const deps = {
    container,
    fallbackProfileManager: {} as never,
    toolRegistry: new ToolRegistry(),
    providerRegistry: new ProviderRegistry(),
    configStore: { get: () => config, watch: () => () => {} } as never,
    events: new EventBus(),
    systemPromptBuilder: {
      build: vi.fn(async () => [{ type: 'text' as const, text: 'GENERAL SUBAGENT PROMPT' }]),
    } as never,
    session: {
      id: 'sess-test',
      pendingToolUses: [],
      append: vi.fn(async () => undefined),
      appendBatch: vi.fn(async () => undefined),
      flush: vi.fn(async () => undefined),
      close: vi.fn(async () => undefined),
      recordFileChange: vi.fn(() => undefined),
      writeCheckpoint: vi.fn(async () => undefined),
      writeFileSnapshot: vi.fn(async () => undefined),
      truncateToCheckpoint: vi.fn(async () => 0),
      clearSession: vi.fn(async () => undefined),
      writeInFlightMarker: vi.fn(async () => undefined),
      clearInFlightMarker: vi.fn(async () => undefined),
    } as never,
    tokenCounter: {} as never,
    projectRoot: process.cwd(),
    cwd: process.cwd(),
    secretScrubber: new DefaultSecretScrubber(),
  };
  return createHostSubagentFactory(config, {
    deps,
    opts: {},
    roster: FLEET_ROSTER,
    filterTools: () => tools,
    mailboxProjectDir: () => process.cwd(),
    recordLearningRole: vi.fn(),
    subagentToolRegistry: () => new ToolRegistry(),
  } as never);
}

describe('buildSubagentToolFlowPrimingBlock', () => {
  it('returns undefined when tool_script is not in providerTools', () => {
    const block = buildSubagentToolFlowPrimingBlock({
      providerTools: CATALOG.filter((t) => t.name !== 'tool_script'),
      catalogTools: CATALOG,
      task: { description: 'Inspect git diff and status' },
    });
    expect(block).toBeUndefined();
  });

  it('returns undefined when catalog has no callable tools besides tool_script', () => {
    const onlyScript = CATALOG.filter((t) => t.name === 'tool_script');
    const block = buildSubagentToolFlowPrimingBlock({
      providerTools: onlyScript,
      catalogTools: onlyScript,
      task: { description: 'Run a script' },
    });
    expect(block).toBeUndefined();
  });

  it('renders namespace index and task-primed signatures when tool_script is enabled', () => {
    const block = buildSubagentToolFlowPrimingBlock({
      providerTools: CATALOG,
      catalogTools: CATALOG,
      task: {
        description: 'Inspect git diff and working tree status',
        context: { goal: 'Check git status before committing', sessionId: 'sess-123' },
      },
    });
    expect(block).toBeDefined();
    expect(block?.text).toContain('# ToolFlow API Index (task-primed)');
    expect(block?.text).toContain('api("namespace")');
    expect(block?.text).toContain('git_status(');
    expect(block?.text).toContain('git_diff(');
    expect(block?.text).not.toContain('tool_script(');
  });
});

describe('createHostSubagentFactory ToolFlow priming integration', () => {
  it('appends the ToolFlow API index block when the subagent has tool_script enabled', async () => {
    const factory = createFactoryHarness(CATALOG);
    const { agent, dispose } = await factory(
      {
        id: 'worker-toolflow-1',
        name: 'worker-toolflow-1',
        prompt: 'You are a focused worker.',
      } as SubagentConfig,
      {
        id: 'task-1',
        description: 'Review git diff across recent commits',
      },
    );
    try {
      const combined = agent.ctx.systemPrompt.map((b) => b.text).join('\n');
      expect(combined).toContain('# ToolFlow API Index (task-primed)');
      expect(combined).toContain('git_diff(');
    } finally {
      await dispose?.();
    }
  });

  it('does not append the ToolFlow API index block when tool_script is absent', async () => {
    const factory = createFactoryHarness(CATALOG.filter((t) => t.name !== 'tool_script'));
    const { agent, dispose } = await factory(
      {
        id: 'worker-plain-1',
        name: 'worker-plain-1',
        prompt: 'You are a focused worker.',
      } as SubagentConfig,
      {
        id: 'task-2',
        description: 'Review git diff across recent commits',
      },
    );
    try {
      const combined = agent.ctx.systemPrompt.map((b) => b.text).join('\n');
      expect(combined).not.toContain('# ToolFlow API Index (task-primed)');
    } finally {
      await dispose?.();
    }
  });
});
