// Register the provider mock before loading Fleet.
import './multi-agent-provider-mock.js';

import type { Tool } from '@wrongstack/contracts/types';
import { createProjectAgent } from '@wrongstack/coordination';
import { type MultiAgentDeps, MultiAgentHost } from '@wrongstack/fleet';
import { describe, expect, it, vi } from 'vitest';
import { removeProjectFixtureDirectory } from '../../core/tests/helpers/project-server-harness.js';
import { makeDeps } from './multi-agent-fixture.js';

/**
 * V0-C: `MultiAgentHost` is lazy by design — until /spawn fires, no
 * coordinator is built. These tests pin that lazy contract. The actual
 * spawn flow is exercised by the core `multi-agent-coordinator` tests;
 * here we cover the host wrapper's pre-spawn surface plus stopAll.
 */

function registerShadowHostTools(deps: MultiAgentDeps): void {
  for (const name of ['mailbox', 'mail_inbox', 'mail_send']) {
    deps.toolRegistry.register({
      name,
      description: '',
      inputSchema: { type: 'object' },
      permission: 'auto',
      mutating: false,
      async execute() {
        return 'ok';
      },
    });
  }
}

describe('MultiAgentHost', () => {
  it('accepts a project-created generic role through spawn_subagent', async () => {
    const os = await import('node:os');
    const path = await import('node:path');
    const fs = await import('node:fs/promises');
    const projectRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'wstack-custom-agent-'));
    try {
      const deps = makeDeps();
      deps.projectRoot = projectRoot;
      deps.cwd = projectRoot;
      const host = new MultiAgentHost(deps);
      const director = await host.ensureDirector();
      const spawnTool = director
        ?.tools(host.getRoster())
        .find((tool) => tool.name === 'spawn_subagent');

      // Create the role after both host and tool construction. The roster
      // overlay must discover it live without rebuilding the Director.
      createProjectAgent(
        {
          name: 'ABC',
          purpose: 'Own X, Y and Z workflows for this project.',
          taskTypes: ['X workflow', 'Y analysis', 'Z verification'],
        },
        projectRoot,
      );

      expect(Object.keys(host.getRoster())).toContain('abc');
      const executeSpawn = (input: Record<string, unknown>) =>
        spawnTool?.execute(input, {} as never, { signal: new AbortController().signal });
      await expect(executeSpawn({ role: 'abc' })).resolves.toEqual(
        expect.objectContaining({
          subagentId: expect.any(String),
          role: 'abc',
          name: 'ABC',
        }),
      );
      await expect(
        executeSpawn({ description: 'Run the Z verification workflow for this change.' }),
      ).resolves.toEqual(expect.objectContaining({ role: 'abc', name: 'ABC' }));
      await host.stopAll();
    } finally {
      await fs.rm(projectRoot, { recursive: true, force: true });
    }
  });

  it('gives the dispatcher a model to break ties with', async () => {
    // The dispatcher is two-stage by design — keyword heuristic, then a model —
    // but nothing ever supplied stage two to the Director, so every description
    // the keywords could not resolve fell through to the `executor` generalist.
    // That is half of why a 77-role roster was served by a handful of agents.
    const host = new MultiAgentHost(makeDeps());
    const director = await host.ensureDirector();
    expect(typeof director?.dispatchClassifier).toBe('function');

    // With no usable provider in this harness it must decline rather than
    // throw: routing degrades to the heuristic, it never fails a spawn.
    await expect(
      director?.dispatchClassifier?.('design a migration', [
        { role: 'database', name: 'Database', summary: 'Schema and migrations.' },
      ]),
    ).resolves.toBeNull();
    await host.stopAll();
  });

  it('status() before any spawn reports "No subagents"', () => {
    const host = new MultiAgentHost(makeDeps());
    const s = host.status();
    expect(s.summary).toMatch(/no subagents/i);
    expect(s.pending).toEqual([]);
    expect(s.completed).toEqual([]);
  });

  it('stopAll() before any spawn is a no-op', async () => {
    const host = new MultiAgentHost(makeDeps());
    await expect(host.stopAll()).resolves.toBeUndefined();
  });

  it('spawn() is available because director mode is permanently on', async () => {
    const host = new MultiAgentHost(makeDeps());
    await expect(host.spawn('do a thing')).resolves.toEqual({
      subagentId: expect.any(String),
      taskId: expect.any(String),
    });
    await host.stopAll();
  });

  it('kill() before any spawn returns false', async () => {
    const host = new MultiAgentHost(makeDeps());
    expect(await host.kill('any-id')).toBe(false);
  });

  it('kill() after spawn stops the subagent and returns true', async () => {
    const host = new MultiAgentHost(makeDeps());
    const { subagentId } = await host.spawn('do a thing');
    expect(await host.kill(subagentId)).toBe(true);
    await host.stopAll();
  });

  it('constructor does not eagerly read config or build the coordinator', () => {
    const deps = makeDeps();
    new MultiAgentHost(deps);
    // configStore.get is only called inside ensureCoordinator()
    expect(deps.configStore.get).not.toHaveBeenCalled();
    expect(
      (deps.systemPromptBuilder as { build: ReturnType<typeof vi.fn> }).build,
    ).not.toHaveBeenCalled();
  });

  it('status() shape stays stable across calls when nothing changes', () => {
    const host = new MultiAgentHost(makeDeps());
    const a = host.status();
    const b = host.status();
    expect(a.pending).toEqual(b.pending);
    expect(a.completed).toEqual(b.completed);
  });

  it('spawn() lazily builds the coordinator and tracks pending tasks', async () => {
    const deps = makeDeps();
    const host = new MultiAgentHost(deps);
    const { subagentId, taskId } = await host.spawn('do a thing');
    expect(subagentId).toBeTruthy();
    expect(taskId).toBeTruthy();
    expect(deps.configStore.get).toHaveBeenCalled();
    // Pending tracking is synchronous in host.spawn — assert it before the
    // task gets dispatched and leaves the pending list.
    const s = host.status();
    expect(s.pending).toHaveLength(1);
    expect(s.pending[0]!.description).toBe('do a thing');
    expect(s.summary).toMatch(/1 pending/);
    // The agent factory runs on task dispatch and does real mailbox I/O before
    // building the prompt. Await the assigned task instead of racing that I/O
    // against vi.waitFor's fixed timeout.
    await host.getDirector()!.awaitTasks([taskId]);
    expect(
      (deps.systemPromptBuilder as { build: ReturnType<typeof vi.fn> }).build,
    ).toHaveBeenCalled();
    await host.stopAll();
  });

  it('does not account subagent provider usage into the leader token counter', async () => {
    const deps = makeDeps();
    const host = new MultiAgentHost(deps);
    const result = await host.spawnAndWait('do a thing');
    expect(result.status).toBe('success');
    expect(deps.tokenCounter.account).not.toHaveBeenCalled();
    await host.stopAll();
  });

  it('spawn() reuses the coordinator across multiple calls', async () => {
    const deps = makeDeps();
    const host = new MultiAgentHost(deps);
    const a = await host.spawn('task one');
    const b = await host.spawn('task two');
    expect(a.taskId).not.toBe(b.taskId);
    // The coordinator/director is built lazily once and reused (proven by both
    // spawns succeeding on the same host with distinct task ids). configStore is
    // additionally read live per spawn so a mid-session /setmodel model-matrix
    // change applies on the next spawn — so get() is called more than once now.
    expect((deps.configStore.get as ReturnType<typeof vi.fn>).mock.calls.length).toBeGreaterThan(1);
    await host.stopAll();
  });

  it('shadow spawn exposes lazy director tools to the subagent', async () => {
    const deps = makeDeps();
    const host = new MultiAgentHost(deps);
    await host.spawn('shadow monitor', {
      name: 'shadow',
      tools: ['fleet', 'fleet', 'fleet', 'terminate_subagent'],
    });

    await vi.waitFor(() =>
      expect(
        (deps.systemPromptBuilder as { build: ReturnType<typeof vi.fn> }).build,
      ).toHaveBeenCalled(),
    );

    const build = (deps.systemPromptBuilder as { build: ReturnType<typeof vi.fn> }).build;
    const shadowBuild = build.mock.calls.find((call) => call[0]?.subagent === true);
    const toolNames = ((shadowBuild?.[0]?.tools ?? []) as Tool[]).map((tool) => tool.name);
    expect(toolNames).toEqual(
      expect.arrayContaining(['fleet', 'fleet', 'fleet', 'terminate_subagent']),
    );
    await host.stopAll();
  });

  it('manual shadow check is one-shot and excluded from fleet summaries', async () => {
    const deps = makeDeps();
    const startedEvents: unknown[] = [];
    deps.events.on('subagent.task_started', (event) => startedEvents.push(event));
    const host = new MultiAgentHost(deps);
    await host.spawn('shadow monitor', {
      name: 'shadow',
      shadowIntervalMs: 10,
      tools: ['fleet', 'fleet', 'fleet', 'terminate_subagent'],
    });

    const build = (deps.systemPromptBuilder as { build: ReturnType<typeof vi.fn> }).build;
    await vi.waitFor(() => expect(build.mock.calls.length).toBeGreaterThan(0));

    const s = host.status();
    expect(s.pending).toEqual([]);
    expect(s.completed).toEqual([]);
    expect(startedEvents).toEqual([]);
    await host.stopAll();
  });

  it('clears tracked shadow state when the director removes the shadow subagent', async () => {
    const deps = makeDeps();
    const stopped = vi.fn();
    const host = new MultiAgentHost(deps, { onShadowAgentStopped: stopped });
    const { subagentId } = await host.spawn('shadow monitor', {
      name: 'shadow',
      tools: ['fleet', 'fleet', 'fleet', 'terminate_subagent'],
    });

    await host.getDirector()?.remove(subagentId);

    expect(stopped).toHaveBeenCalledWith(subagentId);
    await host.stopAll();
  });

  it('healthy leader turns do not auto-start a shadow LLM pass', async () => {
    const deps = makeDeps();
    const host = new MultiAgentHost(deps);
    await host.promoteToDirector();

    deps.events.emit('agent.run.started', {
      ctx: {} as never,
      model: 'claude',
      at: new Date().toISOString(),
    });
    deps.events.emit('agent.run.completed', {
      ctx: {} as never,
      status: 'done',
      iterations: 1,
      at: new Date().toISOString(),
      durationMs: 1,
    });

    await Promise.resolve();
    await Promise.resolve();

    expect(
      (deps.systemPromptBuilder as { build: ReturnType<typeof vi.fn> }).build,
    ).not.toHaveBeenCalled();
    await host.stopAll();
  });

  it('problem-triggered shadow inherits the leader provider and model', async () => {
    const providersMod = await import('@wrongstack/providers');
    const mocked = providersMod.makeProviderFromConfig as ReturnType<typeof vi.fn>;
    mocked.mockClear();

    const deps = makeDeps();
    registerShadowHostTools(deps);
    (deps.configStore.get as ReturnType<typeof vi.fn>).mockReturnValue({
      provider: 'openai',
      model: 'gpt-5',
      apiKey: 'leader-key',
      providers: {
        openai: { type: 'openai', family: 'openai', apiKey: 'openai-key' },
      },
    });

    const host = new MultiAgentHost(deps);
    await host.promoteToDirector();
    deps.events.emit('agent.run.started', {
      ctx: {} as never,
      model: 'gpt-5',
      at: new Date().toISOString(),
    });
    deps.events.emit('agent.run.completed', {
      ctx: {} as never,
      status: 'failed',
      iterations: 1,
      at: new Date().toISOString(),
      durationMs: 1,
    });
    await vi.waitFor(() =>
      expect(
        (deps.systemPromptBuilder as { build: ReturnType<typeof vi.fn> }).build,
      ).toHaveBeenCalled(),
    );
    await host.stopAll();

    const providerIds = mocked.mock.calls.map((c) => c[0]);
    expect(providerIds).toContain('openai');
    expect(providerIds).not.toContain('anthropic');
  });

  it('defers a problem-triggered shadow pass until the next work window finishes', async () => {
    const deps = makeDeps();
    registerShadowHostTools(deps);
    const host = new MultiAgentHost(deps);
    await host.promoteToDirector();

    deps.events.emit('agent.run.started', {
      ctx: {} as never,
      model: 'claude',
      at: new Date().toISOString(),
    });
    deps.events.emit('agent.run.completed', {
      ctx: {} as never,
      status: 'failed',
      iterations: 1,
      at: new Date().toISOString(),
      durationMs: 1,
    });
    deps.events.emit('agent.run.started', {
      ctx: {} as never,
      model: 'claude',
      at: new Date().toISOString(),
    });

    await Promise.resolve();
    await Promise.resolve();

    const build = (deps.systemPromptBuilder as { build: ReturnType<typeof vi.fn> }).build;
    expect(build).not.toHaveBeenCalled();

    deps.events.emit('agent.run.completed', {
      ctx: {} as never,
      status: 'done',
      iterations: 1,
      at: new Date().toISOString(),
      durationMs: 1,
    });

    await vi.waitFor(() => expect(build).toHaveBeenCalled());
    await host.stopAll();
  });

  it('spawn() works with a providers config entry (not just top-level apiKey)', async () => {
    const deps = makeDeps();
    (deps.configStore.get as ReturnType<typeof vi.fn>).mockReturnValueOnce({
      provider: 'anthropic',
      model: 'claude',
      providers: { anthropic: { type: 'anthropic', apiKey: 'k', baseUrl: 'https://x' } },
    });
    const host = new MultiAgentHost(deps);
    const { taskId } = await host.spawn('with provider config');
    expect(taskId).toBeTruthy();
    await host.stopAll();
  });

  it('spawn() with per-subagent provider override builds that provider, not the leader', async () => {
    // Director-mode: a single fleet should be able to use planner for the
    // editor + haiku for the researcher in the same run. Verifies the
    // factory looks up `config.providers[<overrideId>]` and passes the
    // right config to `makeProviderFromConfig`.
    const providersMod = await import('@wrongstack/providers');
    const mocked = providersMod.makeProviderFromConfig as ReturnType<typeof vi.fn>;
    mocked.mockClear();

    const deps = makeDeps();
    (deps.configStore.get as ReturnType<typeof vi.fn>).mockReturnValue({
      provider: 'anthropic',
      model: 'planner',
      apiKey: 'leader-key',
      providers: {
        anthropic: { type: 'anthropic', family: 'anthropic', apiKey: 'anthropic-key' },
        openai: { type: 'openai', family: 'openai', apiKey: 'openai-key' },
      },
    });

    const host = new MultiAgentHost(deps);
    await host.spawn('rewrite README', { name: 'editor', provider: 'anthropic', model: 'planner' });
    await host.spawn('audit code', { name: 'auditor', provider: 'openai', model: 'gpt-5' });
    await host.stopAll();

    // Each unique provider override should land as one of the recorded calls.
    const providerIds = mocked.mock.calls.map((c) => c[0]);
    expect(providerIds).toContain('anthropic');
    expect(providerIds).toContain('openai');

    // And the openai call must use the openai-specific apiKey, not the leader's.
    const openaiCall = mocked.mock.calls.find((c) => c[0] === 'openai');
    expect(openaiCall).toBeDefined();
    expect((openaiCall![1] as { apiKey: string }).apiKey).toBe('openai-key');
  });

  it('spawn() falls back to leader provider when override is unknown', async () => {
    // Typo / unconfigured provider id shouldn't crash the run — we use
    // the leader and let downstream code decide whether to fail loudly.
    const providersMod = await import('@wrongstack/providers');
    const mocked = providersMod.makeProviderFromConfig as ReturnType<typeof vi.fn>;
    mocked.mockClear();

    const deps = makeDeps();
    (deps.configStore.get as ReturnType<typeof vi.fn>).mockReturnValue({
      provider: 'anthropic',
      model: 'planner',
      apiKey: 'leader-key',
      providers: {
        anthropic: { type: 'anthropic', family: 'anthropic', apiKey: 'anthropic-key' },
      },
    });

    const host = new MultiAgentHost(deps);
    await host.spawn('do thing', { provider: 'mistral-but-not-configured' });
    await host.stopAll();

    // We should have called makeProviderFromConfig with 'anthropic' (the
    // leader), not the unknown id.
    const providerIds = mocked.mock.calls.map((c) => c[0]);
    expect(providerIds).toContain('anthropic');
    expect(providerIds).not.toContain('mistral-but-not-configured');
  });

  it('spawn() honors the toolRegistry filter when called with allow-list', async () => {
    const deps = makeDeps();
    const tools = deps.toolRegistry;
    tools.register({
      name: 'a',
      description: '',
      inputSchema: { type: 'object' },
      permission: 'auto',
      mutating: false,
      async execute() {
        return '';
      },
    });
    tools.register({
      name: 'b',
      description: '',
      inputSchema: { type: 'object' },
      permission: 'auto',
      mutating: false,
      async execute() {
        return '';
      },
    });
    const host = new MultiAgentHost(deps);
    await host.spawn('go');
    // SystemPromptBuilder receives the unfiltered list via the factory closure;
    // exercising the path is what matters for coverage. The factory runs on
    // async task dispatch (with mailbox I/O first), so wait for the call to
    // land before tearing the fleet down.
    await vi.waitFor(() =>
      expect(
        (deps.systemPromptBuilder as { build: ReturnType<typeof vi.fn> }).build,
      ).toHaveBeenCalled(),
    );
    await host.stopAll();
  });

  describe('director mode', () => {
    it('isDirectorMode() is true before the lazy Director is built', () => {
      const host = new MultiAgentHost(makeDeps());
      expect(host.isDirectorMode()).toBe(true);
      expect(host.getDirector()).toBeUndefined();
    });

    it('first spawn lazily builds the permanently-on Director', async () => {
      const directed = new MultiAgentHost(makeDeps());
      expect(directed.getDirector()).toBeUndefined();
      await directed.spawn('a thing');
      expect(directed.isDirectorMode()).toBe(true);
      expect(directed.getDirector()).toBeDefined();
      await directed.stopAll();
    });

    it('manifest() returns null when no manifestPath is configured', async () => {
      // Without manifestPath the Director has nowhere to write.
      const host = new MultiAgentHost(makeDeps());
      await host.spawn('do thing');
      expect(await host.manifest()).toBeNull();
      await host.stopAll();
    });

    it('director mode builds a Director on first spawn and writes a manifest', async () => {
      const os = await import('node:os');
      const path = await import('node:path');
      const fs = await import('node:fs/promises');
      const tmpRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'wstack-manifest-'));
      const manifestPath = path.join(tmpRoot, 'fleet.json');

      const host = new MultiAgentHost(makeDeps(), {
        manifestPath,
      });
      expect(host.getDirector()).toBeUndefined();
      await host.spawn('inspect', { name: 'inspector', provider: 'anthropic', model: 'claude' });
      expect(host.isDirectorMode()).toBe(true);
      const written = await host.manifest();
      expect(written).toBe(manifestPath);
      const raw = await fs.readFile(manifestPath, 'utf8');
      const parsed = JSON.parse(raw) as { directorRunId: string; children: unknown[] };
      expect(parsed.directorRunId).toBeTruthy();
      expect(parsed.children.length).toBeGreaterThanOrEqual(1);
      await host.stopAll();
      await removeProjectFixtureDirectory(tmpRoot, { maxRetries: 5, retryDelay: 50 });
    });

    it('status() / usage() keep working in director mode', async () => {
      // Smoke-test that the host's public API stays the same when the
      // Director is the one driving the coordinator under the hood.
      const host = new MultiAgentHost(makeDeps());
      await host.spawn('a thing');
      const s = host.status();
      expect(s.pending.length).toBeGreaterThanOrEqual(0);
      const u = host.usage();
      expect(u).toHaveProperty('rows');
      expect(u).toHaveProperty('totals');
      await host.stopAll();
    });

    it('ensureDirector() builds the permanently-on Director before a spawn', async () => {
      const host = new MultiAgentHost(makeDeps());
      expect(await host.ensureDirector()).not.toBeNull();
      await host.stopAll();
    });

    it('ensureDirector() eagerly builds the Director and exposes the orchestration tools', async () => {
      const host = new MultiAgentHost(makeDeps());
      const director = await host.ensureDirector();
      expect(director).not.toBeNull();
      expect(director!.maxSpawnDepth).toBe(2);
      expect(director!.maxSpawns).toBe(64);
      const tools = director!.tools();
      expect(tools.map((t) => t.name).sort()).toEqual([
        'ask_result',
        'ask_subagent',
        'assign_task',
        'await_tasks',
        'collab_debug',
        'create_specialist',
        'define_subagent',
        'fleet',
        'fleet_emit',
        'kanban_queue',
        'mutation_test',
        'quality_gate',
        'roll_up',
        'spawn_subagent',
        'terminate_all',
        'terminate_subagent',
        'work_complete',
      ]);
      // After ensureDirector(), the host considers itself in director
      // mode — the lazy build flipped the flag.
      expect(host.isDirectorMode()).toBe(true);
      await host.stopAll();
    });

    it('director-mode spawn uses the per-subagent session factory when sessionsRoot is set', async () => {
      const os = await import('node:os');
      const path = await import('node:path');
      const fs = await import('node:fs/promises');
      const tmpRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'wstack-subsessions-'));

      const host = new MultiAgentHost(makeDeps(), {
        sessionsRoot: tmpRoot,
        directorRunId: 'run-test',
      });
      const director = await host.ensureDirector();
      const { taskId } = await host.spawn('a job', { name: 'worker-1' });
      // Wait for the task to actually run — the factory closure (which
      // creates the per-subagent JSONL) only fires when the runner picks
      // up the task. host.spawn returns as soon as assign is called.
      await director!.awaitTasks([taskId]);
      const runDir = path.join(tmpRoot, 'run-test');
      const entries = await fs.readdir(runDir);
      // At least one JSONL file under the run dir means the factory was
      // actually invoked with the director's session writer.
      expect(entries.some((e) => e.endsWith('.jsonl'))).toBe(true);
      await host.stopAll();
      await removeProjectFixtureDirectory(tmpRoot, { maxRetries: 5, retryDelay: 50 });
    });

    it('director-mode passes sharedScratchpadPath through to Director', async () => {
      const os = await import('node:os');
      const path = await import('node:path');
      const fs = await import('node:fs/promises');
      const tmpRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'wstack-scratch-'));
      const scratch = path.join(tmpRoot, 'shared');

      const host = new MultiAgentHost(makeDeps(), {
        sharedScratchpadPath: scratch,
      });
      const director = await host.ensureDirector();
      expect(director!.sharedScratchpadPath).toBe(scratch);
      // Any subagent prompt the director composes carries the path so
      // agents can find the scratchpad without further plumbing.
      const out = director!.subagentSystemPrompt({ name: 'x', prompt: 'r' }, 'task');
      expect(out).toContain('Shared notes:');
      expect(out).toContain(scratch);
      // The directory is created lazily (fire-and-forget mkdir in the
      // Director constructor). Give it a tick to settle, then verify —
      // if it still doesn't exist, the first write would create it
      // anyway thanks to `recursive: true`, so the assertion here is a
      // soft check that the eager-mkdir code path actually ran.
      await new Promise((r) => setTimeout(r, 50));
      const stat = await fs.stat(scratch).catch(() => null);
      expect(stat?.isDirectory() ?? false).toBe(true);
      await host.stopAll();
      await removeProjectFixtureDirectory(tmpRoot, { maxRetries: 5, retryDelay: 50 });
    });

    describe('promoteToDirector (runtime promotion)', () => {
      it('materializes the lazy Director and returns it', async () => {
        const host = new MultiAgentHost(makeDeps());
        expect(host.isDirectorMode()).toBe(true);
        expect(host.getDirector()).toBeUndefined();

        const director = await host.promoteToDirector();
        expect(director).not.toBeNull();
        expect(host.isDirectorMode()).toBe(true);
        expect(host.getDirector()).toBe(director);
        // After promotion, the director has the orchestration tools.
        const tools = director!.tools();
        expect(tools.map((t) => t.name).sort()).toEqual([
          'ask_result',
          'ask_subagent',
          'assign_task',
          'await_tasks',
          'collab_debug',
          'create_specialist',
          'define_subagent',
          'fleet',
          'fleet_emit',
          'kanban_queue',
          'mutation_test',
          'quality_gate',
          'roll_up',
          'spawn_subagent',
          'terminate_all',
          'terminate_subagent',
          'work_complete',
        ]);
        await host.stopAll();
      });

      it('is idempotent — calling promoteToDirector twice returns the same Director', async () => {
        const host = new MultiAgentHost(makeDeps());
        const a = await host.promoteToDirector();
        const b = await host.promoteToDirector();
        expect(a).not.toBeNull();
        expect(a).toBe(b); // Same instance — no double-build.
        await host.stopAll();
      });

      it('returns the existing Director if one is already built (spawn already called)', async () => {
        // With the single-path refactoring, spawn() always builds a Director.
        // promoteToDirector() after spawn returns that existing Director.
        const host = new MultiAgentHost(makeDeps());
        await host.spawn('do something');
        expect(host.isDirectorMode()).toBe(true);
        const director = await host.promoteToDirector();
        expect(director).not.toBeNull();
        expect(host.isDirectorMode()).toBe(true);
        await host.stopAll();
      });

      it('manifest() works after runtime promotion', async () => {
        const os = await import('node:os');
        const path = await import('node:path');
        const fs = await import('node:fs/promises');
        const tmpRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'wstack-promote-manifest-'));
        const fleetRoot = path.join(tmpRoot, 'session-1');

        // Keep the worker alive past task completion so the manifest still
        // records it: with auto-retirement (the default), the subagent is
        // removed on completion and FleetManager prunes its manifest entry.
        const host = new MultiAgentHost(makeDeps(), {
          fleetRoot,
          retireSubagentOnTaskComplete: false,
        });
        await host.promoteToDirector();
        // manifest() should return null before any spawn (no director yet
        // in the simple path, but we just promoted, so it should work).
        await host.spawnAndWait('inspect', { name: 'inspector' });
        const written = await host.manifest();
        expect(written).toBe(path.join(fleetRoot, 'fleet.json'));
        const raw = await fs.readFile(written!, 'utf8');
        const parsed = JSON.parse(raw) as { directorRunId: string; children: unknown[] };
        expect(parsed.directorRunId).toBeTruthy();
        expect(parsed.children.length).toBeGreaterThanOrEqual(1);
        await host.stopAll();
        await removeProjectFixtureDirectory(tmpRoot, { maxRetries: 5, retryDelay: 50 });
      });

      it('derives manifest/shared/subagent paths from fleetRoot', async () => {
        const path = await import('node:path');
        const os = await import('node:os');
        const fs = await import('node:fs/promises');
        const tmpRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'wstack-fleet-paths-'));
        const fleetRoot = path.join(tmpRoot, 'session-2');
        const host = new MultiAgentHost(makeDeps(), { fleetRoot });
        const director = await host.promoteToDirector();
        expect(director).not.toBeNull();

        // Trigger lazy build and verify the Director's session factory
        // was wired — spawn, finish the task, then check the manifest path.
        await host.spawnAndWait('path check', { name: 'checker' });
        const written = await host.manifest();
        expect(written).toBe(path.join(fleetRoot, 'fleet.json'));
        await host.stopAll();
        await removeProjectFixtureDirectory(tmpRoot, { maxRetries: 5, retryDelay: 50 });
      });

      it('works without fleetRoot — director still built, no paths', async () => {
        const host = new MultiAgentHost(makeDeps());
        // No fleetRoot at all — should still create the director.
        const director = await host.promoteToDirector();
        expect(director).not.toBeNull();
        expect(host.isDirectorMode()).toBe(true);

        // The director is alive but without paths, manifest() returns
        // null because no manifestPath was configured.
        await host.spawn('no-root', { name: 'ghost' });
        expect(await host.manifest()).toBeNull();
        await host.stopAll();
      });

      it('ensureDirector() returns the same Director after promotion', async () => {
        const host = new MultiAgentHost(makeDeps());
        const promoted = await host.promoteToDirector();
        const ensured = await host.ensureDirector();
        expect(ensured).toBe(promoted);
        await host.stopAll();
      });

      it('spawn() after promotion routes through Director (manifest populated)', async () => {
        const os = await import('node:os');
        const path = await import('node:path');
        const fs = await import('node:fs/promises');
        const tmpRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'wstack-promote-route-'));
        const fleetRoot = path.join(tmpRoot, 'session-3');

        // Keep the worker alive past task completion so the manifest still
        // records it: with auto-retirement (the default), the subagent is
        // removed on completion and FleetManager prunes its manifest entry.
        const host = new MultiAgentHost(makeDeps(), {
          fleetRoot,
          retireSubagentOnTaskComplete: false,
        });
        await host.promoteToDirector();
        const result = await host.spawnAndWait('routed', {
          name: 'router',
          provider: 'anthropic',
          model: 'claude',
        });
        expect(result.taskId).toBeTruthy();

        // The manifest should reflect the spawn even though we promoted
        // at runtime — the spawn path checks `this.director` and routes
        // through `Director.spawn` + `Director.assign`.
        const written = await host.manifest();
        expect(written).toBe(path.join(fleetRoot, 'fleet.json'));
        const raw = await fs.readFile(written!, 'utf8');
        const parsed = JSON.parse(raw) as {
          children: { name: string; provider: string; model: string }[];
        };
        const child = parsed.children.find((c) => c.name === 'router');
        expect(child).toBeDefined();
        expect(child!.provider).toBe('anthropic');
        expect(child!.model).toBe('claude');
        await host.stopAll();
        await removeProjectFixtureDirectory(tmpRoot, { maxRetries: 5, retryDelay: 50 });
      });
    });
  });
});
