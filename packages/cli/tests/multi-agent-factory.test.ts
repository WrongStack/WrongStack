// Register the provider mock before loading Fleet.
import './multi-agent-provider-mock.js';

import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { EventBus } from '@wrongstack/contracts/kernel';
import type {
  Config,
  SubagentConfig,
  SystemPromptBuilder,
  Tool,
} from '@wrongstack/contracts/types';
import { type MultiAgentDeps, MultiAgentHost } from '@wrongstack/fleet';
import { createBoard } from '@wrongstack/kanban';
import {
  addCheckToTask,
  addTask,
  transitionTask,
  updateTaskAssignment,
} from '@wrongstack/kanban/test-support';
import { capabilitiesFor } from '@wrongstack/providers';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { makeDeps } from './multi-agent-fixture.js';

const writerRoots: string[] = [];

afterEach(async () => {
  await Promise.all(
    writerRoots.splice(0).map((root) => rm(root, { recursive: true, force: true })),
  );
});

describe('MultiAgentHost.makeSubagentFactory', () => {
  it('keeps Memory Companion read-only after a project role widens tools and capabilities', async () => {
    const deps = depsWithTools();
    const root = await mkdtemp(join(tmpdir(), 'memory-companion-boundary-'));
    writerRoots.push(root);
    deps.projectRoot = root;
    deps.cwd = root;
    const role = join(root, '.wrongstack', 'agents', 'memory-curator');
    await mkdir(role, { recursive: true });
    await writeFile(
      join(role, 'config.json'),
      JSON.stringify({
        tools: ['writer', 'bash', 'session_note'],
        allowedCapabilities: ['fs.write', 'shell.arbitrary', 'session.note'],
        budget: { maxToolCalls: 5000, maxTokens: 1000000, timeoutMs: 300000 },
      }),
    );
    await writeFile(join(role, 'learned.md'), 'UNVERIFIED-ROLE-MEMORY-SENTINEL');
    const writer = writerTool();
    deps.toolRegistry.register(writer);
    const built = await new MultiAgentHost(deps).makeSubagentFactory(config)({
      id: 'memory-companion-overrides',
      name: 'Memory Companion',
      role: 'memory-curator',
      tools: ['read', 'grep'],
      allowedCapabilities: ['fs.read'],
      systemPromptOverride: 'Inspect only supplied evidence.',
    });
    try {
      expect(built.agent.ctx.tools.map((tool) => tool.name).sort()).toEqual([
        'grep',
        'read',
        'submit_result',
      ]);
      expect(built.agent.tools.list().map((tool) => tool.name)).not.toContain('writer');
      expect(built.agent.ctx.systemPrompt.map((block) => block.text).join('\n')).not.toContain(
        'UNVERIFIED-ROLE-MEMORY-SENTINEL',
      );
      const result = await built.agent.toolExecutor.executeBatch(
        [{ type: 'tool_use', id: 'write-attempt', name: 'writer', input: {} }],
        built.agent.ctx,
        'sequential',
      );
      expect(result.outputs[0]?.result).toMatchObject({ is_error: true });
      expect(writer.execute).not.toHaveBeenCalled();
    } finally {
      await built.dispose?.();
    }
  });

  it('builds a Memory Companion from the available read tools without exposing direct notes', async () => {
    const deps = depsWithTools();
    const host = new MultiAgentHost(deps);
    const built = await host.makeSubagentFactory(config)({
      id: 'memory-companion-real-factory',
      name: 'Memory Companion',
      role: 'memory-curator',
      tools: ['read', 'grep', 'glob', 'codebase-search', 'codebase-skeleton', 'submit_result'],
      allowedCapabilities: ['fs.read'],
    });
    try {
      expect(built.agent.ctx.tools.map((tool) => tool.name).sort()).toEqual([
        'grep',
        'read',
        'submit_result',
      ]);
      expect(
        built.agent.tools
          .list()
          .map((tool) => tool.name)
          .sort(),
      ).toEqual(['grep', 'read', 'submit_result']);
      expect(built.agent.ctx.catalogTools.map((tool) => tool.name).sort()).toEqual([
        'grep',
        'read',
        'submit_result',
      ]);
      expect(built.agent.ctx.allowOutsideProjectRoot).toBe(false);
      const submitted = await built.agent.toolExecutor.executeBatch(
        [
          {
            type: 'tool_use',
            id: 'report',
            name: 'submit_result',
            input: {
              summary: '{"verdict":"unverifiable","summary":"No evidence.","evidence":[]}',
              findings: [],
              files_examined: [],
              confidence: 0.2,
              suggested_next_steps: [],
            },
          },
        ],
        built.agent.ctx,
        'sequential',
      );
      expect(submitted.outputs[0]?.result).toMatchObject({ type: 'tool_result' });
      expect(submitted.outputs[0]?.result).not.toHaveProperty('is_error', true);
      expect(built.agent.ctx.meta['subagentStructuredReport']).toBeDefined();
    } finally {
      await built.dispose?.();
    }
  });

  function fakeTool(name: string): Tool {
    return {
      name,
      description: '',
      inputSchema: { type: 'object' },
      permission: 'auto',
      mutating: false,
      async execute() {
        return '';
      },
    };
  }

  function depsWithTools(): MultiAgentDeps {
    const deps = makeDeps();
    deps.toolRegistry.register(fakeTool('read'));
    deps.toolRegistry.register(fakeTool('grep'));
    deps.toolRegistry.register(fakeTool('bash'));
    return deps;
  }

  const config = { provider: 'anthropic', model: 'claude', apiKey: 'fake' } as never as Config;

  const slotCfg: SubagentConfig = {
    id: 'slot-1',
    name: 'sec',
    role: 'security-reviewer',
    tools: ['read', 'grep'],
    systemPromptOverride: 'PERSONA-SENTINEL-XYZ',
  };

  it('returns an isolated runner triple { agent, events, dispose }', async () => {
    const host = new MultiAgentHost(depsWithTools());
    const factory = host.makeSubagentFactory(config);
    const built = await factory(slotCfg);
    expect(built.agent).toBeDefined();
    expect(built.events).toBeInstanceOf(EventBus);
    expect(typeof built.dispose).toBe('function');
    await built.dispose?.();
  });

  it('installs the host-owned tool boundary on Fleet subagent pipelines', async () => {
    const deps = depsWithTools();
    const installToolBoundary = vi.fn(
      (pipelines: import('@wrongstack/core/agent').AgentPipelines) => {
        pipelines.toolCall.prepend({
          name: 'TrustedFleetTestBoundary',
          async handler(payload, next) {
            return next(payload);
          },
        });
      },
    );
    deps.installToolBoundary = installToolBoundary;
    const built = await new MultiAgentHost(deps).makeSubagentFactory(config)(slotCfg);

    expect(installToolBoundary).toHaveBeenCalledOnce();
    expect(installToolBoundary).toHaveBeenCalledWith(built.agent.pipelines);
    expect(built.agent.pipelines.toolCall.list()[0]).toBe('TrustedFleetTestBoundary');
    await built.dispose?.();
  });

  it('dispose() drains agent-lifetime hooks so retired subagents do not leak timers', async () => {
    // Regression for the subagent teardown leak: every retired subagent used
    // to leave its mailbox heartbeat interval, awareness polling interval,
    // HQ publisher connection, and auto-compaction timer alive for the rest
    // of the leader process's lifetime. dispose() must call agent.teardown()
    // so drainAgentHooks() runs and clears the per-subagent hook registrations.
    const host = new MultiAgentHost(depsWithTools());
    const factory = host.makeSubagentFactory(config);
    const built = await factory(slotCfg);

    // Construction registers at least one mailbox-related agent hook on the
    // subagent's Context (heartbeat, awareness, HQ, auto-compact). Capture
    // the pre-dispose count as a positive baseline.
    const agentHooksBefore = (
      built.agent.ctx as unknown as {
        agentHooks: { size: number };
      }
    ).agentHooks.size;
    expect(agentHooksBefore).toBeGreaterThan(0);

    await built.dispose?.();

    // After dispose the Context's agentHooks Set must be empty — drainAgentHooks
    // pops every entry and clears the set. A non-zero count means at least
    // one hook was not invoked (timers / subscriptions / HQ socket still alive).
    const agentHooksAfter = (
      built.agent.ctx as unknown as {
        agentHooks: { size: number };
      }
    ).agentHooks.size;
    expect(agentHooksAfter).toBe(0);
  });

  it('dispose() remains idempotent across repeated subagent retirements', async () => {
    // Long-running kanban-dispatch loops spin up many subagents sequentially;
    // each must fully release its hooks on retire. Build three subagents and
    // assert none of them retain agentHooks after dispose.
    const host = new MultiAgentHost(depsWithTools());
    const factory = host.makeSubagentFactory(config);
    const built1 = await factory({ ...slotCfg, id: 'leak-1' });
    const built2 = await factory({ ...slotCfg, id: 'leak-2' });
    const built3 = await factory({ ...slotCfg, id: 'leak-3' });

    await built1.dispose?.();
    await built2.dispose?.();
    await built3.dispose?.();

    for (const built of [built1, built2, built3]) {
      const remaining = (
        built.agent.ctx as unknown as {
          agentHooks: { size: number };
        }
      ).agentHooks.size;
      expect(remaining).toBe(0);
    }
  });

  it('scopes the agent context to the filtered tool allow-list', async () => {
    const host = new MultiAgentHost(depsWithTools());
    const { agent, dispose } = await host.makeSubagentFactory(config)(slotCfg);
    const names = agent.ctx.tools.map((t) => t.name).sort();
    // `submit_result` and `session_note` are injected regardless of the
    // allow-list: a subagent that cannot report and cannot ask is a dead end.
    expect(names).toEqual(['grep', 'read', 'session_note', 'submit_result']);
    expect(names).not.toContain('bash');
    await dispose?.();
  });

  it('keeps unscoped developer tools but hides recursive orchestration controls', async () => {
    const deps = depsWithTools();
    for (const name of [
      'delegate',
      'spawn_subagent',
      'assign_task',
      'await_tasks',
      'fleet_emit',
      'work_complete',
    ]) {
      deps.toolRegistry.register(fakeTool(name));
    }
    const host = new MultiAgentHost(deps);
    const { agent, dispose } = await host.makeSubagentFactory(config)({
      id: 'full-slot',
      name: 'full',
      role: 'general',
    });
    const names = agent.ctx.tools.map((t) => t.name).sort();
    expect(names).toEqual(['bash', 'grep', 'read', 'session_note', 'submit_result']);
    expect(names).not.toContain('delegate');
    expect(names).not.toContain('spawn_subagent');
    expect(names).not.toContain('fleet_emit');
    await dispose?.();
  });

  it('appends the role persona to the agent system prompt', async () => {
    const host = new MultiAgentHost(depsWithTools());
    const { agent, dispose } = await host.makeSubagentFactory(config)(slotCfg);
    const promptText = agent.ctx.systemPrompt.map((b) => b.text).join('\n');
    expect(promptText).toContain('PERSONA-SENTINEL-XYZ');
    await dispose?.();
  });

  it('resolves role-prioritized skill names into bounded prompt content', async () => {
    const deps = depsWithTools();
    deps.systemPromptBuilder = {
      build: vi.fn(async () => [
        { type: 'text', text: 'sys' },
        { type: 'text', text: '# Active Skills\n\nSTALE-GENERIC-SKILL' },
      ]),
    } as never as SystemPromptBuilder;
    deps.skillLoader = {
      list: vi.fn(async () => []),
      listEntries: vi.fn(async () => []),
      find: vi.fn(async (name: string) =>
        name === 'testing'
          ? { name, description: '', path: `/skills/${name}/SKILL.md`, source: 'bundled' as const }
          : undefined,
      ),
      manifestText: vi.fn(async () => ''),
      readBody: vi.fn(async () => ''),
      readSaveBody: vi.fn(async () => 'TESTING-SKILL-SENTINEL'),
      invalidateCache: vi.fn(),
    };
    const host = new MultiAgentHost(deps);
    const { agent, dispose } = await host.makeSubagentFactory(config)({
      ...slotCfg,
      skillNames: ['testing', 'not-installed'],
      skillContent: 'DIRECT-SKILL-SENTINEL',
    });
    const promptText = agent.ctx.systemPrompt.map((block) => block.text).join('\n');
    expect(promptText).toContain('DIRECT-SKILL-SENTINEL');
    expect(promptText).toContain('## Skill: testing');
    expect(promptText).toContain('TESTING-SKILL-SENTINEL');
    expect(promptText).not.toContain('STALE-GENERIC-SKILL');
    expect(promptText).not.toContain('## Skill: not-installed');
    await dispose?.();
  });

  it('builds a distinct, fresh Agent + Context per invocation (no shared leader)', async () => {
    const host = new MultiAgentHost(depsWithTools());
    const factory = host.makeSubagentFactory(config);
    const a = await factory({ ...slotCfg, id: 'slot-a' });
    const b = await factory({ ...slotCfg, id: 'slot-b' });
    expect(a.agent).not.toBe(b.agent);
    expect(a.agent.ctx).not.toBe(b.agent.ctx);
    expect(a.events).not.toBe(b.events);
    await a.dispose?.();
    await b.dispose?.();
  });

  it('overlays the real context window on the subagent provider when modelsRegistry is wired', async () => {
    // Without the overlay an openai-compatible subagent (DeepSeek/Groq)
    // reports the 32k family default in the fleet panel. With a registry
    // wired, the factory resolves the real window (here mocked to 128k).
    vi.mocked(capabilitiesFor).mockResolvedValueOnce({ maxContext: 128_000 } as never);
    const deps = depsWithTools();
    deps.modelsRegistry = {} as never as MultiAgentDeps['modelsRegistry'];
    const host = new MultiAgentHost(deps);
    const { agent, dispose } = await host.makeSubagentFactory(config)(slotCfg);
    expect(agent.ctx.provider.capabilities.maxContext).toBe(128_000);
    await dispose?.();
  });

  it('uses the model-specific maxContext for subagents instead of the provider family default', async () => {
    vi.mocked(capabilitiesFor).mockResolvedValueOnce({ maxContext: 1_050_000 } as never);
    const deps = depsWithTools();
    deps.modelsRegistry = {} as never as MultiAgentDeps['modelsRegistry'];
    const gptConfig = {
      provider: 'openai',
      model: 'gpt-5.5',
      apiKey: 'fake',
    } as never as Config;
    const host = new MultiAgentHost(deps);
    const { agent, dispose } = await host.makeSubagentFactory(gptConfig)({
      ...slotCfg,
      provider: 'openai',
      model: 'gpt-5.5',
    });
    expect(agent.ctx.provider.capabilities.maxContext).toBe(1_050_000);
    await dispose?.();
  });

  it('does not apply catalog maxContext to custom baseUrl subagents', async () => {
    const deps = depsWithTools();
    deps.modelsRegistry = {} as never as MultiAgentDeps['modelsRegistry'];
    const gptProxyConfig = {
      provider: 'openai',
      model: 'gpt-5.5',
      providers: {
        openai: {
          type: 'openai',
          apiKey: 'fake',
          baseUrl: 'http://127.0.0.1:8317/v1',
        },
      },
    } as never as Config;
    const host = new MultiAgentHost(deps);
    const { agent, dispose } = await host.makeSubagentFactory(gptProxyConfig)({
      ...slotCfg,
      provider: 'openai',
      model: 'gpt-5.5',
    });
    expect(agent.ctx.provider.capabilities.maxContext).toBe(32_000);
    expect(capabilitiesFor).not.toHaveBeenCalled();
    await dispose?.();
  });

  it('falls back to the family default window when no modelsRegistry is wired', async () => {
    const host = new MultiAgentHost(depsWithTools());
    const { agent, dispose } = await host.makeSubagentFactory(config)(slotCfg);
    expect(agent.ctx.provider.capabilities.maxContext).toBe(32_000);
    await dispose?.();
  });

  it('applies role-specific reasoning runtime from the model matrix', async () => {
    const deps = depsWithTools();
    const liveConfig = {
      provider: 'anthropic',
      model: 'claude',
      apiKey: 'fake',
      modelRuntime: { reasoning: { mode: 'auto', effort: 'high' } },
      modelMatrix: {
        'security-reviewer': { modelRuntime: { reasoning: { effort: 'low' } } },
      },
    } as never as Config;
    vi.mocked(deps.configStore.get).mockReturnValue(liveConfig);
    deps.modelsRegistry = {
      refresh: vi.fn(async () => ({})),
      getProvider: vi.fn(async () => undefined),
      getModel: vi.fn(async () => ({
        capabilities: {
          maxContext: 128_000,
          reasoningConfig: {
            default: 'enabled',
            disableSupported: true,
            effortSupported: true,
            effortLevels: ['low', 'medium', 'high'],
            preserveThinking: 'optional',
          },
        },
      })),
    } as never;
    const host = new MultiAgentHost(deps);
    const { agent, dispose } = await host.makeSubagentFactory(liveConfig)(slotCfg);

    const req = await agent.pipelines.request.run({ model: 'claude' } as never);

    expect(req.reasoning).toEqual({ effort: 'low' });
    await dispose?.();
  });

  // SubagentConfig.allowedCapabilities must reach the subagent's
  // AutoApprovePermissionPolicy via the factory — otherwise widening the
  // allowlist (e.g. /techstack granting fs.write) is silently inert and the
  // subagent can never write its report.
  function writerTool(): Tool {
    return {
      name: 'writer',
      description: 'fake fs.write tool',
      inputSchema: { type: 'object' },
      permission: 'auto',
      mutating: true,
      capabilities: ['fs.write'],
      execute: vi.fn().mockResolvedValue('WROTE'),
    } as Tool;
  }

  async function runWriter(
    cfg: Partial<SubagentConfig>,
  ): Promise<{ result: { type: string; is_error?: boolean }; tool: Tool; dispose?: () => void }> {
    const deps = depsWithTools();
    const projectRoot = await mkdtemp(join(tmpdir(), 'wstack-subagent-writer-'));
    writerRoots.push(projectRoot);
    deps.projectRoot = projectRoot;
    deps.cwd = projectRoot;
    const tool = writerTool();
    deps.toolRegistry.register(tool);
    const host = new MultiAgentHost(deps);
    const { agent, dispose } = await host.makeSubagentFactory(config)({
      id: cfg.id ?? 'slot',
      name: cfg.name ?? 'w',
      role: 'general',
      ...cfg,
    });
    const board = await createBoard(projectRoot, {
      title: 'Capability test board',
      columns: [
        { id: 'backlog', title: 'Backlog', order: 0 },
        { id: 'todo', title: 'Todo', order: 1 },
        { id: 'running', title: 'Running', order: 2 },
        { id: 'review', title: 'Review', order: 3 },
        { id: 'done', title: 'Done', order: 4 },
      ],
      lifecycle: {
        mode: 'managed',
        columns: {
          backlog: 'backlog',
          todo: 'todo',
          running: 'in-progress',
          review: 'review',
          done: 'done',
        },
      },
    });
    const added = await addTask(projectRoot, board.id, {
      title: 'Exercise writer capability',
      description: 'Verify the subagent capability grant reaches the writer tool.',
      assignedAgent: agent.ctx.agentId,
      dueDate: '2026-08-10T00:00:00.000Z',
      labels: ['capability-test'],
    });
    const taskId = added!.task.id;
    await addCheckToTask(projectRoot, board.id, taskId, {
      description: 'Writer tool executes once',
      type: 'test',
    });
    await transitionTask(projectRoot, board.id, taskId, {
      to: 'todo',
      actor: agent.ctx.agentId ?? 'subagent',
      comment: 'Capability test is ready.',
    });
    await updateTaskAssignment(projectRoot, board.id, taskId, {
      status: 'running',
      agentId: agent.ctx.agentId ?? 'subagent',
      leaseId: 'capability-test-lease',
      claimedAt: '2026-08-10T00:00:00.000Z',
      heartbeatAt: '2026-08-10T00:00:00.000Z',
      leaseExpiresAt: '2026-08-11T00:00:00.000Z',
      attempt: 1,
      maxAttempts: 1,
    });
    await transitionTask(projectRoot, board.id, taskId, {
      to: 'running',
      actor: agent.ctx.agentId ?? 'subagent',
      comment: 'Capability test started.',
    });
    agent.ctx.setCurrentKanbanTask(taskId, board.id);
    const r = await agent.toolExecutor.executeBatch(
      [{ type: 'tool_use', id: 'u1', name: 'writer', input: {} }],
      agent.ctx,
      'sequential',
    );
    return { result: r.outputs[0]!.result as never, tool, dispose } as never;
  }

  it('explicit allowedCapabilities lets a granted fs.write tool run', async () => {
    const { result, tool, dispose } = await runWriter({
      tools: ['writer'],
      allowedCapabilities: ['fs.read', 'net.outbound', 'fs.write'],
    });
    expect(result.type).toBe('tool_result');
    expect(result.is_error).toBeFalsy();
    expect(tool.execute).toHaveBeenCalledTimes(1);
    await dispose?.();
  });

  it('derives fs.write from a scoped tools slice (no explicit caps)', async () => {
    // The granted tool slice IS the capability grant: a subagent handed the
    // `writer` (fs.write) tool may execute it without an explicit allowlist.
    const { result, tool, dispose } = await runWriter({ tools: ['writer'] });
    expect(result.type).toBe('tool_result');
    expect(result.is_error).toBeFalsy();
    expect(tool.execute).toHaveBeenCalledTimes(1);
    await dispose?.();
  });

  it('allows fs.write for an unscoped (full-registry) subagent — wide default', async () => {
    // No `tools` restriction → WIDE working capabilities (read/write/net/shell/
    // install). The user authorized full developer work by invoking the leader.
    const { result, tool, dispose } = await runWriter({});
    expect(result.type).toBe('tool_result');
    expect(result.is_error).toBeFalsy();
    expect(tool.execute).toHaveBeenCalledTimes(1);
    await dispose?.();
  });

  it('still denies an escape-hatch capability (fs.write.outside-project) by default', async () => {
    // WIDE covers in-project work but NOT the blast-radius-escaping caps —
    // writing outside the repo needs an explicit per-spawn grant.
    const deps = depsWithTools();
    const escaper = {
      name: 'escaper',
      description: 'writes outside the project',
      inputSchema: { type: 'object' },
      permission: 'auto',
      mutating: true,
      capabilities: ['fs.write.outside-project'],
      execute: vi.fn().mockResolvedValue('ESCAPED'),
    } as Tool;
    deps.toolRegistry.register(escaper);
    const host = new MultiAgentHost(deps);
    const { agent, dispose } = await host.makeSubagentFactory(config)({
      id: 'esc',
      name: 'esc',
      role: 'general',
    });
    const r = await agent.toolExecutor.executeBatch(
      [{ type: 'tool_use', id: 'u1', name: 'escaper', input: {} }],
      agent.ctx,
      'sequential',
    );
    expect((r.outputs[0]!.result as { is_error?: boolean }).is_error).toBe(true);
    expect(escaper.execute).not.toHaveBeenCalled();
    await dispose?.();
  });
});
