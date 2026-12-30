/**
 * Regression test: the /settings picker must never overflow a small
 * terminal (24 rows × 80 cols — the Ubuntu terminal default).
 *
 * Before the fix, VISIBLE_FIELDS forced 8 field rows. On an 80-col
 * terminal each field's detail text wrapped to 2 lines (16 field rows),
 * plus section headers and chrome exceeded 24 rows. Ink couldn't erase
 * the overflowing frame cleanly, stranding old rows in native scrollback
 * and producing the garbled/repeated "next steps" text block the user
 * reported.
 *
 * This test uses the real-TTY harness so yoga runs a real layout against
 * a 24×80 fake terminal — the captured frame is exactly what a user
 * would see.
 */

import React from 'react';
import { describe, expect, it } from 'vitest';
import type { SettingsPickerProps } from '../src/components/settings-picker.js';
import { SettingsPicker, settingsPickerJumpByName } from '../src/components/settings-picker.js';
import { SETTINGS_SEARCH_FIELDS } from '../src/components/settings-picker-jumps.js';
import type { SettingsPickerRowData } from '../src/components/settings-picker-row-list.js';
import { SETTINGS_SECTIONS } from '../src/components/settings-picker-sections.js';
import { DEFAULT_PANEL_POSITIONS, SETTINGS_PICKER_MAX_HEIGHT } from '../src/ui-contracts.js';
import { renderRealTty, settle } from './helpers/real-tty.js';

const ROWS = 24;
const COLS = 80;

function baseProps(over: Partial<SettingsPickerProps> = {}): SettingsPickerProps {
  return {
    field: 0,
    mode: 'off',
    delayMs: 0,
    titleAnimation: true,
    yolo: false,
    fleetChat: 'off',
    chime: false,
    confirmExit: true,
    nextPrediction: false,
    featureMcp: true,
    featurePlugins: true,
    featureMemory: true,
    featureSkills: true,
    featureModelsRegistry: true,
    featureToolCoach: true,
    tokenSavingTier: 'off',
    allowOutsideProjectRoot: true,
    contextAutoCompact: true,
    contextStrategy: 'hybrid',
    contextMode: 'balanced',
    maxConcurrent: 10,
    logLevel: 'info',
    auditLevel: 'standard',
    indexOnStart: true,
    multiDiffSummaryThreshold: 5,
    maxIterations: 500,
    autoProceedMaxIterations: 50,
    enhanceDelayMs: 60_000,
    enhanceEnabled: true,
    enhanceLanguage: 'original',
    thinkingWord: 'thinking',
    reasoningMode: 'auto',
    reasoningEffort: 'high',
    reasoningPreserve: false,
    cacheTtl: 'default',
    debugStream: false,
    statuslineMode: 'detailed',
    configScope: 'global',
    animationStyle: 'rainbow',
    breakerEnabled: false,
    breakerAutoKillResetMs: 60_000,
    showModelReasoning: true,
    showAgentSwarmPanel: 'bottom',
    showSageMemoryInject: false,
    sageMemoryInjectThreshold: 0.85,
    readSymbols: false,
    panelPositions: DEFAULT_PANEL_POSITIONS,
    filter: '',
    inputHeight: 3,
    ...over,
  } as SettingsPickerProps;
}

