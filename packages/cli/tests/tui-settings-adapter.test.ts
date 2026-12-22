import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { Config } from '@wrongstack/contracts/types';
import { noOpVault } from '@wrongstack/core/security';
import { DefaultConfigStore } from '@wrongstack/core/storage';
import { describe, expect, it } from 'vitest';
import { createSettingsAdapter } from '../src/boot/tui-settings-adapter.js';

function baseConfig(overrides: Partial<Config> = {}): Config {
  return {
    version: 1,
    provider: 'test',
    model: 'test-model',
    maxConcurrent: 4,
    context: {
      warnThreshold: 0.7,
      softThreshold: 0.8,
      hardThreshold: 0.95,
      preserveK: 10,
      eliseThreshold: 2000,
      autoCompact: true,
      strategy: 'hybrid',
      mode: 'balanced',
    },
    tools: {
      defaultExecutionStrategy: 'smart',
      maxIterations: 100,
      iterationTimeoutMs: 300_000,
      sessionTimeoutMs: 1_800_000,
      perIterationOutputCapBytes: 100_000,
      descriptionMode: {},
      autoExtendLimit: true,
      restrictToProjectRoot: false,
    },
    log: { level: 'info' },
    features: {
      mcp: true,
      plugins: true,
      memory: true,
      modelsRegistry: true,
      skills: true,
      tokenSavingMode: 'off',
      allowOutsideProjectRoot: true,
    },
    autonomy: {
      autoProceedDelayMs: 45_000,
    },
    indexing: {
      onSessionStart: true,
      onEdit: true,
      watchExternal: true,
      debounceMs: 400,
    },
    session: {
      auditLevel: 'standard',
    },
    modelRuntime: {
      reasoning: { mode: 'auto', effort: 'high', preserve: false },
      cache: { ttl: '1h' },
      parameters: { user: 'kept' },
    },
    ...overrides,
  };
}

function makeAdapter(initial = baseConfig(), onDisk: Config = initial) {
  const dir = mkdtempSync(path.join(tmpdir(), 'wstack-tui-settings-'));
  const globalConfig = path.join(dir, 'global', 'config.json');
  const inProjectConfig = path.join(dir, 'project', '.wrongstack', 'config.json');
  mkdirSync(path.dirname(globalConfig), { recursive: true });
  writeFileSync(globalConfig, JSON.stringify(onDisk, null, 2), 'utf8');

  const configStore = new DefaultConfigStore(initial);
  const applied: unknown[] = [];
  const adapter = createSettingsAdapter({
    configStore,
    wpaths: { globalConfig, profileConfig: () => globalConfig, inProjectConfig } as never,
    vault: noOpVault,
    fleetStreamController: undefined,
    applyLiveSettings: (settings) => {
      applied.push(settings);
    },
  });

  return { adapter, configStore, globalConfig, inProjectConfig, applied };
}

