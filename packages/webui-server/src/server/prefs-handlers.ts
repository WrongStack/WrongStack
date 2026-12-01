import type { ConfigStore } from '@wrongstack/contracts/types';
import { normalizeSubagentModelPlan } from '@wrongstack/coordination';
import {
  activateSystemPromptPreset,
  bundledPromptText,
  createSystemPromptPreset,
  deleteSystemPromptPreset,
  listSystemPromptPresets,
  promptTextHash,
  readActiveSystemPromptPresets,
  readProjectSystemPromptPresets,
  renderInstructionLayer,
  type SystemInstructionVariant,
  saveSystemPromptPreset,
  validateSystemPromptPreset,
} from '@wrongstack/core/agent';
import { toErrorMessage } from '@wrongstack/core/utils';
import { getProcessRegistry } from '@wrongstack/tools';
import type { WebSocket } from 'ws';
import { type PendingConfirm, resolveYoloEligiblePendingConfirms } from './pending-confirms.js';
import { SESSION_SCOPED_PREF_KEYS } from './session-scoped-prefs.js';
import { streamTimeoutsPref } from './standalone-pipelines.js';
import {
  buildSystemPromptInfo,
  isScoutSuggested,
  type SystemPromptSurface,
  unavailableSystemPromptInfo,
} from './system-prompt-handlers.js';
import type { WSServerMessage } from './types.js';
import { validatePrefsUpdatePayload } from './ws-payload-validation.js';

export { SESSION_SCOPED_PREF_KEYS } from './session-scoped-prefs.js';

export interface PrefsHandlerContext {
  /** Immutable identity of the profile actually opened by this runtime. */
  profileIdentity?: { id: string; name: string } | undefined;
  meta: Record<string, unknown>;
  /**
   * Meta bag of a specific session, for the session-scoped keys above.
   * Falls back to the process-wide `meta` when the host has not wired
   * per-session contexts (the embedded single-session runtimes).
   */
  metaFor?: ((sessionId?: string) => Record<string, unknown>) | undefined;
  /**
   * Read the pref snapshot for ONE session. The session-scoped keys live on
   * that session's meta, so a snapshot taken without an id describes whichever
   * session the runtime is on — which is a different tab from the asking one
   * as often as not once four are open.
   */
  snapshot: (sessionId?: string) => Record<string, unknown>;
  persist: (payload: Record<string, unknown>) => Promise<void>;
  /**
   * `companions` only matters with `allowed: false`: solo, but the resident
   * read-only companions (memory, explore) still run.
   */
  setSubagentsAllowed?:
    | ((
        allowed: boolean,
        sessionId?: string | undefined,
        companions?: boolean | undefined,
      ) => Promise<void>)
    | undefined;
  /**
   * Apply one tab's subagent model plan (lanes + role overlay). Session-scoped
   * and journaled by core, so it never reaches `persist` / config.json.
   */
  setSubagentModelPlan?:
    | ((plan: Record<string, unknown>, sessionId?: string | undefined) => Promise<void>)
    | undefined;
  setAcpRuntime?:
    | ((
        settings: import('@wrongstack/contracts/types/acp-runtime').AcpRuntimeSelections,
        sessionId?: string,
      ) => Promise<void>)
    | undefined;
  pendingConfirms: Map<string, PendingConfirm>;
  configStore?: ConfigStore | undefined;
  /**
   * Flip the host's process-wide YOLO fallback.
   *
   * `sessionId` names the tab that asked. A host whose "apply" path also
   * writes a context meta must NOT write the leader's when a tab is named —
   * the leader context is the boot tab's runtime, so that write would turn
   * YOLO on for a conversation the user was not in.
   */
  setYolo?: ((enabled: boolean, sessionId?: string | undefined) => void) | undefined;
  /**
   * Replace the set of destructive kinds that still prompt under YOLO.
   *
   * NOT session-scoped, unlike `setYolo`: this is a machine-level safety
   * choice about what the agent may destroy unattended, not a per-tab mode.
   * The locked kinds are re-added by the policy regardless of what arrives.
   */
  setYoloConfirm?: ((preference: Record<string, boolean>) => void) | undefined;
  /**
   * Flip the RUNTIME autonomy mode. Session-scoped for the same reason
   * `setYolo` is: the mode is a per-tab preference, and the runtime knob
   * behind this seam is process-wide, so an unaddressed call let a background
   * tab put the whole process — and every other tab's system prompt — into
   * eternal mode.
   */
  setAutonomy?: ((mode: string, sessionId?: string | undefined) => void) | undefined;
  /**
   * Why a conversation cannot switch to `mode` now (eternal autonomy without
   * a goal, or while another conversation runs it), or undefined when it can.
   * Asked before anything is saved, so a refused switch changes nothing.
   */
  checkAutonomy?:
    | ((mode: string, sessionId?: string | undefined) => Promise<string | undefined>)
    | undefined;
  applyConfigPrefs?: ((payload: Record<string, unknown>) => void) | undefined;
  setAutoCompact?: ((enabled: boolean) => void) | undefined;
  setLogLevel?: ((level: 'debug' | 'info' | 'warn' | 'error') => void) | undefined;
  /**
   * WrongProxy / WrongTrace: applies the toggle + URL to the runtime
   * config and kicks the periodic probe. Injected by the CLI's
   * `createPrefsSeeding` so the WS server stays package-agnostic — the
   * server doesn't pull `@wrongstack/cli`'s import graph or its
   * `setInterval`-owning probe module. May return a promise so the
   * standalone server's re-probe can be awaited before the next
   * prefs-dependent request (e.g. an immediate model.switch).
   */
  applyWrongProxyPrefs?: ((payload: Record<string, unknown>) => void | Promise<void>) | undefined;
  /**
   * Identity-prompt picker. Optional so a host that has not wired it still
   * compiles; `system_prompt.get` then answers with an explicit "unavailable"
   * payload rather than leaving the browser's request unanswered.
   */
  systemPrompt?: SystemPromptSurface | undefined;
  send: (ws: WebSocket, message: WSServerMessage) => void;
  broadcast: (message: WSServerMessage) => void;
}

