import { createRef } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { LIVE_TOOL_INSPECT_ID } from '../src/components/history/tool-card-geometry.js';
import { groupEntries, renderGroupId } from '../src/components/history/tool-group.js';
import type { HistoryEntry } from '../src/components/history.js';
import {
  type HistoryScrollController,
  ScrollableHistory,
} from '../src/components/scrollable-history.js';
import { SCROLLBAR_HIT_WIDTH } from '../src/hit-test.js';
import { LayoutStore } from '../src/layout-store.js';
import { glyphs } from '../src/ui-glyphs.js';
import { cleanFrame, renderRealTty, settle } from './helpers/real-tty.js';

function toolHeavyEntries(turns: number): HistoryEntry[] {
  const entries: HistoryEntry[] = [];
  let id = 1;
  for (let index = 0; index < turns; index++) {
    const marker = String(index + 1).padStart(3, '0');
    entries.push({
      id: id++,
      kind: 'assistant',
      text:
        `H${marker} ${'width-sensitive prose '.repeat(5)}\n\n` + `${'second paragraph '.repeat(6)}`,
    });
    entries.push({
      id: id++,
      kind: 'tool',
      name: index % 2 === 0 ? 'codebase-search' : 'shell',
      input: {
        query: `T${marker} ${'history width boundary '.repeat(4)}`,
      },
      output: `T${marker}\n${Array.from(
        { length: 5 },
        (_, line) => `output ${line} ${'x'.repeat(70)}`,
      ).join('\n')}`,
      ok: true,
      durationMs: index,
    });
    if (index % 3 === 0) {
      // Consecutive same-name calls exercise the compact tool-group path.
      entries.push({
        id: id++,
        kind: 'tool',
        name: 'codebase-search',
        input: {
          query: `T${marker}-group ${'second grouped call '.repeat(4)}`,
        },
        output: `T${marker}-group output`,
        ok: true,
        durationMs: index + 1,
      });
    }
  }
  return entries;
}

function maxHistoryBlankRun(frame: string, viewportRows: number): number {
  let run = 0;
  let max = 0;
  for (const line of cleanFrame(frame).split('\n').slice(0, viewportRows)) {
    // Ignore the rail when checking for empty chat rows.
    const history = line.slice(0, -SCROLLBAR_HIT_WIDTH);
    if (history.trim().length === 0) {
      run++;
      max = Math.max(max, run);
    } else {
      run = 0;
    }
  }
  return max;
}

function visibleAssistantMarkers(frame: string): number[] {
  return [...cleanFrame(frame).matchAll(/H(\d{3})/g)].map((match) => Number(match[1]));
}

