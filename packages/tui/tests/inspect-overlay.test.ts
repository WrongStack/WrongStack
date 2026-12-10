import { render } from 'ink-testing-library';
import React from 'react';
import { describe, expect, it, vi } from 'vitest';
import { reducer } from '../src/app-reducer.js';
import {
  inspectTextForEntry,
  inspectTitleForEntries,
} from '../src/components/history/copy-icon.js';
import { LIVE_TOOL_INSPECT_ID } from '../src/components/history/tool-card-geometry.js';
import { EMPTY_KEY } from '../src/components/input.js';
import {
  INSPECT_OVERLAY_MIN_ROWS,
  InspectOverlay,
  inspectOverlayHeaderActionAt,
  inspectOverlaySize,
  resolveInspectOverlayContent,
  scrollbarThumbGeometry,
  wrapInspectLines,
} from '../src/components/inspect-overlay.js';
import type { HistoryEntry } from '../src/history-entry.js';
import type { DOMElement } from '../src/ink.js';
import { routeModalOverlayKey } from '../src/overlay-key-router.js';
import { createTestState } from './helpers/create-test-state.js';

const tool = (
  id: number,
  name: string,
  output: string,
  extra: Partial<Extract<HistoryEntry, { kind: 'tool' }>> = {},
): HistoryEntry => ({
  id,
  kind: 'tool',
  name,
  durationMs: 12,
  ok: true,
  input: { path: 'a.ts' },
  output,
  copyOutput: extra.copyOutput ?? output,
  ...extra,
});

describe('inspect overlay payload', () => {
  it('keeps the full untruncated tool result and input', () => {
    const entry = tool(1, 'read', 'line\n'.repeat(80), {
      copyOutput: 'canonical-full-output',
      outputBytes: 21,
    });
    const text = inspectTextForEntry(entry);
    expect(text).toContain('read  ok · 12ms · 21B');
    expect(text).toContain('INPUT');
    expect(text).toContain('"path": "a.ts"');
    expect(text).toContain('OUTPUT');
    expect(text).toContain('canonical-full-output');
    expect(inspectTitleForEntries([entry])).toBe('read');
  });

  it('titles grouped tools compactly', () => {
    expect(inspectTitleForEntries([tool(1, 'read', 'a'), tool(2, 'read', 'b')])).toBe('read × 2');
    expect(inspectTitleForEntries([tool(1, 'read', 'a'), tool(2, 'grep', 'b')])).toBe('2 tools');
  });

  it('resolves live stream and missing history', () => {
    expect(
      resolveInspectOverlayContent({ entryId: LIVE_TOOL_INSPECT_ID }, [], {
        name: 'bash',
        text: 'partial',
      }),
    ).toEqual({ title: 'bash · live', body: 'partial' });
    expect(resolveInspectOverlayContent({ entryId: 99 }, [], null)).toEqual({
      title: 'Tool output',
      body: 'This result is no longer in chat history.',
    });
  });
});

describe('inspect overlay geometry', () => {
  it('keeps mixed graphemes intact and fits the available pane', () => {
    expect(wrapInspectLines('A界👩‍💻e\u0301\n\nB', 3)).toEqual(['A界', '👩‍💻e\u0301', '', 'B']);
    expect(inspectOverlaySize(12, 3)).toEqual({ width: 12, height: 3 });
  });

  it('renders output and copy/close key hints in a 12-column, three-row pane', () => {
    const view = render(
      React.createElement(InspectOverlay, {
        title: 'read',
        body: '界👩‍💻',
        scroll: 0,
        termCols: 12,
        viewportRows: 3,
        onScroll: () => undefined,
        onClose: () => undefined,
      }),
    );
    try {
      expect(view.lastFrame()).toContain('c · Esc');
      expect(view.lastFrame()).toContain('界👩‍💻');
      expect(view.lastFrame()?.split('\n').length).toBeLessThanOrEqual(3);
    } finally {
      view.unmount();
    }
  });

  it('wraps long lines and keeps a centered card at least 15 rows on a tall viewport', () => {
    expect(wrapInspectLines('abcdefghij', 4)).toEqual(['abcd', 'efgh', 'ij']);
    const size = inspectOverlaySize(100, 40);
    expect(size.width).toBeGreaterThanOrEqual(40);
    expect(size.height).toBeGreaterThanOrEqual(INSPECT_OVERLAY_MIN_ROWS);
    expect(size.height).toBeLessThanOrEqual(40);
  });
});

