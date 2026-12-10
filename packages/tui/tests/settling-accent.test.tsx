import { render } from 'ink-testing-library';
import { act, type ComponentProps } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ToolPendingLine } from '../src/components/history/stream-box.js';
import { SettlingAccent } from '../src/components/settling-accent.js';
import type { Text } from '../src/ink.js';
import { setMotionStatic } from '../src/motion.js';
import { theme } from '../src/theme.js';

// The default test terminal strips ANSI colors. Capture the color at the Ink
// boundary while still using Ink to check actual text and layout.
const colors = vi.hoisted(() => vi.fn<(color: string | undefined) => void>());
vi.mock('../src/ink.js', async (importOriginal) => {
  const ink = await importOriginal<typeof import('../src/ink.js')>();
  return {
    ...ink,
    Text: (props: ComponentProps<typeof Text>) => {
      colors(props.color);
      return <ink.Text {...props} />;
    },
  };
});

const ACCENT = theme.accent;
const advance = (ms: number) => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  try {
    act(() => vi.advanceTimersByTime(ms));
  } finally {
    vi.unstubAllGlobals();
  }
};
const advanceFrames = () => {
  for (let frame = 0; frame < 5; frame++) advance(65);
};

afterEach(() => {
  setMotionStatic(false);
  vi.useRealTimers();
  colors.mockClear();
});

it('keeps elapsed time moving without pulsing the tool indicator in static mode', () => {
  vi.useFakeTimers();
  setMotionStatic(true);
  const view = render(<ToolPendingLine name="read" termWidth={48} startedAt={Date.now()} />);
  try {
    const first = view.lastFrame();
    expect(first).toContain('•');
    expect(first).toContain('In progress · 0ms');
    advance(1_000);
    expect(view.lastFrame()).toBe(first?.replace('0ms', '1.0s'));
  } finally {
    view.unmount();
  }
});

describe('settling text accent', () => {
  it('settles once without moving the label or replaying on ordinary rerenders', () => {
    vi.useFakeTimers();
    const view = render(<SettlingAccent color={ACCENT}>Search chat</SettlingAccent>);
    try {
      expect(colors).toHaveBeenCalled();
      expect(colors.mock.lastCall?.[0]).not.toBe(ACCENT);
      const firstFrame = view.lastFrame();
      advanceFrames();
      expect(colors).toHaveBeenLastCalledWith(ACCENT);
      expect(new Set(colors.mock.calls.map(([color]) => color)).size).toBeGreaterThan(2);
      expect(view.lastFrame()).toBe(firstFrame);

      colors.mockClear();
      view.rerender(<SettlingAccent color={ACCENT}>Search chat</SettlingAccent>);
      advanceFrames();
      expect(colors.mock.calls.every(([color]) => color === ACCENT)).toBe(true);
    } finally {
      view.unmount();
    }
  });

  it('renders the final emphasis immediately with reduced motion', () => {
    vi.useFakeTimers();
    setMotionStatic(true);
    const view = render(<SettlingAccent color={ACCENT}>Copied</SettlingAccent>);
    try {
      expect(view.lastFrame()).toBe('Copied');
      expect(colors).toHaveBeenLastCalledWith(ACCENT);
      colors.mockClear();
      advanceFrames();
      expect(colors).not.toHaveBeenCalled();
    } finally {
      view.unmount();
    }
  });
});
