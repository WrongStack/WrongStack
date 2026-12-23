/**
 * The prompt countdown, the diff summary limit and the refine panel read these
 * settings from the picker state even when the picker was never opened, so the
 * first state has to hold the saved values and not the built-in ones.
 */
import { render } from 'ink-testing-library';
import { expect, it } from 'vitest';
import type { Settings } from '../src/app-settings-type.js';
import type { State } from '../src/app-state.js';
import { useAppSessionState } from '../src/hooks/use-app-session-state.js';
import { routeSettingsOverlayKey } from '../src/overlay-key-router.js';
import { settle } from './helpers/real-tty.js';

type Dispatch = ReturnType<typeof useAppSessionState>['dispatch'];

function mount(getSettings?: () => Settings) {
  const seen: { state?: State; dispatch?: Dispatch } = {};
  const agent = { ctx: { cwd: '/p', messages: [], session: { id: 's' } } } as never;
  function Harness() {
    const { state, dispatch } = useAppSessionState({
      agent,
      banner: false,
      model: 'm',
      enhanceEnabled: true,
      getSettings,
    });
    seen.state = state;
    seen.dispatch = dispatch;
    return null;
  }
  const view = render(<Harness />);
  return { seen, view };
}

const saved = {
  mode: 'off',
  delayMs: 0,
  preRefineSeconds: 0,
  multiDiffSummaryThreshold: 12,
  enhanceLanguage: 'original',
} as unknown as Settings;

it('starts with the saved values before the picker is opened', () => {
  const { seen, view } = mount(() => saved);
  try {
    expect(seen.state?.settingsPicker).toMatchObject({
      open: false,
      preRefineSeconds: 0,
      multiDiffSummaryThreshold: 12,
      enhanceLanguage: 'original',
    });
  } finally {
    view.unmount();
  }
});

it('keeps the saved countdown when Ctrl+S opens the picker', async () => {
  const { seen, view } = mount(() => saved);
  try {
    routeSettingsOverlayKey(
      {
        state: seen.state as never,
        dispatch: seen.dispatch as never,
        getSettings: () => saved,
        saveSettings: async () => null,
        lastEnterAt: { current: 0 },
      },
      's',
      { ctrl: true } as never,
      false,
    );
    await settle();
    expect(seen.state?.settingsPicker).toMatchObject({ open: true, preRefineSeconds: 0 });
  } finally {
    view.unmount();
  }
});

it('takes the countdown of the profile switched to when Ctrl+S opens the picker', async () => {
  const { seen, view } = mount(() => saved);
  try {
    routeSettingsOverlayKey(
      {
        state: seen.state as never,
        dispatch: seen.dispatch as never,
        getSettings: () => ({ ...saved, preRefineSeconds: 8 }),
        saveSettings: async () => null,
        lastEnterAt: { current: 0 },
      },
      's',
      { ctrl: true } as never,
      false,
    );
    await settle();
    expect(seen.state?.settingsPicker).toMatchObject({ open: true, preRefineSeconds: 8 });
  } finally {
    view.unmount();
  }
});

it('uses the built-in values without a settings host', () => {
  const { seen, view } = mount();
  try {
    expect(seen.state?.settingsPicker).toMatchObject({
      preRefineSeconds: 3,
      multiDiffSummaryThreshold: 5,
      enhanceLanguage: 'english',
    });
  } finally {
    view.unmount();
  }
});
