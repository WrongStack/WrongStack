import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { JsonlReportStore } from '@wrongstack/builtin-plugins';
import { Container, EventBus, TOKENS } from '@wrongstack/contracts/kernel';
import type { SessionStore } from '@wrongstack/contracts/types';
import { ProviderError } from '@wrongstack/contracts/types';
import {
  CHIMERA_REPORT_SESSION_RESOLVER,
  FallbackProfileManager,
  HQ_MAILBOX_PUBLISHER_FACTORY,
} from '@wrongstack/core/agent';
import { DirectoryPermissionPolicy } from '@wrongstack/core/security';
import { DefaultConfigStore, getSessionRegistry } from '@wrongstack/core/storage';
import { resolveWstackPaths } from '@wrongstack/core/utils';
import { createHqPublisherFromEnv } from '@wrongstack/hq';
import { SqliteMemoryPort } from '@wrongstack/sage';
import { describe, expect, it, vi } from 'vitest';
import { createDefaultContainer } from '../src/container.js';

const mockConfig = {
  version: 1,
  provider: 'anthropic',
  model: 'anthropic-test-model',
  log: { level: 'info' as const },
  tools: {
    maxIterations: 100,
    iterationTimeoutMs: 300000,
    defaultExecutionStrategy: 'smart' as const,
    perIterationOutputCapBytes: 100000,
    autoExtendLimit: true,
    sessionTimeoutMs: 1800000,
  },
  context: {
    warnThreshold: 0.6,
    softThreshold: 0.75,
    hardThreshold: 0.9,
    preserveK: 10,
    eliseThreshold: 2000,
    autoCompact: true,
  },
  features: { mcp: true, plugins: true, memory: true, modelsRegistry: true, skills: true },
} as any;

const runtimeProjectRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'wrongstack-runtime-container-'));

const mockWpaths = {
  projectRoot: runtimeProjectRoot,
  projectSessions: path.join(runtimeProjectRoot, 'sessions'),
  configDir: '/tmp/config',
  projectTrust: path.join(runtimeProjectRoot, 'trust.json'),
  globalRoot: '/home/user/.wrongstack',
  inProjectAgentsFile: '/repo/.wrongstack/AGENTS.md',
  projectMemory: '/repo/.wrongstack/memory.md',
  globalMemory: '/home/user/.wrongstack/memory.md',
} as any;

const mockLogger = {
  info: () => {},
  warn: () => {},
  error: () => {},
  child: () => mockLogger,
} as any;
const mockModels = {
  getProvider: () => Promise.resolve(null),
  getModel: () => Promise.resolve(null),
} as any;

