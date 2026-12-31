import { expect, it } from 'vitest';
import { App, type Settings } from '../src/app.js';
import { SETTINGS_DEFAULTS } from '../src/components/settings-picker-model.js';
import { createAppJourney } from './helpers/app-journey-harness.js';
import { cleanFrame, renderRealTty } from './helpers/real-tty.js';

it('never draws chat borders through the region below while a panel opens', async () => {
  const journey = createAppJourney();
  const settings: Settings = { ...SETTINGS_DEFAULTS, showSidebar: false } as never;
  const view = renderRealTty(
    <App {...journey.props} banner appVersion="1.0.0" getSettings={() => settings} />,
    { columns: 120, rows: 34 },
  );
  const status = 'anthropic-test-model · Context';
  try {
    await expect.poll(view.lastFrame, { timeout: 5_000 }).toContain(status);
    const before = view.stdout.frames.length;
    view.stdin.write('\x1b[15~');
    await expect.poll(view.lastFrame, { timeout: 5_000 }).toContain('No plan items yet');

    const statusRows = view.stdout.frames
      .slice(before)
      .map(cleanFrame)
      .filter((frame) => /Loading plan…|No plan items yet/u.test(frame))
      .map((frame) => frame.split('\n').find((line) => line.includes(status)) ?? '');
    expect(statusRows.length).toBeGreaterThan(0);
    // The banner's side borders sit in the same columns as this row's blanks.
    for (const row of statusRows) expect(row).not.toContain('│');
  } finally {
    view.unmount();
  }
});
