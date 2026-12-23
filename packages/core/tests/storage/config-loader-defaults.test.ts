import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { stripUnsafeInProjectFields } from '../../src/storage/config-loader/in-project-policy.js';
import { DefaultConfigLoader, repairConfigDefaults } from '../../src/storage/config-loader.js';
import { resolveWstackPaths } from '../../src/utils/wstack-paths.js';

describe('DefaultConfigLoader', () => {
  let projectRoot: string;
  let userHome: string;

  beforeEach(async () => {
    projectRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'wstack-cfg-proj-'));
    userHome = await fs.mkdtemp(path.join(os.tmpdir(), 'wstack-cfg-home-'));
  });
  afterEach(async () => {
    await fs.rm(projectRoot, { recursive: true, force: true });
    await fs.rm(userHome, { recursive: true, force: true });
    delete process.env['WRONGSTACK_PROVIDER'];
    delete process.env['WRONGSTACK_MODEL'];
  });

  function loader() {
    const paths = resolveWstackPaths({ projectRoot, userHome });
    const profileCfgPath = paths.profileConfig('default');
    return { loader: new DefaultConfigLoader({ paths }), paths, profileCfgPath };
  }

  it('returns behavior defaults with no files (no hardcoded provider/model)', async () => {
    const { loader: l, paths, profileCfgPath } = loader();
    const cfg = await l.load();
    expect(cfg.provider).toBeUndefined();
    expect(cfg.model).toBeUndefined();
    expect(cfg.context.mode).toBe('balanced');
    expect(cfg.context.softThreshold).toBe(0.75);
    expect(cfg.tools.maxIterations).toBe(0);
    expect(cfg.features.mcp).toBe(true);
    expect(cfg.features.toolCoach).toBe(true);
    expect(cfg.mcpServers).toEqual({});

    // Bootstrap config only stores version + activeProfile
    const bootstrap = JSON.parse(await fs.readFile(paths.globalConfig, 'utf8'));
    expect(bootstrap.version).toBe(1);
    expect(bootstrap.activeProfile).toBe('default');

    // Full behavior defaults are now persisted to the profile config
    const written = JSON.parse(await fs.readFile(profileCfgPath, 'utf8'));
    expect(written.provider).toBeUndefined();
    expect(written.model).toBeUndefined();
    expect(written.version).toBe(1);
    expect(written.configScope).toBe('global');
    expect(written.maxConcurrent).toBe(10);
    expect(written.context.mode).toBe('balanced');
    expect(written.context.strategy).toBe('hybrid');
    expect(written.features.toolCoach).toBe(true);
    expect(written).toMatchObject({ yolo: false, autonomy: { defaultMode: 'off', yolo: false } });
    expect(written.autonomy.autoProceedDelayMs).toBe(15_000);
    expect(written.autonomy.enhanceDelayMs).toBe(15_000);
    expect(written.autonomy.autoProceedMaxIterations).toBe(0);
    expect(written.modelRuntime.reasoning).toEqual({
      mode: 'auto',
      effort: 'medium',
      preserve: false,
    });
  });

  it('migrates the legacy `superMemory` key into `Sage` without losing user settings', async () => {
    const { loader: l, profileCfgPath } = loader();
    await fs.mkdir(path.dirname(profileCfgPath), { recursive: true });
    await fs.writeFile(
      profileCfgPath,
      JSON.stringify({
        version: 1,
        superMemory: {
          inject: { turnContext: true },
          storage: { directory: '.custom/memories' },
        },
      }),
    );
    const cfg = await l.load();
    const sage = (cfg as unknown as Record<string, unknown>)['Sage'] as {
      inject?: { turnContext?: boolean };
      storage?: { directory?: string };
    };
    expect(sage?.inject?.turnContext).toBe(true);
    expect(sage?.storage?.directory).toBe('.custom/memories');
    expect((cfg as unknown as Record<string, unknown>)['superMemory']).toBeUndefined();
  });

  it('loads a profile that still holds settings earlier versions wrote', async () => {
    const { loader: l, profileCfgPath } = loader();
    await fs.mkdir(path.dirname(profileCfgPath), { recursive: true });
    await fs.writeFile(
      profileCfgPath,
      JSON.stringify({
        version: 1,
        hints: true,
        tools: {
          sessionTimeoutMs: 1_800_000,
          autoThin: { enabled: true, idleDays: 30, applyOnBoot: true },
          disabledTools: ['bash'],
          maxIterations: 9,
        },
        log: { level: 'warn', file: 'x.log' },
        Sage: { storage: { projectLocal: true }, embeddings: { enabled: false } },
        autonomy: { notices: { cacheMisses: false } },
        update: { channel: 'stable', autoDownload: false },
      }),
    );
    const cfg = await l.load();
    expect(cfg.tools.maxIterations).toBe(9);
    expect(cfg.tools.disabledTools).toEqual(['bash']);
    expect(cfg.log.level).toBe('warn');
    expect(cfg.update?.autoDownload).toBe(false);
  });

  it('does not warn about a retired setting in a project config', () => {
    const warn = vi.fn();
    expect(stripUnsafeInProjectFields({ hints: true } as never, 'p', warn)).toEqual({});
    expect(warn).not.toHaveBeenCalled();
  });

  it('prefers explicit `Sage` values over migrated legacy `superMemory` ones', async () => {
    const { loader: l, profileCfgPath } = loader();
    await fs.mkdir(path.dirname(profileCfgPath), { recursive: true });
    await fs.writeFile(
      profileCfgPath,
      JSON.stringify({
        version: 1,
        superMemory: { inject: { turnContext: true }, embeddings: { enabled: true } },
        Sage: { inject: { turnContext: false } },
      }),
    );
    const cfg = await l.load();
    const sage = (cfg as unknown as Record<string, unknown>)['Sage'] as {
      inject?: { turnContext?: boolean };
      embeddings?: { enabled?: boolean };
    };
    expect(sage?.inject?.turnContext).toBe(false); // explicit Sage wins
    expect(sage?.embeddings?.enabled).toBe(true); // legacy-only sub-key survives
  });

  it('fills missing global defaults without overwriting user settings', async () => {
    const { loader: l, paths, profileCfgPath } = loader();
    await fs.mkdir(path.dirname(paths.globalConfig), { recursive: true });
    await fs.writeFile(
      paths.globalConfig,
      JSON.stringify({
        provider: 'anthropic',
        model: 'anthropic-test-model',
        maxConcurrent: 12,
        autonomy: { defaultMode: 'auto' },
        modelRuntime: { parameters: { user: 'kept' } },
        Sage: { storage: { directory: 'custom-memory', engine: 'jsonl' } },
      }),
    );

    const cfg = await l.load();
    expect(cfg.provider).toBe('anthropic');
    expect(cfg.model).toBe('anthropic-test-model');
    expect(cfg.maxConcurrent).toBe(12);
    expect(cfg.autonomy?.defaultMode).toBe('auto');
    expect(cfg.autonomy?.autoProceedDelayMs).toBe(15_000);
    expect(cfg.modelRuntime?.parameters?.user).toBe('kept');
    expect(cfg.modelRuntime?.reasoning?.effort).toBe('medium');
    expect(cfg.Sage?.storage?.directory).toBe('custom-memory');
    expect((cfg.Sage?.storage as Record<string, unknown> | undefined)?.['engine']).toBeUndefined();

    // User settings are migrated to the profile config
    const written = JSON.parse(await fs.readFile(profileCfgPath, 'utf8'));
    expect(written.provider).toBe('anthropic');
    expect(written.model).toBe('anthropic-test-model');
    expect(written.maxConcurrent).toBe(12);
    expect(written.autonomy.defaultMode).toBe('auto');
    expect(written.autonomy.autoProceedDelayMs).toBe(15_000);
    expect(written.modelRuntime.parameters.user).toBe('kept');
    expect(written.modelRuntime.reasoning.effort).toBe('medium');
    expect(written.Sage.storage.directory).toBe('custom-memory');
    expect(written.Sage.storage.engine).toBeUndefined();
  });

  it('does not persist env or CLI identity overrides when seeding defaults', async () => {
    process.env['WRONGSTACK_PROVIDER'] = 'openai';
    process.env['WRONGSTACK_API_KEY'] = 'sk-env';
    try {
      const { loader: l, profileCfgPath } = loader();
      const cfg = await l.load({ cliFlags: { model: 'gpt-5' } });
      expect(cfg.provider).toBe('openai');
      expect(cfg.model).toBe('gpt-5');
      expect(cfg.apiKey).toBe('sk-env');

      // Env overrides must not be persisted to the profile config
      const written = JSON.parse(await fs.readFile(profileCfgPath, 'utf8'));
      expect(written.provider).toBeUndefined();
      expect(written.model).toBeUndefined();
      expect(written.apiKey).toBeUndefined();
      expect(written.autonomy.defaultMode).toBe('off');
    } finally {
      delete process.env['WRONGSTACK_PROVIDER'];
      delete process.env['WRONGSTACK_API_KEY'];
    }
  });

  it('user config controls Playwright MCP when explicitly configured', async () => {
    const { loader: l, paths } = loader();
    await fs.mkdir(path.dirname(paths.globalConfig), { recursive: true });
    await fs.writeFile(
      paths.globalConfig,
      JSON.stringify({
        mcpServers: { playwright: { enabled: true, transport: 'stdio', command: 'npx' } },
      }),
    );

    const cfg = await l.load();
    expect(cfg.features.mcp).toBe(true);
    expect(cfg.mcpServers?.playwright?.enabled).toBe(true);
    expect(cfg.mcpServers?.playwright?.command).toBe('npx');
  });

  it('user-global config sets provider/model', async () => {
    const { loader: l, paths } = loader();
    await fs.mkdir(path.dirname(paths.globalConfig), { recursive: true });
    await fs.writeFile(
      paths.globalConfig,
      JSON.stringify({ provider: 'anthropic', model: 'anthropic-test-model' }),
    );
    const cfg = await l.load();
    expect(cfg.provider).toBe('anthropic');
    expect(cfg.model).toBe('anthropic-test-model');
  });
});