describe('settings picker overflow at 24×80', () => {
  it('frame never exceeds terminal rows when focused at top', async () => {
    const view = renderRealTty(React.createElement(SettingsPicker, baseProps({ field: 0 })), {
      columns: COLS,
      rows: ROWS,
    });
    await settle();
    const lines = view.lines();
    expect(lines.length).toBeLessThanOrEqual(ROWS);
    // Title must be visible — no clipping of the picker header.
    expect(view.lastFrame()).toContain('Settings');
    view.unmount();
  });

  it('frame never exceeds terminal rows when scrolled to the last field', async () => {
    const lastField = settingsPickerJumpByName('Agent swarm panel');
    expect(lastField).toBeDefined();
    const view = renderRealTty(
      React.createElement(SettingsPicker, baseProps({ field: lastField! })),
      { columns: COLS, rows: ROWS },
    );
    await settle();
    const lines = view.lines();
    expect(lines.length).toBeLessThanOrEqual(ROWS);
    // The last section header and focused field should be visible.
    expect(view.lastFrame()).toContain('Agent swarm panel');
    view.unmount();
  });

  it('does not duplicate the title or garble content across re-renders', async () => {
    // Simulate scrolling: focus moves from field 0 → mid → last → back.
    const view = renderRealTty(React.createElement(SettingsPicker, baseProps({ field: 0 })), {
      columns: COLS,
      rows: ROWS,
    });
    await settle();

    const midField = settingsPickerJumpByName('Max iterations');
    const lastField = settingsPickerJumpByName('Agent swarm panel');

    // Scroll to middle
    view.rerender(React.createElement(SettingsPicker, baseProps({ field: midField! })));
    await settle();
    expect(view.lines().length).toBeLessThanOrEqual(ROWS);

    // Scroll to end
    view.rerender(React.createElement(SettingsPicker, baseProps({ field: lastField! })));
    await settle();
    expect(view.lines().length).toBeLessThanOrEqual(ROWS);

    // Scroll back to top
    view.rerender(React.createElement(SettingsPicker, baseProps({ field: 0 })));
    await settle();
    const finalLines = view.lines();
    expect(finalLines.length).toBeLessThanOrEqual(ROWS);

    // Title appears exactly once (no duplication from stale frames).
    const titleCount = finalLines.filter((l) => l.includes('Settings')).length;
    expect(titleCount).toBe(1);

    view.unmount();
  });

  it('accounts for multi-line input height without overflow', async () => {
    // Input buffer grew to 5 rows — picker must shrink to fit.
    const view = renderRealTty(
      React.createElement(SettingsPicker, baseProps({ field: 0, inputHeight: 5 })),
      { columns: COLS, rows: ROWS },
    );
    await settle();
    const lines = view.lines();
    expect(lines.length).toBeLessThanOrEqual(ROWS);
    expect(view.lastFrame()).toContain('Settings');
    view.unmount();
  });

  it('never overflows at ultra-narrow terminal (60 cols × 24 rows)', async () => {
    // At 60 cols, detail text wraps to ~4 lines per field — the old
    // linesPerField=2 undercount caused overflow.
    const view = renderRealTty(React.createElement(SettingsPicker, baseProps({ field: 0 })), {
      columns: 60,
      rows: 24,
    });
    await settle();
    const lines = view.lines();
    expect(lines.length).toBeLessThanOrEqual(24);
    expect(view.lastFrame()).toContain('Settings');
    view.unmount();
  });

  it('full bottom-region composition fits at 24×80 with StatusBar', async () => {
    // Mirrors AppView's actual bottom-region layout: Input placeholder +
    // SettingsPicker + StatusBar(4 rows), all inside
    // the root cap (height=termRows, overflowY=hidden, flex-end).
    // This is the real integration test — if the pickerHeight budget
    // doesn't account for the status chrome, the root cap clips the
    // picker title here even though the standalone test passes.
    const { Box, Text } = await import('../src/ink.js');
    const inputRows = 3;
    const statusRows = 4; // StatusBar detailed-mode worst case
    const historyRows = ROWS - inputRows - statusRows - 8; // picker gets the rest

    function BottomRegionComposition() {
      return (
        <Box flexDirection="column" height={ROWS} overflowY="hidden" justifyContent="flex-end">
          <Box flexDirection="column" flexShrink={0}>
            {/* History viewport — shrinks to give the bottom region space */}
            <Box
              flexDirection="column"
              height={Math.max(0, historyRows)}
              overflowY="hidden"
              flexShrink={0}
            >
              <Text>{'history placeholder'}</Text>
            </Box>
            {/* Bottom region: Input + SettingsPicker + StatusBar */}
            <Box flexDirection="column" flexShrink={0}>
              {/* Input placeholder (same height as real Input) */}
              <Box flexDirection="column" height={inputRows} flexShrink={0}>
                {Array.from({ length: inputRows }, (_, i) => (
                  <Text key={i}>{`input-${i}`}</Text>
                ))}
              </Box>
              {/* SettingsPicker — the component under test */}
              <SettingsPicker
                {...baseProps({
                  field: 0,
                  inputHeight: inputRows,
                  statuslineMode: 'detailed',
                })}
              />
              {/* StatusBar placeholder (4 rows in detailed mode) */}
              <Box flexDirection="column" flexShrink={0}>
                {Array.from({ length: statusRows }, (_, i) => (
                  <Text key={i}>{`status-${i}`}</Text>
                ))}
              </Box>
            </Box>
          </Box>
        </Box>
      );
    }

    const view = renderRealTty(React.createElement(BottomRegionComposition), {
      columns: COLS,
      rows: ROWS,
    });
    await settle();
    const lines = view.lines();
    // The root cap guarantees no frame exceeds termRows.
    expect(lines.length).toBeLessThanOrEqual(ROWS);
    // The picker title must survive — it's the topmost element of the
    // picker and the first thing clipped if the budget is wrong.
    expect(view.lastFrame()).toContain('Settings');
    view.unmount();
  });
});