function sendResult(
  ctx: PrefsHandlerContext,
  ws: WebSocket,
  success: boolean,
  message: string,
): void {
  ctx.send(ws, { type: 'key.operation_result', payload: { success, message } });
}

function routingPatch(payload: Record<string, unknown>): Record<string, unknown> {
  const patch: Record<string, unknown> = {};
  if (Array.isArray(payload['fallbackModels'])) patch['fallbackModels'] = payload['fallbackModels'];
  if (
    payload['fallbackProfiles'] &&
    typeof payload['fallbackProfiles'] === 'object' &&
    !Array.isArray(payload['fallbackProfiles'])
  ) {
    patch['fallbackProfiles'] = payload['fallbackProfiles'];
  }
  if (Array.isArray(payload['favoriteModels'])) patch['favoriteModels'] = payload['favoriteModels'];
  if (Array.isArray(payload['disabledModels'])) patch['disabledModels'] = payload['disabledModels'];
  if (Array.isArray(payload['disabledProviders']))
    patch['disabledProviders'] = payload['disabledProviders'];
  if (typeof payload['favoriteModelsOnly'] === 'boolean') {
    patch['favoriteModelsOnly'] = payload['favoriteModelsOnly'];
  }
  if (Array.isArray(payload['modelAvailabilitySchedule'])) {
    patch['modelAvailabilitySchedule'] = payload['modelAvailabilitySchedule'];
  }
  if (
    payload['modelMatrix'] &&
    typeof payload['modelMatrix'] === 'object' &&
    !Array.isArray(payload['modelMatrix'])
  ) {
    patch['modelMatrix'] = payload['modelMatrix'];
  }
  if (typeof payload['fallbackAuto'] === 'boolean') patch['fallbackAuto'] = payload['fallbackAuto'];
  // Limits are read live from the ConfigStore (`activeLimits`), so updating
  // the store is what makes a change apply on the next use.
  if (
    payload['limits'] &&
    typeof payload['limits'] === 'object' &&
    !Array.isArray(payload['limits'])
  ) {
    patch['limits'] = payload['limits'];
  }
  return patch;
}

export function handlePrefsGet(ctx: PrefsHandlerContext, ws: WebSocket, sessionId?: string): void {
  // Stamped so the browser can file the answer under the tab that asked
  // instead of over whatever it is currently showing.
  ctx.send(ws, {
    type: 'prefs.updated',
    payload: {
      ...composedPrefsSnapshot(ctx, sessionId),
      ...(ctx.profileIdentity ? { profileIdentity: ctx.profileIdentity } : {}),
      ...(sessionId ? { sessionId } : {}),
    },
  });
}