describe('TUI settings adapter', () => {
  it('round-trips Tool Coach through the profile and live ConfigStore', async () => {
    const { adapter, configStore, globalConfig } = makeAdapter();
    expect(adapter.getSettings().featureToolCoach).toBe(true);
    expect(await adapter.saveSettings({ featureToolCoach: false })).toBeNull();
    expect(adapter.getSettings().featureToolCoach).toBe(false);
    expect(configStore.get().features.toolCoach).toBe(false);
    expect(JSON.parse(readFileSync(globalConfig, 'utf8')).features.toolCoach).toBe(false);
  });
  it('round-trips required next steps through autonomy.nextSteps', async () => {
    const { adapter, configStore, globalConfig } = makeAdapter();
    // Unset means the default, required.
    expect(adapter.getSettings().nextStepsRequired).toBe(true);
    expect(await adapter.saveSettings({ nextStepsRequired: false })).toBeNull();
    expect(adapter.getSettings().nextStepsRequired).toBe(false);
    expect(configStore.get().autonomy?.nextSteps).toBe('optional');
    expect(JSON.parse(readFileSync(globalConfig, 'utf8')).autonomy.nextSteps).toBe('optional');
    expect(await adapter.saveSettings({ nextStepsRequired: true })).toBeNull();
    expect(configStore.get().autonomy?.nextSteps).toBe('required');
  });

  it('ends a saved YOLO+ when YOLO is turned off', async () => {
    const { adapter, globalConfig } = makeAdapter(
      baseConfig({ yolo: true, autonomy: { yolo: true, yoloPlus: true } } as Partial<Config>),
    );
    expect(await adapter.saveSettings({ yolo: false })).toBeNull();
    const written = JSON.parse(readFileSync(globalConfig, 'utf8'));
    expect(written.yolo).toBe(false);
    expect(written.autonomy).toMatchObject({ yolo: false, yoloPlus: false });
  });

  it('saves the system prompt for the next session without touching the running one', async () => {
    const { adapter, configStore, globalConfig } = makeAdapter(
      baseConfig({ systemPrompt: { variant: 'pro' } } as never),
    );
    expect(adapter.getSettings().nextSystemPromptVariant).toBe('pro');
    expect(await adapter.saveSettings({ nextSystemPromptVariant: 'lite' })).toBeNull();
    // Next launch reads the profile file …
    expect(JSON.parse(readFileSync(globalConfig, 'utf8')).systemPrompt.variant).toBe('lite');
    // … while this session's prompt (status bar, tool surface) stays as built.
    expect(configStore.get().systemPrompt?.variant).toBe('pro');
    expect(adapter.getSettings().systemPromptVariant).toBe('pro');
    expect(adapter.getSettings().nextSystemPromptVariant).toBe('lite');
  });

  it('seeds the next-session system prompt from the profile file, not a launch-only pick', async () => {
    // Store says scout (picked "for this launch only" outside a project); disk says lite.
    const { adapter } = makeAdapter(
      baseConfig({ systemPrompt: { variant: 'scout' } } as never),
      baseConfig({ systemPrompt: { variant: 'lite' } } as never),
    );
    await expect.poll(() => adapter.getSettings().nextSystemPromptVariant).toBe('lite');
    expect(adapter.getSettings().systemPromptVariant).toBe('scout');
  });

  it('keeps required next steps in the profile under project scope', async () => {
    const { adapter, globalConfig, inProjectConfig } = makeAdapter(
      baseConfig({ configScope: 'project' } as never),
    );
    expect(await adapter.saveSettings({ nextStepsRequired: true })).toBeNull();
    // The in-project policy strips autonomy.nextSteps; the profile must carry it.
    expect(JSON.parse(readFileSync(globalConfig, 'utf8')).autonomy.nextSteps).toBe('required');
    const project = existsSync(inProjectConfig)
      ? JSON.parse(readFileSync(inProjectConfig, 'utf8'))
      : {};
    expect(project.autonomy?.nextSteps).toBeUndefined();
  });

  it('keeps includeGlobalAgents in the profile under project scope', async () => {
    // `systemPrompt` is denied for in-project configs (the 'lite' variant can
    // drop the tool-output trust boundary), so filterSafeForProject strips the
    // whole section from a project-scoped write. The toggle is user-owned and
    // must therefore ride the profile-only route, or it silently reverts on
    // the next launch while the picker keeps showing the new value.
    const { adapter, globalConfig, inProjectConfig } = makeAdapter(
      baseConfig({ configScope: 'project' } as never),
    );
    expect(await adapter.saveSettings({ includeGlobalAgents: false })).toBeNull();
    expect(JSON.parse(readFileSync(globalConfig, 'utf8')).systemPrompt.includeGlobalAgents).toBe(
      false,
    );
    const project = existsSync(inProjectConfig)
      ? JSON.parse(readFileSync(inProjectConfig, 'utf8'))
      : {};
    expect(project.systemPrompt).toBeUndefined();
    // The picker still shows the new value for this session.
    expect(adapter.getSettings().includeGlobalAgents).toBe(false);
  });

  it('persists includeGlobalAgents to the profile under global scope', async () => {
    const { adapter, globalConfig } = makeAdapter();
    expect(adapter.getSettings().includeGlobalAgents).toBe(true);
    expect(await adapter.saveSettings({ includeGlobalAgents: false })).toBeNull();
    expect(JSON.parse(readFileSync(globalConfig, 'utf8')).systemPrompt.includeGlobalAgents).toBe(
      false,
    );
    expect(adapter.getSettings().includeGlobalAgents).toBe(false);
  });

  it('returns the runtime default maxConcurrent when config has no setting', () => {
    const initial = baseConfig({ maxConcurrent: undefined as never });
    const { adapter } = makeAdapter(initial);

    expect(adapter.getSettings().maxConcurrent).toBe(10);
  });

  it('partial saves preserve existing autonomy fields', async () => {
    const { adapter, configStore, globalConfig } = makeAdapter(
      baseConfig({
        autonomy: {
          defaultMode: 'suggest',
          autoProceedDelayMs: 30_000,
          terminalTitleAnimation: false,
        },
      }),
    );

    const err = await adapter.saveSettings({ contextMode: 'deep' });

    expect(err).toBeNull();
    const written = JSON.parse(readFileSync(globalConfig, 'utf8'));
    expect(written.autonomy.defaultMode).toBe('suggest');
    expect(written.autonomy.autoProceedDelayMs).toBe(30_000);
    expect(written.autonomy.terminalTitleAnimation).toBe(false);
    expect(written.context.mode).toBe('deep');
    expect(configStore.get().autonomy?.defaultMode).toBe('suggest');
    expect(configStore.get().autonomy?.autoProceedDelayMs).toBe(30_000);
  });

  it('panelPositions survives a save→getSettings round-trip through the in-memory config store', async () => {
    // Contract pin for the TUI Panels settings persistence path, NOT a
    // regression against the user-reported "changes don't persist, all
    // panels stay 'bottom' after exit" symptom — that bug was not
    // reproducible in the adapter layer and was traced to upstream
    // TUI state hydration, which is exercised by
    // packages/tui/tests/panel-position.test.tsx (see the
    // settingsValueChange runtime reducer describe block there).
    //
    // What this test pins: the adapter's save→read round-trip for
    // `panelPositions` must (a) write the per-panel map to the
    // in-memory configStore that getSettings() reads from on every
    // render, (b) write it to the on-disk JSON profile, and (c) return
    // a fully-coerced 13-entry map from getSettings() — even when the
    // patch itself is a partial map (the realistic shape persisted
    // from an older version that only tracked a subset of panels).
    //
    // Use a partial map here so the assertions below actually exercise
    // the coerce-default path; if coercePanelPositionMap regressed and
    // stopped filling missing entries, `routedToSidebar(id) === 'sidebar'`
    // in app-view.tsx would silently fall through to 'bottom' for the
    // omitted panels, which would visually look like "settings don't
    // persist" to the user.
    const { adapter, configStore, globalConfig } = makeAdapter();

    const err = await adapter.saveSettings({
      panelPositions: {
        projectPicker: 'sidebar',
        fleet: 'sidebar',
        worktree: 'sidebar',
        todos: 'sidebar',
        processList: 'sidebar',
        sessions: 'sidebar',
        kanban: 'sidebar',
        // agents, plan, queue, goal, coordinator, connections deliberately
        // omitted to expose broken default coercion.
      },
    });

    expect(err).toBeNull();

    // 1. In-memory store must reflect the user's saved positions; this is
    //    what `liveSettings` reads on every render.
    const stored = configStore.get().autonomy as
      | { panelPositions?: Record<string, 'bottom' | 'sidebar'> | undefined }
      | undefined;
    expect(stored?.panelPositions).toBeDefined();
    expect(stored?.panelPositions?.projectPicker).toBe('sidebar');
    expect(stored?.panelPositions?.fleet).toBe('sidebar');
    expect(stored?.panelPositions?.worktree).toBe('sidebar');

    // 2. getSettings() must return the coerced full map. All 13 F-key
    //    panel ids must be present even when the saved payload was
    //    partial — the missing entries MUST default to 'bottom', not be
    //    undefined (which would cause `routedToSidebar(id) === 'sidebar'`
    //    consumers in app-view.tsx to silently fall through to 'bottom'
    //    for those panels, visually indistinguishable from "settings
    //    did not persist").
    const reloaded = adapter.getSettings().panelPositions as Readonly<
      Record<string, 'bottom' | 'sidebar'>
    >;
    // Length guard: if a 14th panel is added to PANEL_IDS but the
    // adapter's coerce path is missed, this assertion fails loud rather
    // than letting a single missing entry slip through silently.
    expect(Object.keys(reloaded)).toHaveLength(13);
    expect(reloaded.projectPicker).toBe('sidebar');
    expect(reloaded.fleet).toBe('sidebar');
    expect(reloaded.worktree).toBe('sidebar');
    expect(reloaded.todos).toBe('sidebar');
    expect(reloaded.processList).toBe('sidebar');
    expect(reloaded.sessions).toBe('sidebar');
    expect(reloaded.kanban).toBe('sidebar');
    // Coerce-default coverage: omitted entries must fall back to 'bottom'.
    expect(reloaded.agents).toBe('bottom');
    expect(reloaded.plan).toBe('bottom');
    expect(reloaded.queue).toBe('bottom');
    expect(reloaded.goal).toBe('bottom');
    expect(reloaded.coordinator).toBe('bottom');
    expect(reloaded.connections).toBe('bottom');

    // 3. The on-disk JSON must persist the change across sessions.
    const written = JSON.parse(readFileSync(globalConfig, 'utf8'));
    expect(written.autonomy.panelPositions.projectPicker).toBe('sidebar');
    expect(written.autonomy.panelPositions.fleet).toBe('sidebar');
  });

  it('cacheTtl default removes cache TTL from disk and the live config store', async () => {
    const { adapter, configStore, globalConfig } = makeAdapter(
      baseConfig({
        modelRuntime: {
          reasoning: { mode: 'auto', effort: 'high', preserve: false },
          cache: { ttl: '5m' },
        },
      }),
    );

    const err = await adapter.saveSettings({ cacheTtl: 'default' });

    expect(err).toBeNull();
    const written = JSON.parse(readFileSync(globalConfig, 'utf8'));
    expect(written.modelRuntime.cache).toBeUndefined();
    expect(configStore.get().modelRuntime?.cache).toBeUndefined();
  });

  it('persists all TUI settings rows that are saved through the picker', async () => {
    const { adapter, configStore, globalConfig, applied } = makeAdapter();

    const err = await adapter.saveSettings({
      mode: 'auto',
      delayMs: 15_000,
      yolo: true,
      featureTokenSaving: 'light',
      allowOutsideProjectRoot: false,
      contextAutoCompact: false,
      contextStrategy: 'selective',
      contextMode: 'deep',
      maxConcurrent: 25,
      logLevel: 'debug',
      auditLevel: 'full',
      indexOnStart: false,
      maxIterations: 200,
      autoProceedMaxIterations: 10,
      enhanceDelayMs: 15_000,
      enhanceEnabled: false,
      enhanceLanguage: 'english',
      reasoningMode: 'off',
      reasoningEffort: 'minimal',
      reasoningPreserve: true,
      cacheTtl: '5m',
      showAgentSwarmPanel: 'off',
    });

    expect(err).toBeNull();
    expect(applied).toHaveLength(1);

    const written = JSON.parse(readFileSync(globalConfig, 'utf8'));
    expect(written.autonomy.autoProceedDelayMs).toBe(15_000);
    expect(written.yolo).toBe(true);
    expect(written.autonomy.yolo).toBe(true);
    expect(written.autonomy.autoProceedMaxIterations).toBe(10);
    expect(written.autonomy.enhanceDelayMs).toBe(15_000);
    expect(written.autonomy.enhance).toBe(false);
    expect(written.autonomy.enhanceLanguage).toBe('english');
    expect(written.autonomy.showAgentSwarmPanel).toBe('off');
    expect(written.features.tokenSavingMode).toBe('light');
    expect(written.features.allowOutsideProjectRoot).toBe(false);
    expect(written.tools.restrictToProjectRoot).toBe(true);
    expect(written.context.autoCompact).toBe(false);
    expect(written.context.strategy).toBe('selective');
    expect(written.context.mode).toBe('deep');
    expect(written.maxConcurrent).toBe(25);
    expect(written.log.level).toBe('debug');
    expect(written.session.auditLevel).toBe('full');
    expect(written.indexing.onSessionStart).toBe(false);
    expect(written.modelRuntime.reasoning).toEqual({
      mode: 'off',
      effort: 'minimal',
      preserve: true,
    });
    expect(written.modelRuntime.cache.ttl).toBe('5m');

    const live = configStore.get();
    expect(live.yolo).toBe(true);
    expect(live.context.mode).toBe('deep');
    expect(live.maxConcurrent).toBe(25);
    expect(live.features.allowOutsideProjectRoot).toBe(false);
    expect(live.tools.restrictToProjectRoot).toBe(true);
    expect(live.autonomy?.enhanceDelayMs).toBe(15_000);
    expect(live.modelRuntime?.reasoning?.mode).toBe('off');
    expect(live.modelRuntime?.cache?.ttl).toBe('5m');
    expect(live.modelRuntime?.parameters?.user).toBe('kept');

    const settings = adapter.getSettings();
    expect(settings['contextMode']).toBe('deep');
    expect(settings['maxConcurrent']).toBe(25);
    expect(settings['reasoningMode']).toBe('off');
    expect(settings['cacheTtl']).toBe('5m');
    expect(settings['showAgentSwarmPanel']).toBe('off');
  });

  it('nextStepsTool-only saves update disk and the live config store', async () => {
    const { adapter, configStore, globalConfig } = makeAdapter();

    const err = await adapter.saveSettings({ nextStepsTool: true });

    expect(err).toBeNull();
    expect(JSON.parse(readFileSync(globalConfig, 'utf8')).tools.nextsteps).toEqual({
      enabled: true,
    });
    expect(configStore.get().tools?.nextsteps).toEqual({ enabled: true });
    expect(adapter.getSettings().nextStepsTool).toBe(true);
  });

  it('restrictFsToRoot=true alone keeps both fs-access keys consistent', async () => {
    // Regression: the previous implementation wrote `tools.restrictToProjectRoot`
    // and `features.allowOutsideProjectRoot` from three separate sites and
    // could leave them out of sync. Saving only restrictFsToRoot=true must
    // set features.allowOutsideProjectRoot=false (the inverse) and the live
    // config store must reflect both.
    const { adapter, configStore, globalConfig } = makeAdapter();

    const err = await adapter.saveSettings({ restrictFsToRoot: true });

    expect(err).toBeNull();
    const written = JSON.parse(readFileSync(globalConfig, 'utf8'));
    expect(written.tools.restrictToProjectRoot).toBe(true);
    expect(written.features.allowOutsideProjectRoot).toBe(false);
    const live = configStore.get();
    expect(live.tools?.restrictToProjectRoot).toBe(true);
    expect(live.features?.allowOutsideProjectRoot).toBe(false);
  });

  it('restrictFsToRoot=false alone keeps both fs-access keys consistent', async () => {
    const { adapter, configStore, globalConfig } = makeAdapter(
      baseConfig({
        tools: {
          restrictToProjectRoot: true,
          maxIterations: 100,
          iterationTimeoutMs: 300_000,
          sessionTimeoutMs: 1_800_000,
          perIterationOutputCapBytes: 100_000,
          descriptionMode: {},
          autoExtendLimit: true,
          defaultExecutionStrategy: 'smart',
        },
      }),
    );

    const err = await adapter.saveSettings({ restrictFsToRoot: false });

    expect(err).toBeNull();
    const written = JSON.parse(readFileSync(globalConfig, 'utf8'));
    expect(written.tools.restrictToProjectRoot).toBe(false);
    expect(written.features.allowOutsideProjectRoot).toBe(true);
    const live = configStore.get();
    expect(live.tools?.restrictToProjectRoot).toBe(false);
    expect(live.features?.allowOutsideProjectRoot).toBe(true);
  });

  it('contradictory allowOutsideProjectRoot and restrictFsToRoot: allow wins', async () => {
    // The picker should not produce this state, but if a defensive code path
    // sets both with conflicting polarities, the contract is:
    // allowOutsideProjectRoot is the source of truth, restrictToProjectRoot
    // is its inverse. Both must agree on disk after the save.
    const { adapter, globalConfig } = makeAdapter();

    // allowOutsideProjectRoot=false implies restrictToProjectRoot=true;
    // restrictFsToRoot=false contradicts that. allow wins, so the file
    // must have features.allowOutsideProjectRoot=false AND
    // tools.restrictToProjectRoot=true (not the user's restrictFsToRoot).
    const err = await adapter.saveSettings({
      allowOutsideProjectRoot: false,
      restrictFsToRoot: false,
    });

    expect(err).toBeNull();
    const written = JSON.parse(readFileSync(globalConfig, 'utf8'));
    expect(written.features.allowOutsideProjectRoot).toBe(false);
    expect(written.tools.restrictToProjectRoot).toBe(true);
  });

  it('round-trip: getSettings() returns consistent allowOutsideProjectRoot and restrictFsToRoot after a save', async () => {
    // Regression: after toggling either knob, the picker's two readings
    // must agree (allowOutsideProjectRoot === !restrictFsToRoot). A drift
    // here meant the picker could "snap back" or display contradictory
    // values for the same underlying setting.
    const { adapter } = makeAdapter();

    await adapter.saveSettings({ allowOutsideProjectRoot: false });
    let s = adapter.getSettings();
    expect(s['allowOutsideProjectRoot']).toBe(false);
    expect(s['restrictFsToRoot']).toBe(true);

    await adapter.saveSettings({ allowOutsideProjectRoot: true });
    s = adapter.getSettings();
    expect(s['allowOutsideProjectRoot']).toBe(true);
    expect(s['restrictFsToRoot']).toBe(false);

    await adapter.saveSettings({ restrictFsToRoot: true });
    s = adapter.getSettings();
    expect(s['restrictFsToRoot']).toBe(true);
    expect(s['allowOutsideProjectRoot']).toBe(false);
  });

  it('deep-merges safe project settings while keeping operator-owned autonomy local', async () => {
    const { adapter, configStore, globalConfig, inProjectConfig } = makeAdapter();
    mkdirSync(path.dirname(inProjectConfig), { recursive: true });
    writeFileSync(
      inProjectConfig,
      JSON.stringify({ autonomy: { confirmExit: false }, features: { chime: true } }),
      'utf8',
    );

    const err = await adapter.saveSettings({
      mode: 'auto',
      delayMs: 15_000,
      configScope: 'project',
      contextMode: 'frugal',
      enhanceDelayMs: 15_000,
      enhanceEnabled: false,
      reasoningMode: 'on',
      cacheTtl: '5m',
    });

    expect(err).toBeNull();
    const written = JSON.parse(readFileSync(inProjectConfig, 'utf8'));
    expect(written.configScope).toBe('project');
    // Startup autonomy is operator-owned and the loader rejects it from a
    // repo config; the writer must not claim to persist it there either.
    expect(written.autonomy.defaultMode).toBeUndefined();
    expect(written.autonomy.confirmExit).toBe(false);
    expect(written.autonomy.autoProceedDelayMs).toBe(15_000);
    expect(written.autonomy.enhanceDelayMs).toBe(15_000);
    expect(written.autonomy.enhance).toBe(false);
    expect(written.context.mode).toBe('frugal');
    expect(written.features.chime).toBe(true);
    expect(written.modelRuntime.reasoning.mode).toBe('on');
    expect(written.modelRuntime.cache.ttl).toBe('5m');
    const profileWritten = JSON.parse(readFileSync(globalConfig, 'utf8'));
    expect(profileWritten.autonomy.defaultMode).toBe('auto');
    expect(configStore.get().configScope).toBe('project');
    expect(configStore.get().autonomy?.defaultMode).toBe('auto');
    expect(configStore.get().autonomy?.autoProceedDelayMs).toBe(15_000);
    expect(configStore.get().context.mode).toBe('frugal');
    expect(configStore.get().modelRuntime?.reasoning?.mode).toBe('on');
  });

  it('deep-merges destination config when scope switches project→global (recursive merge)', async () => {
    // Regression (Chimera 9a41992f): when configScope changes from
    // 'project' to 'global' mid-save, the adapter reads the source (project)
    // file, mutates it, then writes to the destination (global) file. The
    // merge must be recursive so nested keys that exist ONLY in the
    // destination survive — a shallow spread loses them.
    const { adapter, configStore, globalConfig } = makeAdapter(
      baseConfig({
        // Start in project scope with a sparse config.
        configScope: 'project',
        modelRuntime: {
          reasoning: { mode: 'on', effort: 'high', preserve: false },
          cache: { ttl: '1h' },
          parameters: { user: 'global-user' },
        },
      }),
    );

    // The global config (destination) has nested keys the project config
    // doesn't: modelRuntime.parameters.temperature, autonomy fields, etc.
    // After the scope switch, the merge must preserve these.
    const err = await adapter.saveSettings({
      configScope: 'global',
      reasoningMode: 'off',
      cacheTtl: '5m',
    });

    expect(err).toBeNull();
    const written = JSON.parse(readFileSync(globalConfig, 'utf8'));
    // The mutated values are applied...
    expect(written.configScope).toBe('global');
    expect(written.modelRuntime.reasoning.mode).toBe('off');
    expect(written.modelRuntime.cache.ttl).toBe('5m');
    // ...and destination-only nested keys survive the recursive merge.
    expect(written.modelRuntime.parameters.user).toBe('global-user');
    expect(written.provider).toBe('test');
    expect(written.model).toBe('test-model');
    expect(configStore.get().modelRuntime?.reasoning?.mode).toBe('off');
  });

  // ── getSettings() filesystem-access pair resolution ────────────────────
  //
  // The picker reads TWO knobs from the config (allowOutsideProjectRoot +
  // restrictFsToRoot). The save side already derives them from one
  // input — `deriveFsAccessPair`. The read side used to read them as
  // independent values, which meant a legacy config that ONLY carried
  // `tools.restrictToProjectRoot=true` would surface in the picker as
  // `allow=true, restrict=true` (contradictory) and a save would silently
  // flip the user's restriction. These tests pin the read-side fix.

  it('legacy config with only tools.restrictToProjectRoot=true resolves as allow=false, restrict=true', () => {
    const { adapter } = makeAdapter(
      baseConfig({
        // Force-restrict. The "new" features.allowOutsideProjectRoot is
        // explicitly absent so the read side has to fall back to tools.
        tools: {
          defaultExecutionStrategy: 'smart',
          maxIterations: 100,
          iterationTimeoutMs: 300_000,
          sessionTimeoutMs: 1_800_000,
          perIterationOutputCapBytes: 100_000,
          descriptionMode: {},
          autoExtendLimit: true,
          restrictToProjectRoot: true,
        },
        features: {
          mcp: true,
          plugins: true,
          memory: true,
          modelsRegistry: true,
          skills: true,
          tokenSavingMode: 'off',
          // allowOutsideProjectRoot intentionally absent
        },
      }),
    );

    const s = adapter.getSettings();
    // Both knobs must agree — the picker's whole point is that they're
    // inverses of each other.
    expect(s['allowOutsideProjectRoot']).toBe(false);
    expect(s['restrictFsToRoot']).toBe(true);
  });

  it('features.allowOutsideProjectRoot=false alone overrides absent tools.restrictToProjectRoot', () => {
    const { adapter } = makeAdapter(
      baseConfig({
        // allow explicitly set; tools.restrictToProjectRoot absent.
        features: {
          mcp: true,
          plugins: true,
          memory: true,
          modelsRegistry: true,
          skills: true,
          tokenSavingMode: 'off',
          allowOutsideProjectRoot: false,
        },
        tools: {
          defaultExecutionStrategy: 'smart',
          maxIterations: 100,
          iterationTimeoutMs: 300_000,
          sessionTimeoutMs: 1_800_000,
          perIterationOutputCapBytes: 100_000,
          descriptionMode: {},
          autoExtendLimit: true,
          // restrictToProjectRoot intentionally absent
        },
      }),
    );

    const s = adapter.getSettings();
    expect(s['allowOutsideProjectRoot']).toBe(false);
    expect(s['restrictFsToRoot']).toBe(true);
  });

  it('legacy config with both sides set consistently stays consistent after a save+getSettings', async () => {
    // Pre-fix: this would silently flip on save because the picker would
    // display allow=true (from default), restrict=true (from legacy).
    // Post-fix: the read resolves allow=false, restrict=true. A save of
    // restrictFsToRoot=true leaves both sides in agreement.
    const { adapter, globalConfig } = makeAdapter(
      baseConfig({
        tools: {
          defaultExecutionStrategy: 'smart',
          maxIterations: 100,
          iterationTimeoutMs: 300_000,
          sessionTimeoutMs: 1_800_000,
          perIterationOutputCapBytes: 100_000,
          descriptionMode: {},
          autoExtendLimit: true,
          restrictToProjectRoot: true,
        },
        features: {
          mcp: true,
          plugins: true,
          memory: true,
          modelsRegistry: true,
          skills: true,
          tokenSavingMode: 'off',
        },
      }),
    );

    let s = adapter.getSettings();
    expect(s['allowOutsideProjectRoot']).toBe(false);
    expect(s['restrictFsToRoot']).toBe(true);

    // Now the user saves the same intent through the picker. Both knobs
    // must round-trip as inverses; the file must NOT regress to default.
    const err = await adapter.saveSettings({ restrictFsToRoot: true });
    expect(err).toBeNull();

    const written = JSON.parse(readFileSync(globalConfig, 'utf8'));
    expect(written.tools.restrictToProjectRoot).toBe(true);
    expect(written.features.allowOutsideProjectRoot).toBe(false);

    s = adapter.getSettings();
    expect(s['allowOutsideProjectRoot']).toBe(false);
    expect(s['restrictFsToRoot']).toBe(true);
  });

  it('legacy config where both sides disagree: features.allowOutsideProjectRoot wins on read', () => {
    // Defensive: a hand-edited config with contradictory values. The
    // source-of-truth order matches `deriveFsAccessPair` —
    // features.allowOutsideProjectRoot wins.
    const { adapter } = makeAdapter(
      baseConfig({
        tools: {
          defaultExecutionStrategy: 'smart',
          maxIterations: 100,
          iterationTimeoutMs: 300_000,
          sessionTimeoutMs: 1_800_000,
          perIterationOutputCapBytes: 100_000,
          descriptionMode: {},
          autoExtendLimit: true,
          restrictToProjectRoot: false,
        },
        features: {
          mcp: true,
          plugins: true,
          memory: true,
          modelsRegistry: true,
          skills: true,
          tokenSavingMode: 'off',
          allowOutsideProjectRoot: false,
        },
      }),
    );

    const s = adapter.getSettings();
    expect(s['allowOutsideProjectRoot']).toBe(false);
    expect(s['restrictFsToRoot']).toBe(true);
  });

  it('neither side set: picker defaults to allow=true, restrict=false', () => {
    const { adapter } = makeAdapter(
      baseConfig({
        tools: {
          defaultExecutionStrategy: 'smart',
          maxIterations: 100,
          iterationTimeoutMs: 300_000,
          sessionTimeoutMs: 1_800_000,
          perIterationOutputCapBytes: 100_000,
          descriptionMode: {},
          autoExtendLimit: true,
          // restrictToProjectRoot intentionally absent
        },
        features: {
          mcp: true,
          plugins: true,
          memory: true,
          modelsRegistry: true,
          skills: true,
          tokenSavingMode: 'off',
          // allowOutsideProjectRoot intentionally absent
        },
      }),
    );

    const s = adapter.getSettings();
    expect(s['allowOutsideProjectRoot']).toBe(true);
    expect(s['restrictFsToRoot']).toBe(false);
  });
});

