/**
 * Regression: the Ctrl+S `settingsOpen` hydration boundary must carry the
 * host-injected model reasoning-effort vocabulary, exactly like the `/settings`
 * boundary does (`usePanelControllers().openSettings()`).
 *
 * `reasoningEffortLevels` is not a `Settings` field — it is the active model's
 * documented vocabulary (`getActiveModelReasoningEffortLevels`), so it cannot
 * come from `getSettings()`. It is tri-state and load-bearing for picker
 * field 24 (`reducers/settings-value-cycle.ts`):
 *
 *   - `[]`        → the model documents `effortSupported === false`; the cycle
 *                   must stay inert ("not adjustable for this model"), because
 *                   the runtime resolver drops any effort it is given.
 *   - `['low', …]`→ only the documented levels (plus the persisted one) cycle.
 *   - `undefined` → undocumented reasoner; the full canonical set cycles.
 *
 * The Ctrl+S branch omitted the field, so opening the picker with Ctrl+S told
 * the user "none–max (model-dependent)" for every model and let ←/→ persist an
 * effort the runtime then dropped — a setting that reads as applied and does
 * nothing — while `/settings` correctly showed the row inert.
 *
 * This drives the REAL route function and the REAL reducer. No mocks.
 */
import { describe, expect, it } from 'vitest';
import { reducer, type Action } from '../src/app-reducer.js';
import { routeSettingsOverlayKey } from '../src/overlay-key-router.js';
import { DEFAULT_PANEL_POSITIONS } from '../src/ui-contracts.js';

type SettingsOpenAction = Extract<Action, { type: 'settingsOpen' }>;

/** Minimal State carrying only what the route + reducer read. */
function makeState(): Parameters<typeof reducer>[0] {
  return {
    settingsPicker: {
      open: false,
      field: 0,
      lastSettingsField: 0,
      panelPositions: DEFAULT_PANEL_POSITIONS,
      showSidebar: true,
      showAgentSwarmPanel: 'bottom',
      reasoningEffortLevels: undefined,
    },
  } as never as Parameters<typeof reducer>[0];
}

/** Persisted config with the Reasoning-effort row (field 24) focused. */
function makeConfig(reasoningEffort: string): never {
  return {
    mode: 'off',
    delayMs: 0,
    lastSettingsField: 24,
    reasoningEffort,
    panelPositions: { ...DEFAULT_PANEL_POSITIONS },
    showSidebar: true,
    showAgentSwarmPanel: 'bottom',
  } as never;
}

/** Drive the real Ctrl+S open branch and return its `settingsOpen` action. */
function openViaCtrlS(
  levels: string[] | undefined,
  reasoningEffort = 'medium',
): SettingsOpenAction {
  const dispatched: Action[] = [];
  routeSettingsOverlayKey(
    {
      state: makeState(),
      getSettings: () => makeConfig(reasoningEffort),
      saveSettings: (() => Promise.resolve()) as never,
      getActiveModelReasoningEffortLevels: () => levels,
      lastEnterAt: { current: 0 },
      dispatch: (action: Action) => dispatched.push(action),
    } as never,
    's',
    { ctrl: true } as never,
    false,
  );
  const open = dispatched.find((action) => action.type === 'settingsOpen');
  if (!open || open.type !== 'settingsOpen') throw new Error('Ctrl+S must dispatch settingsOpen');
  return open;
}

function hydrate(levels: string[] | undefined, reasoningEffort = 'medium') {
  return reducer(makeState(), openViaCtrlS(levels, reasoningEffort) as never);
}

/** Cycle field 24 forward `steps` times, returning every landed effort value. */
function cycleEfforts(
  start: ReturnType<typeof hydrate>,
  steps: number,
): Array<ReturnType<typeof hydrate>['settingsPicker']['reasoningEffort']> {
  const seen: Array<ReturnType<typeof hydrate>['settingsPicker']['reasoningEffort']> = [];
  let current = start;
  for (let i = 0; i < steps; i++) {
    current = reducer(current, { type: 'settingsValueChange', delta: 1 } as never);
    seen.push(current.settingsPicker.reasoningEffort);
  }
  return seen;
}

describe('settingsOpen hydration: model reasoning-effort vocabulary', () => {
  it('carries the documented vocabulary into the picker', () => {
    expect(openViaCtrlS(['low', 'high']).reasoningEffortLevels).toEqual(['low', 'high']);
    expect(hydrate(['low', 'high']).settingsPicker.reasoningEffortLevels).toEqual([
      'low',
      'high',
    ]);
  });

  it('keeps the effort row inert when the model documents no effort control', () => {
    const hydrated = hydrate([]);
    expect(hydrated.settingsPicker.reasoningEffortLevels).toEqual([]);
    for (const effort of cycleEfforts(hydrated, 4)) {
      expect(effort).toBe(hydrated.settingsPicker.reasoningEffort);
    }
  });

  it('cycles only the documented levels for a model that documents a subset', () => {
    const cycled = cycleEfforts(hydrate(['low', 'high']), 7);
    expect(cycled.length).toBe(7);
    for (const effort of cycled) expect(['low', 'medium', 'high']).toContain(effort);
  });

  it('keeps the full canonical cycle for an undocumented reasoner (control)', () => {
    const open = openViaCtrlS(undefined);
    expect(open.reasoningEffortLevels).toBeUndefined();
    const cycled = cycleEfforts(hydrate(undefined, 'high'), 6);
    // 'xhigh'/'max' are outside ['low','high'], so they can only land when the
    // vocabulary is genuinely absent — this is the pre-fix behaviour pinned so
    // the fix cannot silently narrow the undocumented-model case.
    expect(cycled).toContain('xhigh');
    expect(cycled).toContain('max');
  });
});