describe('virtual scroll history controls', () => {
  it('keeps actions inline and preserves the width used by estimates and measurements', async () => {
    const columns = 84;
    const viewportRows = 36;
    const entries = toolHeavyEntries(30);
    const groups = groupEntries(entries);
    expect(groups.some((group) => group.type === 'tool-group')).toBe(true);
    const layoutStore = new LayoutStore({
      sessionDataDir: undefined,
      ephemeral: true,
    });
    const controllerRef = createRef<HistoryScrollController>();
    const tty = renderRealTty(
      <ScrollableHistory
        entries={entries}
        toolStream={null}
        viewportRows={viewportRows}
        controllerRef={controllerRef}
        layoutStore={layoutStore}
      />,
      { columns, rows: viewportRows + 4 },
    );

    await settle(350);

    const expectedLayoutWidth = columns - SCROLLBAR_HIT_WIDTH;
    expect(layoutStore.termWidth).toBe(expectedLayoutWidth);
    let measuredGroups = 0;
    for (const group of groups) {
      const layout = layoutStore.get(renderGroupId(group));
      expect(layout?.termWidth).toBe(expectedLayoutWidth);
      if (layout?.kind === 'measured') measuredGroups++;
    }
    // True virtualization measures only the mounted window. The old global
    // calibration pass mounted the entire transcript once and made this test
    // pass at the cost of a giant first-frame layout.
    expect(measuredGroups).toBeGreaterThan(0);
    expect(measuredGroups).toBeLessThan(groups.length);
    expect(tty.lastFrame()).not.toContain('❏');
    const lines = tty.lines();
    const inspectRow = lines.findIndex((line) => /^ ⌕\s+▲\s+▼/u.test(line));
    expect(inspectRow).toBeGreaterThanOrEqual(0);
    const rail = lines[inspectRow]?.slice(expectedLayoutWidth);
    expect(rail?.slice(0, -1)).toBe('  ');
    expect([glyphs.railMid, glyphs.dividerDot]).toContain(rail?.at(-1));
    expect(controllerRef.current?.inspectAtViewportCell(inspectRow, 1)).not.toBeNull();
    expect(controllerRef.current?.inspectAtViewportCell(inspectRow, columns - 2)).toBeNull();
    tty.unmount();
  });

  it('keeps grouped and live tool controls aligned in a narrow, bottom-pinned viewport', async () => {
    const columns = 48;
    const viewportRows = 20;
    const controllerRef = createRef<HistoryScrollController>();
    const onToolResultViewChange = vi.fn();
    const tty = renderRealTty(
      <ScrollableHistory
        entries={[
          { id: 1, kind: 'tool', name: 'read', output: 'first', ok: true, durationMs: 1 },
          { id: 2, kind: 'tool', name: 'read', output: 'second', ok: true, durationMs: 2 },
        ]}
        toolStream={{
          toolUseId: 'live-shell',
          name: 'shell',
          text: 'partial output',
          startedAt: Date.now(),
        }}
        viewportRows={viewportRows}
        markedEntryId={2}
        controllerRef={controllerRef}
        onToolResultViewChange={onToolResultViewChange}
      />,
      { columns, rows: viewportRows + 4 },
    );
    try {
      await vi.waitFor(() => {
        expect(tty.lastFrame()).toContain('partial output');
        expect(controllerRef.current).not.toBeNull();
      });
      const lines = tty.lines();
      const groupRow = lines.findIndex((line) => /^ ⌕ ▲ {2}▼.*2 calls/u.test(line));
      const liveRow = lines.findIndex((line) => /^ ⌕ .*shell/u.test(line));
      const controller = controllerRef.current;
      expect(groupRow).toBeGreaterThanOrEqual(0);
      expect(liveRow).toBeGreaterThan(groupRow);
      expect(lines[groupRow]?.[columns - 2]).toBe('◀');
      expect(controller?.inspectAtViewportCell(groupRow, 1)).toEqual({
        entryId: 1,
        entryIds: [1, 2],
      });
      expect(controller?.inspectAtViewportCell(groupRow + 1, 1)).toBeNull();
      expect(controller?.inspectAtViewportCell(Number.NaN, 1)).toBeNull();
      expect(controller?.inspectAtViewportCell(liveRow, 1)).toEqual({
        entryId: LIVE_TOOL_INSPECT_ID,
      });
      expect(controller?.activateToolViewControlAt(groupRow, 6)).toBe(true);
      expect(onToolResultViewChange).toHaveBeenCalledWith([1, 2], 'full');
    } finally {
      tty.unmount();
    }
  });

  it('keeps tool-heavy wheel frames filled and marker order monotonic', async () => {
    const columns = 84;
    const viewportRows = 42;
    const entries = toolHeavyEntries(80);
    const controllerRef = createRef<HistoryScrollController>();
    const tty = renderRealTty(
      <ScrollableHistory
        entries={entries}
        toolStream={null}
        viewportRows={viewportRows}
        controllerRef={controllerRef}
      />,
      { columns, rows: viewportRows + 4 },
    );

    await settle(350);
    controllerRef.current?.scrollToTop();
    await settle(150);

    let previousFirstMarker = 0;
    for (let step = 0; step < 45 && controllerRef.current?.isScrolled(); step++) {
      const frameStart = tty.stdout.frames.length;
      controllerRef.current?.scrollBy(-4);
      await settle(20);

      for (const frame of tty.stdout.frames.slice(frameStart)) {
        expect(
          maxHistoryBlankRun(frame, viewportRows),
          `wheel step ${step + 1} emitted an empty history band`,
        ).toBeLessThanOrEqual(2);
      }

      const markers = visibleAssistantMarkers(tty.stdout.frames.at(-1) ?? '');
      expect(markers.length, `wheel step ${step + 1} lost all history markers`).toBeGreaterThan(0);
      expect(markers).toEqual([...markers].sort((left, right) => left - right));
      const firstMarker = markers[0] ?? previousFirstMarker;
      expect(
        firstMarker,
        `wheel step ${step + 1} jumped back to unrelated older content`,
      ).toBeGreaterThanOrEqual(previousFirstMarker);
      previousFirstMarker = firstMarker;
    }

    expect(previousFirstMarker).toBeGreaterThan(0);
    tty.unmount();
  }, 30_000);

  it('maps scrollbar track positions monotonically to the matching content region', async () => {
    const columns = 84;
    const viewportRows = 42;
    const entries = toolHeavyEntries(80);
    const controllerRef = createRef<HistoryScrollController>();
    const tty = renderRealTty(
      <ScrollableHistory
        entries={entries}
        toolStream={null}
        viewportRows={viewportRows}
        controllerRef={controllerRef}
      />,
      { columns, rows: viewportRows + 4 },
    );

    await settle(350);
    const firstMarkers: number[] = [];
    for (const cell of [
      0,
      Math.floor(viewportRows * 0.25),
      Math.floor(viewportRows * 0.5),
      Math.floor(viewportRows * 0.75),
      viewportRows - 1,
    ]) {
      const frameStart = tty.stdout.frames.length;
      controllerRef.current?.scrollToTrackCell(cell);
      await settle(120);
      for (const frame of tty.stdout.frames.slice(frameStart)) {
        expect(maxHistoryBlankRun(frame, viewportRows)).toBeLessThanOrEqual(2);
      }
      const marker = visibleAssistantMarkers(tty.stdout.frames.at(-1) ?? '')[0];
      expect(marker, `track cell ${cell} lost the target content region`).toBeDefined();
      firstMarkers.push(marker ?? 0);
    }

    expect(firstMarkers).toEqual([...firstMarkers].sort((left, right) => left - right));
    expect(firstMarkers[0]).toBeLessThanOrEqual(3);
    expect(firstMarkers.at(-1)).toBeGreaterThanOrEqual(70);
    tty.unmount();
  }, 30_000);
});
