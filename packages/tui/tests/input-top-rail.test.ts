import { render } from 'ink-testing-library';
import React, { act } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ComposerStatus } from '../src/components/composer-status-chip.js';
import { Input } from '../src/components/input.js';
import { ComposerTopRail } from '../src/components/input-rows.js';
import { Box } from '../src/ink.js';
import { displayWidth, stripAnsi } from '../src/terminal-width.js';

afterEach(() => {
  vi.useRealTimers();
});

/** Render <Input> and return the top-rail line (first frame line, ANSI-stripped by displayWidth). */
function topRail(status: ComposerStatus): string {
  const { lastFrame, unmount } = render(
    React.createElement(Input, {
      value: '',
      cursor: 0,
      status,
      onKey: () => {},
    }),
  );
  const frame = lastFrame() ?? '';
  unmount();
  return frame.split('\n')[0] ?? '';
}

describe('<Input> composer top rail', () => {
  it('renders the idle chip flat inside a corner-to-corner rail', () => {
    const rail = topRail({ kind: 'idle', fleetRunning: 0 });
    expect(rail.trimEnd().startsWith('╭')).toBe(true);
    expect(rail.trimEnd().endsWith('╮')).toBe(true);
    expect(rail).toContain('ASK WRONGSTACK');
    expect(rail).toContain('Ready');
  });

  it('keeps the rail the same total width for idle vs a wide working word', () => {
    // The chip pads to a stable reserved slot, so different statuses must not
    // change the overall rail width (which would jitter the right corner).
    const idle = displayWidth(topRail({ kind: 'idle', fleetRunning: 0 }).trimEnd());
    const working = displayWidth(topRail({ kind: 'working', word: 'contemplating' }).trimEnd());
    expect(working).toBe(idle);
  });

  it('surfaces the working word and the background fleet fallback', () => {
    expect(topRail({ kind: 'working', word: 'cooking' })).toContain('cooking');
    expect(topRail({ kind: 'idle', fleetRunning: 2 })).toContain('2 agents');
    expect(topRail({ kind: 'confirm' })).toContain('Needs review');
  });

  it('keeps both corners when the agent count label grows', () => {
    const rail = topRail({ kind: 'idle', fleetRunning: 123_456_789 });
    expect(displayWidth(rail.trimEnd())).toBe(100);
    expect(rail.trimEnd()).toMatch(/^╭.*╮$/);
    expect(rail).toContain('123456789 agents');
  });

  it('animates the activity icon before ASK WRONGSTACK while working', () => {
    // The left icon pulses through an "energy orb" while the agent works, so it
    // must visibly change over time (never freeze on a single glyph).
    vi.useFakeTimers();
    const view = render(
      React.createElement(Input, {
        value: '',
        cursor: 0,
        status: { kind: 'working', word: 'thinking' },
        onKey: () => {},
      }),
    );
    const leadGlyph = (): string => {
      const line = stripAnsi((view.lastFrame() ?? '').split('\n')[0] ?? '');
      return line.match(/─ (\S+) ASK WRONGSTACK/)?.[1] ?? '';
    };
    const seen = new Set<string>();
    seen.add(leadGlyph());
    for (let i = 0; i < 10; i++) {
      act(() => vi.advanceTimersByTime(130));
      seen.add(leadGlyph());
    }
    // Pulses through several distinct orb frames — not a frozen icon.
    expect(seen.size).toBeGreaterThan(1);
    const ORB = new Set(['·', '◦', '•', '●', '◉']);
    for (const g of seen) expect(ORB.has(g)).toBe(true);
    view.unmount();
  });

  it('rests on a steady brand glyph before ASK WRONGSTACK when idle', () => {
    vi.useFakeTimers();
    const view = render(
      React.createElement(Input, {
        value: '',
        cursor: 0,
        status: { kind: 'idle', fleetRunning: 0 },
        onKey: () => {},
      }),
    );
    const line = (): string => stripAnsi((view.lastFrame() ?? '').split('\n')[0] ?? '');
    expect(line()).toContain('◆ ASK WRONGSTACK');
    act(() => vi.advanceTimersByTime(500));
    // Idle never animates — the glyph must not drift.
    expect(line()).toContain('◆ ASK WRONGSTACK');
    view.unmount();
  });
});

describe('ComposerTopRail exact width (width-constrained parent)', () => {
  /** Render the rail inside a fixed-width box, as <Input> mounts it. */
  function railLines(
    width: number,
    workingClock: { base: number; startedAt: number | null } | undefined,
  ): string[] {
    const view = render(
      React.createElement(
        Box,
        { width },
        React.createElement(ComposerTopRail, {
          width,
          title: 'ASK WRONGSTACK',
          status: { kind: 'working', word: 'thinking' },
          animationStyle: 'dots',
          disabled: false,
          workingClock,
        }),
      ),
    );
    const frame = view.lastFrame() ?? '';
    view.unmount();
    return frame.split('\n').filter((line) => line.length > 0);
  }

  it('keeps a working-clock rail on one row at narrow widths', () => {
    // Regression: the working-time chip joined the title block without being
    // budgeted, so at <=46 columns the rail overflowed its box and WRAPPED —
    // a second row inside a container whose height is fixed at
    // visibleRows.length + 2, displacing the composer's bottom border.
    for (const width of [40, 44]) {
      const lines = railLines(width, { base: 12_000, startedAt: null });
      expect(lines.length, `width ${width}: ${JSON.stringify(lines)}`).toBe(1);
      expect(displayWidth(stripAnsi(lines[0] ?? ''))).toBe(width);
    }
  });

  it('truncates the title instead of wrapping when there is no room', () => {
    for (const width of [24, 32, 36]) {
      const lines = railLines(width, undefined);
      expect(lines.length, `width ${width}: ${JSON.stringify(lines)}`).toBe(1);
      expect(displayWidth(stripAnsi(lines[0] ?? ''))).toBe(width);
    }
  });

  it('leaves wide rails unchanged (corners intact, status chip intact)', () => {
    const lines = railLines(100, { base: 12_000, startedAt: null });
    expect(lines.length).toBe(1);
    const text = stripAnsi(lines[0] ?? '');
    expect(displayWidth(text)).toBe(100);
    expect(text.startsWith('╭')).toBe(true);
    expect(text.endsWith('╮')).toBe(true);
    expect(text).toContain('ASK WRONGSTACK');
    expect(text).toContain('thinking');
  });
});