describe('inspect overlay reducer', () => {
  it('opens, scrolls, and closes the overlay', () => {
    const opened = reducer(createTestState(), {
      type: 'inspectOverlayOpen',
      entryId: 7,
      entryIds: [7, 8],
    });
    expect(opened.inspectOverlay).toEqual({ entryId: 7, entryIds: [7, 8], scroll: 0 });

    const measured = reducer(opened, { type: 'inspectOverlayScroll', delta: 0, maxScroll: 50 });
    const scrolled = reducer(measured, { type: 'inspectOverlayScroll', delta: 3 });
    expect(scrolled.inspectOverlay?.scroll).toBe(3);

    const clamped = reducer(scrolled, { type: 'inspectOverlayScroll', delta: -100 });
    expect(clamped.inspectOverlay?.scroll).toBe(0);

    const closed = reducer(scrolled, { type: 'inspectOverlayClose' });
    expect(closed.inspectOverlay).toBeNull();
  });
});

describe('inspect overlay render', () => {
  it('moves up immediately after repeated End presses', async () => {
    function Harness(): React.ReactElement {
      const [state, dispatch] = React.useReducer(
        reducer,
        createTestState({ inspectOverlay: { entryId: 7, scroll: 0 } }),
      );
      const onScrollLimit = React.useCallback(
        (maxScroll: number) => dispatch({ type: 'inspectOverlayScroll', delta: 0, maxScroll }),
        [],
      );
      return React.createElement(InspectOverlay, {
        title: 'read',
        body: Array.from({ length: 60 }, (_, i) => `row-${i + 100}`).join('\n'),
        scroll: state.inspectOverlay?.scroll ?? 0,
        termCols: 80,
        viewportRows: 24,
        onScroll: (delta) => dispatch({ type: 'inspectOverlayScroll', delta }),
        onScrollLimit,
        onClose: () => dispatch({ type: 'inspectOverlayClose' }),
      });
    }

    const view = render(React.createElement(Harness));
    try {
      expect(view.lastFrame()).toContain('row-100');
      view.stdin.write('\x1b[F'); // End
      await vi.waitFor(() => expect(view.lastFrame()).toContain('row-159'));
      view.stdin.write('\x1b[F');
      view.stdin.write('\x1b[B'); // Down
      view.stdin.write('\x1b[A'); // Up
      await vi.waitFor(() => {
        expect(view.lastFrame()).toContain('row-158');
        expect(view.lastFrame()).not.toContain('row-159');
      });
      view.stdin.write('\x1b[H'); // Home
      await vi.waitFor(() => expect(view.lastFrame()).toContain('row-100'));
    } finally {
      view.unmount();
    }
  });

  it('shows the tool title, full body, and title-bar controls', () => {
    const headerRef = { current: null as DOMElement | null };
    const view = render(
      React.createElement(InspectOverlay, {
        title: 'read',
        body: 'full file contents here',
        scroll: 0,
        termCols: 80,
        viewportRows: 24,
        onScroll: () => undefined,
        onClose: () => undefined,
        headerRef,
      }),
    );
    const frame = view.lastFrame() ?? '';
    expect(frame).toContain('read');
    expect(frame).toContain('full file contents here');
    expect(frame).toContain('[Copy] [Close]');
    const rows = frame.split('\n');
    const headerRow = rows.findIndex((row) => row.includes('[Copy]'));
    const copyCol = rows[headerRow]?.indexOf('[Copy]') ?? -1;
    const closeCol = rows[headerRow]?.indexOf('[Close]') ?? -1;
    expect(inspectOverlayHeaderActionAt(headerRef.current, copyCol + 1, headerRow + 1)).toBe(
      'copy',
    );
    expect(inspectOverlayHeaderActionAt(headerRef.current, closeCol + 1, headerRow + 1)).toBe(
      'close',
    );
    expect(inspectOverlayHeaderActionAt(headerRef.current, copyCol + 1, headerRow + 2)).toBeNull();
    view.rerender(
      React.createElement(InspectOverlay, {
        title: 'read',
        body: 'full file contents here',
        scroll: 0,
        termCols: 80,
        viewportRows: 24,
        onScroll: () => undefined,
        onClose: () => undefined,
        headerRef,
        copied: true,
      }),
    );
    const copiedRow = view.lastFrame()?.split('\n')[headerRow];
    expect(copiedRow?.indexOf('Copied')).toBe(copyCol);
    expect(copiedRow?.indexOf('[Close]')).toBe(closeCol);
    expect(inspectOverlayHeaderActionAt(headerRef.current, copyCol + 1, headerRow + 1)).toBe(
      'copy',
    );
    expect(inspectOverlayHeaderActionAt(headerRef.current, closeCol + 1, headerRow + 1)).toBe(
      'close',
    );
    view.unmount();
  });

  it('routes title-bar clicks to copy and close without dropping Esc support', () => {
    const state = createTestState({
      inspectOverlay: { entryId: 7, scroll: 0 },
    });
    const dispatch = vi.fn();
    const copyInspectOverlay = vi.fn();
    const route = (inspectPointerAction: 'copy' | 'close') =>
      routeModalOverlayKey(
        {
          state,
          enhanceCancelled: { current: false },
          enhanceController: { current: null },
          inspectPointerAction,
          dispatch,
          copyInspectOverlay,
        },
        '',
        {
          ...EMPTY_KEY,
          mouse: {
            kind: 'press',
            button: 'left',
            x: 1,
            y: 1,
            wheel: 0,
            shift: false,
            meta: false,
            ctrl: false,
            motion: false,
          },
        },
      );

    expect(route('copy')).toBe(true);
    expect(copyInspectOverlay).toHaveBeenCalledTimes(1);
    expect(route('close')).toBe(true);
    expect(dispatch).toHaveBeenCalledWith({ type: 'inspectOverlayClose' });

    routeModalOverlayKey(
      {
        state,
        enhanceCancelled: { current: false },
        enhanceController: { current: null },
        dispatch,
      },
      '',
      { ...EMPTY_KEY, escape: true },
    );
    expect(dispatch).toHaveBeenCalledWith({ type: 'inspectOverlayClose' });
  });
});