describe('preRefineSeconds persistence (SettingsPicker field 41)', () => {
  // The TUI auto-save hook sends `preRefineSeconds` in every saveSettings()
  // payload (packages/tui/src/hooks/use-settings-auto-save.ts:65) and lists it
  // in the effect deps (:125). The adapter must persist it to
  // `autonomy.preRefineSeconds` (next to the enhance* knobs it belongs to)
  // and read it back in getSettings() — mirroring the picker default of 3
  // (settings-picker-model.ts:295).
  it('saveSettings persists preRefineSeconds and getSettings reads it back', async () => {
    const { adapter, globalConfig } = makeAdapter();
    const err = await adapter.saveSettings({ preRefineSeconds: 7 } as never);
    expect(err).toBeNull();
    const written = JSON.parse(readFileSync(globalConfig, 'utf8')) as {
      autonomy?: { preRefineSeconds?: number };
    };
    expect(written.autonomy?.preRefineSeconds).toBe(7);
    expect(adapter.getSettings().preRefineSeconds).toBe(7);
  });

  it('defaults preRefineSeconds to the picker default (3) when config has no value', () => {
    const { adapter } = makeAdapter();
    expect(adapter.getSettings().preRefineSeconds).toBe(3);
  });

  it('round-trips 0 (skip) and re-saves without disturbing autonomy siblings', async () => {
    const { adapter, globalConfig } = makeAdapter();
    const err = await adapter.saveSettings({ preRefineSeconds: 0, enhanceEnabled: false } as never);
    expect(err).toBeNull();
    const first = JSON.parse(readFileSync(globalConfig, 'utf8')) as {
      autonomy?: { preRefineSeconds?: number; enhance?: boolean; autoProceedDelayMs?: number };
    };
    expect(first.autonomy?.preRefineSeconds).toBe(0);
    expect(first.autonomy?.enhance).toBe(false);
    expect(first.autonomy?.autoProceedDelayMs).toBe(45_000);

    const err2 = await adapter.saveSettings({ preRefineSeconds: 9 } as never);
    expect(err2).toBeNull();
    const second = JSON.parse(readFileSync(globalConfig, 'utf8')) as {
      autonomy?: { preRefineSeconds?: number };
    };
    expect(second.autonomy?.preRefineSeconds).toBe(9);
    expect(adapter.getSettings().preRefineSeconds).toBe(9);
  });
});