describe('repairConfigDefaults', () => {
  it.each([{ yolo: true }, { autonomy: { yolo: true } }, { autonomy: { yoloPlus: true } }])(
    'preserves a single saved opt-in during repair: %j',
    (profile) => {
      expect(repairConfigDefaults(profile).fixed).toMatchObject({
        yolo: true,
        autonomy: { yolo: true },
      });
    },
  );

  it('adds missing defaults, repairs incompatible shapes, and preserves identity settings', () => {
    const report = repairConfigDefaults({
      provider: 'custom-provider',
      model: 'custom-model',
      maxConcurrent: 'invalid',
      context: { mode: 'balanced' },
      extensions: { custom: { enabled: true } },
    });

    expect(report.changed).toBe(true);
    expect(report.fixed['provider']).toBe('custom-provider');
    expect(report.fixed['model']).toBe('custom-model');
    expect(report.fixed['maxConcurrent']).toBe(10);
    expect(report.fixed['context']).toMatchObject({
      mode: 'balanced',
      autoCompact: true,
      strategy: 'hybrid',
    });
    expect(report.fixed['extensions']).toEqual({ custom: { enabled: true } });
    expect(report.changes).toEqual(
      expect.arrayContaining([
        { path: 'maxConcurrent', action: 'replaced' },
        { path: 'context.autoCompact', action: 'added' },
      ]),
    );
  });

  it('is idempotent after defaults are materialized', () => {
    const first = repairConfigDefaults({ provider: 'p', model: 'm' });
    const second = repairConfigDefaults(first.fixed);

    expect(second.changed).toBe(false);
    expect(second.changes).toEqual([]);
  });

  it('replaces NaN and Infinity with default numeric values', () => {
    const report = repairConfigDefaults({
      maxConcurrent: NaN,
      context: { warnThreshold: Infinity },
    });
    expect(report.fixed['maxConcurrent']).toBe(10);
    expect((report.fixed['context'] as Record<string, unknown>)['warnThreshold']).toBe(0.6);
  });
});