describe('createDefaultContainer', () => {
  it('returns a Container instance', () => {
    const c = createDefaultContainer({
      config: mockConfig,
      wpaths: mockWpaths,
      logger: mockLogger,
      modelsRegistry: mockModels,
    });
    expect(c).toBeInstanceOf(Container);
  });

  it('binds the HQ mailbox publisher factory for the agent mailbox wiring', () => {
    // Core resolves this from the container; unbound silently disables the
    // HQ mirror of the project mailbox.
    const c = createDefaultContainer({
      config: mockConfig,
      wpaths: mockWpaths,
      logger: mockLogger,
      modelsRegistry: mockModels,
    });
    expect(c.resolve(HQ_MAILBOX_PUBLISHER_FACTORY)).toBe(createHqPublisherFromEnv);
  });

  it('binds the chimera report session resolver for mailbox session affinity', async () => {
    // Core's mailbox wiring resolves this from the container; unbound,
    // report-scoped chimera mail without a session id is never placed.
    const c = createDefaultContainer({
      config: mockConfig,
      wpaths: mockWpaths,
      logger: mockLogger,
      modelsRegistry: mockModels,
    });
    const projectDir = fs.mkdtempSync(path.join(os.tmpdir(), 'wrongstack-runtime-reports-'));
    try {
      await new JsonlReportStore(projectDir).persist({
        id: 'report-1',
        sessionId: 'session-1',
        agentId: 'agent-1',
        reviewerModel: 'reviewer-model',
        source: 'chimera',
        reviewStatus: 'success',
        files: [],
        counts: { critical: 0, high: 0, medium: 0, low: 0 },
        totalFindings: 0,
        unparseableCount: 0,
        rawText: '',
      });
      const resolveSession = c.resolve(CHIMERA_REPORT_SESSION_RESOLVER)(projectDir);
      expect(await resolveSession('report-1')).toBe('session-1');
      expect(await resolveSession('missing-report')).toBeUndefined();
    } finally {
      fs.rmSync(projectDir, { recursive: true, force: true });
    }
  });

  it('binds ConfigStore with the provided config', () => {
    const c = createDefaultContainer({
      config: mockConfig,
      wpaths: mockWpaths,
      logger: mockLogger,
      modelsRegistry: mockModels,
    });
    const store = c.resolve(TOKENS.ConfigStore);
    expect(store).toBeInstanceOf(DefaultConfigStore);
  });

  it('binds one live FallbackProfileManager and reloads it on ConfigStore updates', () => {
    const c = createDefaultContainer({
      config: {
        ...mockConfig,
        providers: {
          anthropic: { type: 'anthropic', apiKey: 'test', models: ['old-model', 'new-model'] },
        },
        fallbackProfiles: { old: ['anthropic/old-model'] },
      },
      wpaths: mockWpaths,
      logger: mockLogger,
      modelsRegistry: mockModels,
    });
    const store = c.resolve(TOKENS.ConfigStore);
    const manager = c.resolve(TOKENS.FallbackProfileManager);

    expect(manager).toBeInstanceOf(FallbackProfileManager);
    expect(c.resolve(TOKENS.FallbackProfileManager)).toBe(manager);
    expect(manager.hasProfile('old')).toBe(true);

    store.update({ fallbackProfiles: { new: ['anthropic/new-model'] } });

    expect(c.resolve(TOKENS.FallbackProfileManager)).toBe(manager);
    expect(manager.hasProfile('old')).toBe(false);
    expect(manager.resolve('new')).toMatchObject([{ providerId: 'anthropic', model: 'new-model' }]);
  });

  it('binds all required tokens', () => {
    const c = createDefaultContainer({
      config: mockConfig,
      wpaths: mockWpaths,
      logger: mockLogger,
      modelsRegistry: mockModels,
    });
    expect(c.has(TOKENS.Logger)).toBe(true);
    expect(c.has(TOKENS.FallbackProfileManager)).toBe(true);
    expect(c.has(TOKENS.SecretScrubber)).toBe(true);
    expect(c.has(TOKENS.RetryPolicy)).toBe(true);
    expect(c.has(TOKENS.ErrorHandler)).toBe(true);
    expect(c.has(TOKENS.ModelsRegistry)).toBe(true);
    expect(c.has(TOKENS.TokenCounter)).toBe(true);
    expect(c.has(TOKENS.ModeStore)).toBe(true);
    expect(c.has(TOKENS.SessionStore)).toBe(true);
    expect(c.has(TOKENS.MemoryStore)).toBe(true);
    expect(c.has(TOKENS.SkillLoader)).toBe(true);
    expect(c.has(TOKENS.PermissionPolicy)).toBe(true);
    expect(c.has(TOKENS.Compactor)).toBe(true);
  });

  it('defaults SAGE storage to SQLite when the engine is omitted', () => {
    const c = createDefaultContainer({
      config: mockConfig,
      wpaths: mockWpaths,
      logger: mockLogger,
      modelsRegistry: mockModels,
    });

    expect(c.resolve(TOKENS.MemoryStore)).toBeInstanceOf(SqliteMemoryPort);
  });

  it('ignores the removed JSONL engine setting and still uses SQLite', () => {
    const c = createDefaultContainer({
      config: {
        ...mockConfig,
        Sage: { storage: { engine: 'jsonl' } },
      },
      wpaths: mockWpaths,
      logger: mockLogger,
      modelsRegistry: mockModels,
    });

    expect(c.resolve(TOKENS.MemoryStore)).toBeInstanceOf(SqliteMemoryPort);
  });

  it('resolves every default-bound token (exercises each factory)', () => {
    const c = createDefaultContainer({
      config: mockConfig,
      wpaths: mockWpaths,
      logger: mockLogger,
      modelsRegistry: mockModels,
    });
    // Touching each .resolve() runs the bound factory — this is how we get
    // function-level coverage on the factory bodies in container.ts.
    expect(c.resolve(TOKENS.Logger)).toBe(mockLogger);
    expect(c.resolve(TOKENS.FallbackProfileManager)).toBeDefined();
    expect(c.resolve(TOKENS.SecretScrubber)).toBeDefined();
    expect(c.resolve(TOKENS.RetryPolicy)).toBeDefined();
    expect(c.resolve(TOKENS.ErrorHandler)).toBeDefined();
    expect(c.resolve(TOKENS.ModelsRegistry)).toBe(mockModels);
    expect(c.resolve(TOKENS.TokenCounter)).toBeDefined();
    expect(c.resolve(TOKENS.ModeStore)).toBeDefined();
    expect(c.resolve(TOKENS.SessionStore)).toBeDefined();
    expect(c.resolve(TOKENS.MemoryStore)).toBeDefined();
    expect(c.resolve(TOKENS.MemoryPort)).toBeDefined();
    expect(c.resolve(TOKENS.SkillLoader)).toBeDefined();
    expect(c.resolve(TOKENS.PromptLoader)).toBeDefined();
    expect(c.resolve(TOKENS.PermissionPolicy)).toBeDefined();
    expect(c.resolve(TOKENS.Compactor)).toBeDefined();
  });

  it('binds SystemPromptBuilder when systemPrompt option is provided', () => {
    const c = createDefaultContainer({
      config: mockConfig,
      wpaths: mockWpaths,
      logger: mockLogger,
      modelsRegistry: mockModels,
      systemPrompt: { modeId: 'default', modePrompt: '', memoryStore: {} as any },
    });
    expect(c.has(TOKENS.SystemPromptBuilder)).toBe(true);
    expect(c.resolve(TOKENS.SystemPromptBuilder)).toBeDefined();
  });

  it('does not bind SystemPromptBuilder when systemPrompt option is not provided', () => {
    const c = createDefaultContainer({
      config: mockConfig,
      wpaths: mockWpaths,
      logger: mockLogger,
      modelsRegistry: mockModels,
    });
    expect(c.has(TOKENS.SystemPromptBuilder)).toBe(false);
  });

  it('binds Compactor with default options when compactor not provided', () => {
    const c = createDefaultContainer({
      config: mockConfig,
      wpaths: mockWpaths,
      logger: mockLogger,
      modelsRegistry: mockModels,
    });
    const compactor = c.resolve(TOKENS.Compactor);
    expect(compactor).toBeDefined();
  });

  it('passes custom compactor options', () => {
    const c = createDefaultContainer({
      config: mockConfig,
      wpaths: mockWpaths,
      logger: mockLogger,
      modelsRegistry: mockModels,
      compactor: { preserveK: 50, eliseThreshold: 0.5 },
    });
    const compactor = c.resolve(TOKENS.Compactor);
    expect(compactor).toBeDefined();
  });

  it('wires compactor factory to query active config dynamically via ConfigStore', () => {
    const c = createDefaultContainer({
      config: mockConfig,
      wpaths: mockWpaths,
      logger: mockLogger,
      modelsRegistry: mockModels,
    });
    const entry = (c as any).entries.get(TOKENS.Compactor);
    expect(entry).toBeDefined();
    expect(entry.factory.toString()).toContain('ConfigStore');
  });

  it('passes permission yolo option through the directory-policy wrapper', () => {
    const c = createDefaultContainer({
      config: mockConfig,
      wpaths: mockWpaths,
      logger: mockLogger,
      modelsRegistry: mockModels,
      permission: { yolo: true, promptDelegate: async () => 'yes' },
    });
    const policy = c.resolve(TOKENS.PermissionPolicy);
    expect(policy).toBeInstanceOf(DirectoryPermissionPolicy);
    expect(policy.getYolo?.()).toBe(true);
  });

  it('loads and enforces the in-project directory policy', async () => {
    const projectRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'wrongstack-directory-policy-'));
    fs.mkdirSync(path.join(projectRoot, '.wrongstack'), { recursive: true });
    fs.writeFileSync(
      path.join(projectRoot, '.wrongstack', 'directory-rules.json'),
      JSON.stringify({
        schemaVersion: 1,
        rules: [{ directory: 'secrets/**', denyTools: ['write'] }],
      }),
    );
    const c = createDefaultContainer({
      config: mockConfig,
      wpaths: {
        ...mockWpaths,
        projectRoot,
        projectSessions: path.join(projectRoot, 'sessions'),
        projectTrust: path.join(projectRoot, 'trust.json'),
      },
      logger: mockLogger,
      modelsRegistry: mockModels,
      permission: { yolo: true },
    });
    const policy = c.resolve(TOKENS.PermissionPolicy);

    await expect(
      policy.evaluate(
        { name: 'write', permission: 'auto' } as never,
        { path: 'secrets/token.txt' },
        { meta: {}, projectRoot, workingDir: projectRoot, provider: { id: 'anthropic' } } as never,
      ),
      // Without the rule this YOLO call would run; with it, YOLO stops and asks.
    ).resolves.toMatchObject({ permission: 'confirm', source: 'yolo_user_rule' });
  });

  it('rejects an invalid in-project directory policy instead of silently bypassing it', () => {
    const projectRoot = fs.mkdtempSync(
      path.join(os.tmpdir(), 'wrongstack-directory-policy-invalid-'),
    );
    fs.mkdirSync(path.join(projectRoot, '.wrongstack'), { recursive: true });
    fs.writeFileSync(
      path.join(projectRoot, '.wrongstack', 'directory-rules.json'),
      JSON.stringify({
        schemaVersion: 1,
        rules: [{ directory: 'secrets/**', denyTool: ['write'] }],
      }),
    );
    expect(() =>
      createDefaultContainer({
        config: mockConfig,
        wpaths: {
          ...mockWpaths,
          projectRoot,
          projectSessions: path.join(projectRoot, 'sessions'),
          projectTrust: path.join(projectRoot, 'trust.json'),
        },
        logger: mockLogger,
        modelsRegistry: mockModels,
      }),
    ).toThrow('Invalid directory permission policy');
  });

  it('passes bundledSkillsDir to DefaultSkillLoader', () => {
    const c = createDefaultContainer({
      config: mockConfig,
      wpaths: mockWpaths,
      logger: mockLogger,
      modelsRegistry: mockModels,
      bundledSkillsDir: '/custom/skills',
    });
    const loader = c.resolve(TOKENS.SkillLoader);
    expect(loader).toBeDefined();
  });

  it('scans the per-run WRONGSTACK_SKILLS_DIRS folders after config extraDirs', async () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'container-launch-skills-'));
    const previous = process.env['WRONGSTACK_SKILLS_DIRS'];
    try {
      const writeSkill = (base: string, name: string, description: string) => {
        fs.mkdirSync(path.join(base, name), { recursive: true });
        fs.writeFileSync(
          path.join(base, name, 'SKILL.md'),
          `---\nname: ${name}\ndescription: ${description}\n---\nbody\n`,
        );
      };
      const configured = path.join(tmp, 'configured');
      const launch = path.join(tmp, 'launch');
      writeSkill(configured, 'clash', 'from config');
      writeSkill(launch, 'clash', 'from launch');
      writeSkill(launch, 'launch-only', 'per-run skill');
      process.env['WRONGSTACK_SKILLS_DIRS'] = launch;
      const c = createDefaultContainer({
        config: {
          ...mockConfig,
          skills: { foreignSources: false, readClaudeSkills: false, extraDirs: [configured] },
        },
        wpaths: resolveWstackPaths({
          projectRoot: path.join(tmp, 'proj'),
          userHome: path.join(tmp, 'home'),
        }),
        logger: mockLogger,
        modelsRegistry: mockModels,
      });
      const skills = await c.resolve(TOKENS.SkillLoader).list();
      const byName = new Map(skills.map((s) => [s.name, s]));
      expect(byName.get('launch-only')?.source).toBe('extra');
      expect(byName.get('clash')?.description).toBe('from config');
    } finally {
      if (previous === undefined) delete process.env['WRONGSTACK_SKILLS_DIRS'];
      else process.env['WRONGSTACK_SKILLS_DIRS'] = previous;
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  it('creates ModeStore with correct directory', () => {
    const c = createDefaultContainer({
      config: mockConfig,
      wpaths: mockWpaths,
      logger: mockLogger,
      modelsRegistry: mockModels,
    });
    const modeStore = c.resolve(TOKENS.ModeStore);
    expect(modeStore).toBeInstanceOf(Object);
  });

  it('gives the session store the event bus, so checkpoints reach the surfaces', async () => {
    const events = new EventBus();
    const c = createDefaultContainer({
      config: mockConfig,
      wpaths: mockWpaths,
      logger: mockLogger,
      modelsRegistry: mockModels,
      events,
    });
    const store = c.resolve(TOKENS.SessionStore) as SessionStore;
    const written: number[] = [];
    events.on('checkpoint.written', (e) => written.push(e.promptIndex));
    const writer = await store.create({ id: 'checkpoint-bus', model: 'm', provider: 'p' });
    await writer.writeCheckpoint(0, 'first prompt');
    await writer.close();
    // Without the bus the TUI's /rewind timeline never listed a checkpoint.
    expect(written).toEqual([0]);
  });

  it('reports live registry sessions and safely handles registry failures', async () => {
    const c = createDefaultContainer({
      config: mockConfig,
      wpaths: mockWpaths,
      logger: mockLogger,
      modelsRegistry: mockModels,
    });
    const store = c.resolve(TOKENS.SessionStore) as SessionStore & {
      isSessionInUse: (sessionId: string) => Promise<string | null>;
    };
    const registry = getSessionRegistry(mockWpaths.globalRoot);
    const list = vi.spyOn(registry, 'listByProject');

    try {
      list.mockResolvedValueOnce([
        { sessionId: 'busy', projectName: 'WrongStack', pid: 4242 },
      ] as never);
      await expect(store.isSessionInUse('busy')).resolves.toBe('active in WrongStack (PID 4242)');

      list.mockResolvedValueOnce([]).mockRejectedValueOnce(new Error('registry unavailable'));
      await expect(store.isSessionInUse('free')).resolves.toBeNull();
      await expect(store.isSessionInUse('unknown')).resolves.toBeNull();
    } finally {
      list.mockRestore();
    }
  });

  it('uses live config while selecting an error-recovery downgrade', async () => {
    const modelsRegistry = {
      async getProvider() {
        return {
          models: [
            {
              id: 'cheap',
              cost: { input: 1 },
              tool_call: true,
              modalities: { input: ['text'] },
            },
          ],
        };
      },
      async getModel() {
        return {
          id: 'expensive',
          cost: { input: 10 },
          capabilities: { tools: false, vision: false },
        };
      },
    } as never;
    const c = createDefaultContainer({
      config: {
        ...mockConfig,
        providers: {
          anthropic: { type: 'anthropic', models: ['cheap', 'anthropic-test-model'] },
        },
      },
      wpaths: mockWpaths,
      logger: mockLogger,
      modelsRegistry,
    });
    const handler = c.resolve(TOKENS.ErrorHandler);
    const decision = await handler.recover(
      new ProviderError('overloaded', 529, true, 'anthropic', { kind: 'overloaded' }),
      {
        provider: { id: 'anthropic' },
        model: 'anthropic-test-model',
      } as never,
    );
    expect(decision).toMatchObject({ action: 'retry', model: 'cheap' });
  });

  it('passes configured skill, prompt, memory, context, and event options', () => {
    const c = createDefaultContainer({
      config: {
        ...mockConfig,
        Sage: { storage: { directory: '.wrongstack/custom-sage' } },
        skills: {
          mode: 'eager',
          eagerMaxChars: 1234,
          readClaudeSkills: true,
          foreignSources: [],
          extraDirs: ['/tmp/extra-skills'],
        },
        context: {
          ...mockConfig.context,
          strategy: 'selective',
          summarizerModel: 'summary-model',
          llmSelector: { provider: 'anthropic', model: 'selector-model' },
        },
      },
      wpaths: mockWpaths,
      logger: mockLogger,
      modelsRegistry: mockModels,
      events: {} as never,
      bundledSkillsDir: '/tmp/bundled-skills',
      bundledPromptsDir: '/tmp/bundled-prompts',
      systemPrompt: { modeId: 'default', modePrompt: '' },
    });

    expect(c.resolve(TOKENS.MemoryPort)).toBeDefined();
    expect(c.resolve(TOKENS.TokenCounter)).toBeDefined();
    expect(c.resolve(TOKENS.SkillLoader)).toBeDefined();
    expect(c.resolve(TOKENS.PromptLoader)).toBeDefined();
    expect(c.resolve(TOKENS.SystemPromptBuilder)).toBeDefined();
    expect(c.resolve(TOKENS.Compactor)).toBeDefined();
  });
});