/**
 * Compose the snapshot one tab should see: project-wide keys from the
 * process-wide meta (`ctx.meta`, where `prefs.update` writes them) and
 * session-scoped keys from the asking tab's own meta.
 *
 * Both hosts wire `snapshot(sessionId)` to the ASKING TAB's agent context,
 * whose meta is a clone taken when the tab was created
 * (`inheritedSessionMeta`). Shared keys are never re-written there, so
 * answering/echoing that snapshot verbatim shipped the tab's creation-time
 * copy of every project-wide pref: the stale value landed after the fresh
 * one and the browser silently reverted the edit the user had just made
 * (favorite models, fallback chains, profiles… looked "unsaved").
 */
function composedPrefsSnapshot(
  ctx: PrefsHandlerContext,
  sessionId?: string,
): Record<string, unknown> {
  if (!sessionId) return ctx.snapshot();
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(ctx.snapshot())) {
    if (!SESSION_SCOPED_PREF_KEYS.has(key)) out[key] = value;
  }
  for (const [key, value] of Object.entries(ctx.snapshot(sessionId))) {
    if (SESSION_SCOPED_PREF_KEYS.has(key)) out[key] = value;
  }
  return out;
}

/** Answer `system_prompt.get` with the variant catalogue and token estimates. */
export async function handleSystemPromptGet(
  ctx: PrefsHandlerContext,
  ws: WebSocket,
  sessionId?: string,
): Promise<void> {
  const payload = ctx.systemPrompt
    ? await buildSystemPromptInfo(ctx.systemPrompt, sessionVariant(ctx, sessionId))
    : unavailableSystemPromptInfo();
  ctx.send(ws, {
    type: 'system_prompt.info',
    payload: sessionId ? { ...payload, sessionId } : payload,
  });
}