describe('inspect overlay scrollbar geometry', () => {
  it('covers the whole track when the wrapped body fits', () => {
    expect(scrollbarThumbGeometry(10, 16, 0)).toEqual({ thumbStart: 0, thumbLength: 16 });
  });

  it('sizes the thumb proportionally and travels to flush bottom at max scroll', () => {
    // 30 wrapped lines with 10 visible rows → thumb 1/3 of the track, 7 rows of travel.
    expect(scrollbarThumbGeometry(30, 10, 0)).toEqual({ thumbStart: 0, thumbLength: 3 });
    expect(scrollbarThumbGeometry(30, 10, 20)).toEqual({ thumbStart: 7, thumbLength: 3 });
    // Very long body keeps a one-row thumb that pins to the last track row.
    expect(scrollbarThumbGeometry(100, 10, 0)).toEqual({ thumbStart: 0, thumbLength: 1 });
    expect(scrollbarThumbGeometry(100, 10, 90)).toEqual({ thumbStart: 9, thumbLength: 1 });
  });

  it('clamps out-of-range offsets', () => {
    expect(scrollbarThumbGeometry(100, 10, -5).thumbStart).toBe(0);
    expect(scrollbarThumbGeometry(100, 10, 999)).toEqual({ thumbStart: 9, thumbLength: 1 });
  });

  it('renders a scrollbar gutter for overflowing content', () => {
    const view = render(
      React.createElement(InspectOverlay, {
        title: 'bash',
        body: Array.from({ length: 60 }, (_, i) => `line-${i}`).join('\n'),
        scroll: 0,
        termCols: 80,
        viewportRows: 24,
        onScroll: () => undefined,
        onClose: () => undefined,
      }),
    );
    const frame = view.lastFrame() ?? '';
    view.unmount();
    expect(frame).toContain('░'); // track glyph
    expect(frame).toContain('█'); // thumb at the top for scroll 0
  });
});