describe('settings picker fills its box (no blank area above the bottom border)', () => {
  // Count blank rows between the last content line and the round border's
  // bottom edge (╰). The old worst-case VISIBLE_FIELDS budget
  // (linesPerField + 1 per field) under-filled the box by 8–12 rows on a
  // 40-row terminal; the exact-fit window leaves at most 1–2.
  function blankRowsAboveBorder(lines: string[]): number {
    let borderIdx = -1;
    for (let i = lines.length - 1; i >= 0; i--) {
      if ((lines[i] ?? '').includes('╰')) {
        borderIdx = i;
        break;
      }
    }
    if (borderIdx < 0) return Number.POSITIVE_INFINITY;
    for (let i = borderIdx - 1; i >= 0; i--) {
      const line = lines[i] ?? '';
      // A visually blank row inside the picker still contains its vertical
      // border glyphs. Count only text between those borders.
      const left = line.indexOf('│');
      const right = line.lastIndexOf('│');
      const content = left >= 0 && right > left ? line.slice(left + 1, right) : line;
      if (content.trim().length > 0) return borderIdx - i - 1;
    }
    return borderIdx;
  }

  it('keeps one box height across short and long sections at 40×80', async () => {
    const heights: number[] = [];
    // Autonomy (2 fields), Fleet (1), Panels (13) and the last field.
    for (const field of [0, 30, 46, 69]) {
      const view = renderRealTty(
        React.createElement(SettingsPicker, baseProps({ field, statuslineMode: 'minimum' })),
        { columns: 80, rows: 40 },
      );
      await settle();
      const lines = view.lines();
      heights.push(lines.length);
      expect(blankRowsAboveBorder(lines)).toBe(0);
      view.unmount();
    }
    expect(new Set(heights)).toEqual(new Set([SETTINGS_PICKER_MAX_HEIGHT]));
  });

  it('fills a short section with its neighbours instead of shrinking', async () => {
    const view = renderRealTty(
      React.createElement(SettingsPicker, baseProps({ field: 0, statuslineMode: 'minimum' })),
      { columns: 80, rows: 40 },
    );
    await settle();
    const frame = view.lastFrame() ?? '';
    expect(frame).toContain('Settings / Autonomy');
    expect(frame).toContain('Auto-proceed delay');
    // The next group is visible under its own header, not a blank box.
    expect(frame).toMatch(/── UX ─/);
    expect(frame).toContain('YOLO mode');
    view.unmount();
  });

  it('keeps the search box at the browse height for a narrow match', async () => {
    const view = renderRealTty(
      React.createElement(
        SettingsPicker,
        baseProps({ filter: 'yolo', field: 3, statuslineMode: 'minimum' }),
      ),
      { columns: 80, rows: 40 },
    );
    await settle();
    const lines = view.lines();
    expect(lines).toHaveLength(SETTINGS_PICKER_MAX_HEIGHT);
    expect(view.lastFrame()).toContain('YOLO mode');
    expect(lines.at(-2)).toContain('Persisted to');
    view.unmount();
  });

  it('tags each flat search match with its section at the right edge', async () => {
    const view = renderRealTty(
      React.createElement(
        SettingsPicker,
        baseProps({ filter: 'yolo', field: 3, statuslineMode: 'minimum' }),
      ),
      { columns: 80, rows: 40 },
    );
    await settle();
    const lines = view.lines();
    expect(lines.find((line) => line.includes('YOLO mode'))).toMatch(/‹ off ›\s+UX │$/);
    expect(lines.find((line) => line.includes('Show model reasoning'))).toMatch(/Display │$/);
    view.unmount();
  });

  it('shows the Panels section within the cap at 40×120', async () => {
    const view = renderRealTty(
      React.createElement(SettingsPicker, baseProps({ field: 46, statuslineMode: 'minimum' })),
      { columns: 120, rows: 40 },
    );
    await settle();
    const lines = view.lines();
    expect(lines.length).toBeLessThanOrEqual(SETTINGS_PICKER_MAX_HEIGHT);
    expect(blankRowsAboveBorder(lines)).toBe(0);
    expect(view.lastFrame()).toContain('Settings / Panels');
    expect(view.lastFrame()).not.toContain('WrongProxy URL');
    view.unmount();
  });

  it('keeps the focused field visible when scrolled into a mid-list section (40×80)', async () => {
    const view = renderRealTty(
      React.createElement(SettingsPicker, baseProps({ field: 20, statuslineMode: 'minimum' })),
      { columns: 80, rows: 40 },
    );
    await settle();
    const lines = view.lines();
    expect(lines.length).toBeLessThanOrEqual(40);
    // No overflow AND the list still fills the box when the window is
    // centered mid-list (windowStart > 0, so scroll-above also renders).
    expect(blankRowsAboveBorder(lines)).toBeLessThanOrEqual(2);
    expect(view.lastFrame()).toContain('Index on session start');
    view.unmount();
  });

  it('leaves the detailed statusline its row budget in a long section', async () => {
    const minimum = renderRealTty(
      React.createElement(
        SettingsPicker,
        baseProps({ field: 49, inputHeight: 8, statuslineMode: 'minimum' }),
      ),
      { columns: 80, rows: 24 },
    );
    await settle();
    const minimumLines = minimum.lines();
    minimum.unmount();

    const noColor = renderRealTty(
      React.createElement(
        SettingsPicker,
        baseProps({ field: 49, inputHeight: 8, statuslineMode: 'no-color' }),
      ),
      { columns: 80, rows: 24 },
    );
    await settle();
    const noColorLines = noColor.lines();
    noColor.unmount();

    const detailed = renderRealTty(
      React.createElement(
        SettingsPicker,
        baseProps({ field: 49, inputHeight: 8, statuslineMode: 'detailed' }),
      ),
      { columns: 80, rows: 24 },
    );
    await settle();
    const detailedLines = detailed.lines();
    detailed.unmount();

    expect(noColorLines.length).toBe(detailedLines.length);
    expect(minimumLines.length).toBeLessThanOrEqual(15);
    expect(detailedLines.length).toBeLessThanOrEqual(12);
    expect(detailedLines.length).toBeLessThan(minimumLines.length);
    expect(blankRowsAboveBorder(detailedLines)).toBe(0);
  });
});