/** Profile-owned preset library. All mutations are validated on the server. */
export async function handleSystemPromptPresets(
  ctx: PrefsHandlerContext,
  ws: WebSocket,
  action: string,
  payload: Record<string, unknown>,
  sessionId?: string,
): Promise<void> {
  const dir = ctx.systemPrompt?.paths().globalDir;
  const projectDir = ctx.systemPrompt?.paths().projectDir;
  if (!dir) {
    ctx.send(ws, {
      type: 'system_prompt.presets',
      payload: { error: 'Profile instructions are unavailable.' },
    });
    return;
  }
  try {
    const variant = payload['baseVariant'];
    const validVariant =
      variant === 'lite' ||
      variant === 'default' ||
      variant === 'pro' ||
      variant === 'scout' ||
      variant === 'quick';
    let selectedId: string | undefined;
    if (action === 'create') {
      if (!validVariant || typeof payload['name'] !== 'string')
        throw new Error('Invalid preset name or base variant.');
      selectedId = (await createSystemPromptPreset(dir, payload['name'], variant)).id;
    } else if (action === 'save') {
      if (
        typeof payload['id'] !== 'string' ||
        typeof payload['revision'] !== 'number' ||
        typeof payload['name'] !== 'string' ||
        typeof payload['text'] !== 'string'
      )
        throw new Error('Invalid preset update.');
      await saveSystemPromptPreset(
        dir,
        payload['id'],
        payload['revision'],
        payload['name'],
        payload['text'],
        payload['reviewedCurrentSource'] === true,
      );
      selectedId = payload['id'];
      const active = await readActiveSystemPromptPresets(dir);
      const projectActive = projectDir ? await readProjectSystemPromptPresets(dir, projectDir) : {};
      const edited = (await listSystemPromptPresets(dir)).find(
        (preset) => preset.id === selectedId,
      );
      if (
        edited &&
        (projectActive[edited.baseVariant] ?? active[edited.baseVariant]) === selectedId &&
        edited.baseVariant === (sessionVariant(ctx, sessionId) ?? ctx.systemPrompt?.current())
      ) {
        await ctx.systemPrompt?.applyVariant?.(edited.baseVariant, sessionId);
      }
    } else if (action === 'activate') {
      if (!validVariant || (payload['id'] !== undefined && typeof payload['id'] !== 'string'))
        throw new Error('Invalid preset selection.');
      if (payload['scope'] !== 'profile' && payload['scope'] !== 'project')
        throw new Error('Invalid preset scope.');
      if (payload['scope'] === 'project' && !projectDir)
        throw new Error('Project prompt selection is unavailable.');
      await activateSystemPromptPreset(
        dir,
        variant,
        payload['id'] as string | undefined,
        payload['scope'] === 'project' ? projectDir : undefined,
      );
      const projectActive = projectDir ? await readProjectSystemPromptPresets(dir, projectDir) : {};
      if (
        variant === (sessionVariant(ctx, sessionId) ?? ctx.systemPrompt?.current()) &&
        (payload['scope'] === 'project' || !projectActive[variant])
      ) {
        await ctx.systemPrompt?.applyVariant?.(variant, sessionId);
      }
    } else if (action === 'delete') {
      if (typeof payload['id'] !== 'string') throw new Error('Invalid preset id.');
      await deleteSystemPromptPreset(dir, payload['id']);
    } else if (action === 'validate') {
      if (typeof payload['text'] !== 'string') throw new Error('Invalid preset text.');
      ctx.send(ws, {
        type: 'system_prompt.preset_validation',
        payload: { issues: validateSystemPromptPreset(payload['text']) },
      });
      return;
    } else if (action === 'preview') {
      if (typeof payload['text'] !== 'string') throw new Error('Invalid preset text.');
      const issues = validateSystemPromptPreset(payload['text']);
      const preview = ctx.systemPrompt?.previewContext?.(sessionId);
      if (!preview) throw new Error('Live prompt preview is unavailable.');
      ctx.send(ws, {
        type: 'system_prompt.preset_preview',
        payload: {
          rendered: issues.some((issue) => issue.severity === 'error')
            ? ''
            : renderInstructionLayer(payload['text'], {
                toolNames: new Set(preview.toolNames),
                tier: preview.tier,
                subagent: false,
                strictToolReferences: true,
              }),
          toolNames: preview.toolNames,
          tier: preview.tier,
          issues,
          requestId: payload['requestId'],
        },
      });
      return;
    } else if (action !== 'get') throw new Error('Unknown preset operation.');
    const presets = await listSystemPromptPresets(dir);
    ctx.send(ws, {
      type: 'system_prompt.presets',
      payload: {
        presets: presets.map((preset) => ({
          ...preset,
          sourceChanged: promptTextHash(bundledPromptText(preset.baseVariant)) !== preset.baseHash,
          currentBaseText: bundledPromptText(preset.baseVariant),
        })),
        active: await readActiveSystemPromptPresets(dir),
        projectActive: projectDir ? await readProjectSystemPromptPresets(dir, projectDir) : {},
        selectedId,
      },
    });
    if (action === 'save' || action === 'activate' || action === 'delete') {
      await handleSystemPromptGet(ctx, ws, sessionId);
    }
  } catch (error) {
    ctx.send(ws, { type: 'system_prompt.presets', payload: { error: toErrorMessage(error) } });
  }
}

/** A plan's canonical text: normalized, with roles in name order, so equal plans compare equal. */
function subagentPlanText(value: unknown): string {
  const plan = normalizeSubagentModelPlan(value);
  const roles = plan.roles
    ? Object.fromEntries(Object.entries(plan.roles).sort(([a], [b]) => a.localeCompare(b)))
    : undefined;
  return JSON.stringify({ ...plan, ...(roles ? { roles } : {}) });
}

/** The identity variant this tab is actually running, if it has its own. */
function sessionVariant(ctx: PrefsHandlerContext, sessionId?: string): string | undefined {
  if (!sessionId) return undefined;
  const value = ctx.metaFor?.(sessionId)?.['systemPromptVariant'];
  return typeof value === 'string' ? value : undefined;
}