describe('lastSettingsField persistence (SettingsPicker cursor restore)', () => {
  // The TUI auto-save hook sends `lastSettingsField` in every saveSettings()
  // snapshot (packages/tui/src/hooks/use-settings-auto-save.ts:62), and the
  // settingsOpen restore path documents the contract: "a non-zero persisted
  // value (loaded from disk) takes priority on a fresh open"
  // (packages/tui/src/reducers/settings-panel.ts). The adapter must persist it
  // to `autonomy.lastSettingsField` and read it back in getSettings() —
  // default 0 (= no saved value; the reducer falls back to runtime state).
  it('saveSettings persists lastSettingsField and getSettings reads it back', async () => {
    const { adapter, globalConfig } = makeAdapter();
    const err = await adapter.saveSettings({ lastSettingsField: 7 });
    expect(err).toBeNull();
    const written = JSON.parse(readFileSync(globalConfig, 'utf8')) as {
      autonomy?: { lastSettingsField?: number };
    };
    expect(written.autonomy?.lastSettingsField).toBe(7);
    expect(adapter.getSettings().lastSettingsField).toBe(7);
  });

  it('defaults lastSettingsField to 0 (no saved value) when config has no value', () => {
    const { adapter } = makeAdapter();
    expect(adapter.getSettings().lastSettingsField).toBe(0);
  });

  it('round-trips 0 (no-saved-value sentinel) and re-saves without disturbing autonomy siblings', async () => {
    const { adapter, globalConfig } = makeAdapter();
    const err = await adapter.saveSettings({ lastSettingsField: 0, chime: false });
    expect(err).toBeNull();
    const first = JSON.parse(readFileSync(globalConfig, 'utf8')) as {
      autonomy?: { lastSettingsField?: number; chime?: boolean };
    };
    expect(first.autonomy?.lastSettingsField).toBe(0);
    expect(first.autonomy?.chime).toBe(false);

    const err2 = await adapter.saveSettings({ lastSettingsField: 9 });
    expect(err2).toBeNull();
    const second = JSON.parse(readFileSync(globalConfig, 'utf8')) as {
      autonomy?: { lastSettingsField?: number };
    };
    expect(second.autonomy?.lastSettingsField).toBe(9);
    expect(adapter.getSettings().lastSettingsField).toBe(9);
  });
});