describe('settings picker section and field mapping', () => {
  it('preserves every field index and its section boundary in the production layout', async () => {
    let layout:
      | { rows: readonly SettingsPickerRowData[]; fieldRowIndex: readonly number[] }
      | undefined;
    const view = renderRealTty(
      React.createElement(
        SettingsPicker,
        baseProps({
          onLayoutComputed: (computed) => {
            layout = computed;
          },
        }),
      ),
      { columns: 80, rows: 40 },
    );
    await settle();
    view.unmount();

    expect(layout).toBeDefined();
    if (!layout) throw new Error('SettingsPicker did not publish its production layout');
    const { rows, fieldRowIndex } = layout;

    const sections: Array<{ start: number; title: string }> = [];
    let fieldCount = 0;
    for (let rowIdx = 0; rowIdx < rows.length; rowIdx++) {
      const row = rows[rowIdx];
      if (row?.section) {
        sections.push({ start: fieldCount, title: row.section });
      } else {
        expect(fieldRowIndex[fieldCount]).toBe(rowIdx);
        fieldCount++;
      }
    }
    expect(fieldCount).toBe(fieldRowIndex.length);
    expect(sections).toEqual(SETTINGS_SECTIONS);
    expect(SETTINGS_SEARCH_FIELDS.map(({ label }) => label.toLowerCase())).toEqual(
      fieldRowIndex.map((rowIndex) => rows[rowIndex]?.label?.toLowerCase()),
    );
  });
});

describe('settings picker single-line layout', () => {
  it('keeps a long Unicode editor value on the selected row in a tall pane', async () => {
    const field = settingsPickerJumpByName('WrongProxy URL');
    if (field === undefined) throw new Error('Missing WrongProxy URL setting');
    const view = renderRealTty(
      <SettingsPicker
        {...baseProps({
          field,
          wrongProxyUrlEditing: true,
          wrongProxyUrlDraft: `https://${'界'.repeat(75)}/live-tail`,
          columns: 60,
        })}
      />,
      { columns: 60, rows: 60 },
    );
    try {
      await settle();
      const lines = view.lines();
      expect(lines.find((line) => line.includes('›'))).toMatch(/WrongProxy URL.*live-tail▏/);
      expect(lines.find((line) => line.includes('type a URL'))).not.toContain('WrongProxy URL');
      expect(lines.at(-1)).toContain('╯');
    } finally {
      view.unmount();
    }
  });

  it('uses a bounded window for a broad search on a tall terminal', async () => {
    const view = renderRealTty(<SettingsPicker {...baseProps({ filter: '/a', maxRows: 100 })} />, {
      columns: 80,
      rows: 100,
    });
    try {
      await settle();
      expect(view.lines()).toHaveLength(20);
      expect(view.lastFrame()).toContain('›');
      expect(view.lastFrame()).toContain('Persisted to');
      expect(view.lines().at(-1)).toContain('╯');
    } finally {
      view.unmount();
    }
  });
});

describe('settings picker measured short viewport', () => {
  it.each([0, 20, 60])(
    'keeps field %i, title and close hint within an eight-row allocation',
    async (field) => {
      const view = renderRealTty(
        <SettingsPicker {...baseProps({ field })} {...{ maxRows: 8, columns: 52 }} />,
        { columns: 52, rows: 16 },
      );
      try {
        await settle();
        expect(view.lastFrame()).toContain('Settings');
        expect(view.lastFrame()).toContain('Esc');
        expect(view.lastFrame()).toContain('›');
        expect(view.lines().length).toBeLessThanOrEqual(8);
      } finally {
        view.unmount();
      }
    },
  );
});
