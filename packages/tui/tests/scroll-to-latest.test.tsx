import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { App, type Settings } from '../src/app.js';
import { SETTINGS_DEFAULTS } from '../src/components/settings-picker-model.js';
import { createAppJourney, createJourneyAgent } from './helpers/app-journey-harness.js';
import { type RealTtyView, renderRealTty } from './helpers/real-tty.js';

const PAGE_UP = '\x1b[5~';
const END = '\x1b[F';
const CTRL_END = '\x1b[1;5F';

describe('return to the latest message', () => {
  let view: RealTtyView;
  const until = (text: string) => expect.poll(view.lastFrame, { timeout: 5_000 }).toContain(text);
  const untilGone = (text: string) =>
    expect.poll(view.lastFrame, { timeout: 5_000 }).not.toContain(text);

  beforeEach(async () => {
    const settings: Settings = { ...SETTINGS_DEFAULTS, showSidebar: false } as never;
    const messages = Array.from({ length: 40 }, (_, i) => ({
      role: i % 2 === 0 ? ('user' as const) : ('assistant' as const),
      content: `message ${i + 1}`,
    }));
    view = renderRealTty(
      <App
        {...createAppJourney(createJourneyAgent(messages)).props}
        restoredMessages={messages}
        getSettings={() => settings}
      />,
      { columns: 100, rows: 24 },
    );
    await until('message 40');
    await new Promise((resolve) => setTimeout(resolve, 200));
  });
  afterEach(() => view.unmount());

  it('names End while scrolled up, and End returns', async () => {
    expect(view.lastFrame()).not.toContain('scrolled up');
    const height = view.lines().length;
    view.stdin.write(PAGE_UP);
    await until('↓ scrolled up · End latest message');
    expect(view.lines()).toHaveLength(height);
    view.stdin.write(END);
    await untilGone('scrolled up');
    expect(view.lastFrame()).toContain('message 40');
  });

  it('leaves End to the cursor while a draft is open and offers Ctrl+End', async () => {
    view.stdin.write('hello');
    await until('hello');
    view.stdin.write(PAGE_UP);
    await until('Ctrl+End latest message');
    view.stdin.write(END);
    await new Promise((resolve) => setTimeout(resolve, 150));
    expect(view.lastFrame()).toContain('scrolled up');
    view.stdin.write(CTRL_END);
    await untilGone('scrolled up');
    expect(view.lastFrame()).toContain('hello');
  });
});