describe('toolResultViewMode persistence (SettingsPicker field 62)', () => {
  it('defaults to normal and round-trips the selected global mode', async () => {
    const { adapter, globalConfig } = makeAdapter();
    expect(adapter.getSettings().toolResultViewMode).toBe('normal');

    const err = await adapter.saveSettings({ toolResultViewMode: 'full' });
    expect(err).toBeNull();
    const written = JSON.parse(readFileSync(globalConfig, 'utf8')) as {
      autonomy?: { toolResultViewMode?: string };
    };
    expect(written.autonomy?.toolResultViewMode).toBe('full');
    expect(adapter.getSettings().toolResultViewMode).toBe('full');
  });
});

describe('promptCacheWarming and notices persistence', () => {
  it('defaults promptCacheWarming to false and notices to canonical defaults, and round-trips updates', async () => {
    const { adapter, globalConfig } = makeAdapter();
    expect(adapter.getSettings().promptCacheWarming).toBe(false);
    expect(adapter.getSettings().notices).toEqual({
      cacheMisses: true,
      cacheWarming: false,
      compactionCosts: true,
      reasoningDrops: true,
    });

    const err = await adapter.saveSettings({
      promptCacheWarming: true,
      notices: { cacheWarming: true, cacheMisses: false },
    });
    expect(err).toBeNull();

    const written = JSON.parse(readFileSync(globalConfig, 'utf8')) as {
      autonomy?: {
        promptCacheWarming?: { enabled?: boolean };
        notices?: Record<string, boolean>;
      };
    };
    expect(written.autonomy?.promptCacheWarming?.enabled).toBe(true);
    expect(written.autonomy?.notices).toMatchObject({
      cacheWarming: true,
      cacheMisses: false,
    });
    expect(adapter.getSettings().promptCacheWarming).toBe(true);
    expect(adapter.getSettings().notices).toEqual({
      cacheMisses: false,
      cacheWarming: true,
      compactionCosts: true,
      reasoningDrops: true,
    });
  });
});