export async function handlePrefsUpdate(
  ctx: PrefsHandlerContext,
  ws: WebSocket,
  input: Record<string, unknown>,
  sessionId?: string,
): Promise<void> {
  // Not a preference: the plan the caller reviewed, compared right before the plan is applied.
  const { expectedSubagentModelPlan: expectedPlan, ...prefsInput } = input;
  const parsed = validatePrefsUpdatePayload(prefsInput);
  if (!parsed.ok) {
    sendResult(ctx, ws, false, parsed.message);
    return;
  }
  const payload = parsed.value.prefs;
  // Switching YOLO or YOLO+ off applies before anything below awaits: a prompt sent right after
  // must already ask for approval. Switching them on still waits until the settings are saved.
  for (const key of ['yolo', 'yoloPlus'] as const) {
    if (payload[key] !== false) continue;
    (SESSION_SCOPED_PREF_KEYS.has(key) ? (ctx.metaFor?.(sessionId) ?? ctx.meta) : ctx.meta)[key] =
      false;
    if (key === 'yolo') ctx.setYolo?.(false, sessionId);
  }
  if (typeof payload['subagentsAllowed'] === 'boolean') {
    if (!ctx.setSubagentsAllowed) {
      sendResult(ctx, ws, false, 'Session subagent policy is unavailable.');
      return;
    }
    try {
      await ctx.setSubagentsAllowed(
        payload['subagentsAllowed'],
        sessionId,
        payload['subagentCompanionsAllowed'] === true,
      );
    } catch (err) {
      sendResult(ctx, ws, false, toErrorMessage(err));
      handlePrefsGet(ctx, ws, sessionId);
      return;
    }
  }
  const planPayload = payload['subagentModelPlan'];
  if (planPayload && typeof planPayload === 'object' && !Array.isArray(planPayload)) {
    if (!ctx.setSubagentModelPlan) {
      sendResult(ctx, ws, false, 'Session subagent model plan is unavailable.');
      return;
    }
    // No await between this comparison and the setter, which records the plan on the session
    // before its first await, so two windows saving the same reviewed plan cannot both apply.
    if (
      expectedPlan !== undefined &&
      subagentPlanText(ctx.metaFor?.(sessionId)?.['subagentModelPlan']) !==
        subagentPlanText(expectedPlan)
    ) {
      sendResult(
        ctx,
        ws,
        false,
        'The session model plan changed since it was read. Reload it before saving.',
      );
      handlePrefsGet(ctx, ws, sessionId);
      return;
    }
    try {
      await ctx.setSubagentModelPlan(planPayload as Record<string, unknown>, sessionId);
    } catch (err) {
      sendResult(ctx, ws, false, toErrorMessage(err));
      handlePrefsGet(ctx, ws, sessionId);
      return;
    }
  }
  if (payload['acpRuntime'] !== undefined) {
    try {
      if (!ctx.setAcpRuntime) throw new Error('Session ACP settings are unavailable.');
      await ctx.setAcpRuntime(
        payload[
          'acpRuntime'
        ] as import('@wrongstack/contracts/types/acp-runtime').AcpRuntimeSelections,
        sessionId,
      );
    } catch (error) {
      sendResult(ctx, ws, false, toErrorMessage(error));
      return;
    }
  }
  // Session-scoped keys land on the CALLING tab's context; the rest stay
  // process-wide. Both still go to `persist`, which keeps the config file as
  // the default a newly opened tab starts from.
  const sessionMeta = ctx.metaFor?.(sessionId) ?? ctx.meta;
  const {
    subagentsAllowed: _sessionPolicy,
    subagentCompanionsAllowed: _companions,
    subagentsPolicyLocked: _locked,
    // The plan belongs to one conversation and is journaled with its session;
    // writing it to config.json would leak one tab's lanes into every new one.
    subagentModelPlan: _plan,
    acpRuntime: _acpRuntime,
    ...durablePayload
  } = payload;
  // Each desktop tab is its own engine. Its prompt stays on that process and in
  // the host's per-conversation file. The shared profile is the CLI default;
  // saving here would make the next tab boot as this tab's identity.
  if (process.env['WRONGSTACK_DESKTOP'] === '1') {
    delete durablePayload['systemPromptVariant'];
  }
  // Scout picked in a scratch folder is that session's choice, not the profile
  // default: the CLI reads the same file, and the next launch inside a project
  // would otherwise open on the general-purpose identity.
  if (
    durablePayload['systemPromptVariant'] === 'scout' &&
    ctx.systemPrompt &&
    (await isScoutSuggested(ctx.systemPrompt))
  ) {
    delete durablePayload['systemPromptVariant'];
  }
  if (Object.keys(durablePayload).length > 0) {
    try {
      await ctx.persist(durablePayload);
    } catch (err) {
      sendResult(ctx, ws, false, `Settings were not saved: ${toErrorMessage(err)}`);
      handlePrefsGet(ctx, ws, sessionId);
      return;
    }
  }
  for (const [key, value] of Object.entries(payload)) {
    if (SESSION_SCOPED_PREF_KEYS.has(key)) sessionMeta[key] = value;
    else ctx.meta[key] = value;
  }

  // Mirror `autonomy.switch`: an `autonomy` payload arriving through
  // `prefs.update` must drive `setAutonomy` so the runtime mode flips
  // immediately, not just on restart. Without this, the validator
  // accepts `eternal` / `eternal-parallel`, `persistPrefsToConfig`
  // writes them through (after the fix above), but the live engine
  // never receives the change and the browser's "set autonomy to
  // eternal" click is silently a no-op until the next process boot.
  if (typeof payload['autonomy'] === 'string') {
    ctx.setAutonomy?.(payload['autonomy'], sessionId);
  }

  if (typeof payload['yolo'] === 'boolean') {
    ctx.setYolo?.(payload['yolo'], sessionId);
    if (payload['yolo']) resolveYoloEligiblePendingConfirms(ctx.pendingConfirms, sessionId);
  }

  if (typeof payload['yoloPlus'] === 'boolean') {
    // YOLO+ is this tab's alone: the leader reads it from this tab's meta
    // (written above), and subagents find the same meta through the session
    // registry (`subagentYoloPlus`). It is deliberately NOT written to the
    // process-wide ConfigStore — that reached every tab's workers and seeded
    // every newly opened tab with YOLO+.
    if (payload['yoloPlus']) {
      resolveYoloEligiblePendingConfirms(ctx.pendingConfirms, sessionId, { allowAll: true });
    }
  }

  if (typeof payload['yoloConfirm'] === 'object' && payload['yoloConfirm'] !== null) {
    ctx.setYoloConfirm?.(payload['yoloConfirm'] as Record<string, boolean>);
  }

  ctx.applyConfigPrefs?.(payload);
  // Feature flags are global. Keep the live ConfigStore in step so every
  // session's next agent turn observes this toggle, not a boot-time meta copy.
  if (typeof payload['featureToolCoach'] === 'boolean' && ctx.configStore) {
    ctx.configStore.update({
      features: {
        ...ctx.configStore.get().features,
        toolCoach: payload['featureToolCoach'],
      },
    });
  }
  if (
    (typeof payload['memoryCompanionEnabled'] === 'boolean' ||
      typeof payload['exploreCompanionEnabled'] === 'boolean' ||
      typeof payload['skillCompanionEnabled'] === 'boolean') &&
    ctx.configStore
  ) {
    const currentFleet = ctx.configStore.get().fleet;
    ctx.configStore.update({
      fleet: {
        ...currentFleet,
        ...(typeof payload['memoryCompanionEnabled'] === 'boolean'
          ? {
              memoryCompanion: {
                ...currentFleet?.memoryCompanion,
                enabled: payload['memoryCompanionEnabled'],
              },
            }
          : {}),
        ...(typeof payload['exploreCompanionEnabled'] === 'boolean'
          ? {
              exploreCompanion: {
                ...currentFleet?.exploreCompanion,
                enabled: payload['exploreCompanionEnabled'],
              },
            }
          : {}),
        ...(typeof payload['skillCompanionEnabled'] === 'boolean'
          ? {
              skillCompanion: {
                ...currentFleet?.skillCompanion,
                enabled: payload['skillCompanionEnabled'],
              },
            }
          : {}),
      },
    });
  }
  const patch = routingPatch(payload);
  if (ctx.configStore && Object.keys(patch).length > 0) ctx.configStore.update(patch as never);

  if (typeof payload['contextAutoCompact'] === 'boolean') {
    ctx.setAutoCompact?.(payload['contextAutoCompact']);
  }
  if (
    typeof payload['breakerEnabled'] === 'boolean' ||
    typeof payload['breakerAutoKillResetMs'] === 'number'
  ) {
    getProcessRegistry().setBreakerConfig({
      ...(typeof payload['breakerEnabled'] === 'boolean'
        ? { enabled: payload['breakerEnabled'] }
        : {}),
      ...(typeof payload['breakerAutoKillResetMs'] === 'number'
        ? { autoKillResetMs: payload['breakerAutoKillResetMs'] }
        : {}),
    });
  }
  if (typeof payload['readSymbols'] === 'boolean') {
    sessionMeta['tools.read.advancedMode'] = payload['readSymbols'];
    ctx.meta['tools.read.advancedMode'] = payload['readSymbols'];
  }
  // Stream watchdogs: providers read the process-wide defaults when they are
  // CONSTRUCTED, so installing them here reaches every provider built from now
  // on (a model switch, a fallback hop) — not the instance already in use,
  // which new tabs share. A cleared field goes back to the built-in 60s, which is also
  // what lets the MiniMax / Z.AI floors apply again.
  const streamTimeouts = streamTimeoutsPref(payload);
  if (streamTimeouts) {
    const providers = await import('@wrongstack/providers');
    providers.setStreamTimeoutDefaults({
      hangTimeoutMs: streamTimeouts.hangTimeoutMs ?? providers.DEFAULT_STREAM_HANG_TIMEOUT_MS,
      headersTimeoutMs: streamTimeouts.headersTimeoutMs ?? providers.DEFAULT_HEADERS_TIMEOUT_MS,
    });
  }
  if (typeof payload['debugStream'] === 'boolean') {
    void import('@wrongstack/providers').then(({ setDebugStreamEnabled }) =>
      setDebugStreamEnabled(payload['debugStream'] as boolean),
    );
  }
  // WrongProxy / WrongTrace: drive the runtime probe through an
  // injected callback. The CLI provides `applyWrongProxyPrefs` via
  // `PrefsHandlerContext`; the WS server deliberately stays agnostic of
  // `@wrongstack/cli` so the server bundle doesn't drag the probe loop
  // (and its `setInterval`) into the import graph when the user has
  // never touched the toggle.
  if (
    typeof payload['wrongProxyEnabled'] === 'boolean' ||
    typeof payload['wrongProxyUrl'] === 'string'
  ) {
    // Await the injected callback so the re-probe settles `active` before
    // the next prefs-dependent request (e.g. an immediate model.switch)
    // reads the singleton. The CLI's sync `applyWrongProxyPrefs` resolves
    // immediately; the standalone runtime's is async.
    await ctx.applyWrongProxyPrefs?.(payload);
  }
  if (
    typeof payload['logLevel'] === 'string' &&
    ['debug', 'info', 'warn', 'error'].includes(payload['logLevel'])
  ) {
    ctx.setLogLevel?.(payload['logLevel'] as 'debug' | 'info' | 'warn' | 'error');
  }
  // The identity variant is the one pref that changes the *prompt itself*, so
  // persisting it is not enough: without a rebuild the new variant would only
  // take effect on the next boot, and the picker would report a variant the
  // running session is not actually using.
  const nextVariant = payload['systemPromptVariant'];
  if (typeof nextVariant === 'string' && ctx.systemPrompt) {
    try {
      await ctx.systemPrompt.applyVariant?.(nextVariant as SystemInstructionVariant, sessionId);
    } catch (err) {
      sendResult(
        ctx,
        ws,
        false,
        `System prompt saved, but the live prompt could not be rebuilt: ${toErrorMessage(err)}`,
      );
    }
    // The catalogue is broadcast (it is the same everywhere), but `current`
    // belongs to the tab that changed it — an untagged one told every other
    // picker it had switched too.
    ctx.broadcast({
      type: 'system_prompt.info',
      payload: {
        ...(await buildSystemPromptInfo(ctx.systemPrompt, sessionVariant(ctx, sessionId))),
        ...(sessionId ? { sessionId } : {}),
      },
    });
  }

  // Split the echo: session-scoped keys are addressed at the tab that set
  // them, project-wide keys go to everyone. Broadcasting one untagged snapshot
  // wrote one tab's autonomy over every other tab's picker. The composed
  // snapshot keeps the shared half sourced from the process-wide meta so the
  // echo carries the value just written, not the asking tab's stale clone.
  const snapshot = composedPrefsSnapshot(ctx, sessionId);
  const scoped: Record<string, unknown> = {};
  const shared: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(snapshot)) {
    if (SESSION_SCOPED_PREF_KEYS.has(key)) scoped[key] = value;
    else shared[key] = value;
  }
  if (Object.keys(shared).length > 0) {
    ctx.broadcast({ type: 'prefs.updated', payload: shared });
  }
  if (Object.keys(scoped).length > 0) {
    ctx.broadcast({
      type: 'prefs.updated',
      payload: sessionId ? { ...scoped, sessionId } : scoped,
    });
  }
}
