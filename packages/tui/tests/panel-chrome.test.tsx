import { render } from 'ink-testing-library';
import { describe, expect, it } from 'vitest';
import { PanelHint, PanelTitle, panelFocus } from '../src/components/panel-chrome.js';
import { SidebarStatRow } from '../src/components/sidebar-panel-frame.js';
import { SkillPicker } from '../src/components/skill-picker.js';
import { Box } from '../src/ink.js';
import { displayWidth } from '../src/terminal-width.js';
import { theme } from '../src/theme.js';

describe('shared panel presentation', () => {
  it.each([18, 36, 80])('fits the title, position and shortcuts into %i cells', (width) => {
    const view = render(
      <Box width={width} flexDirection="column">
        <PanelTitle selected={8} total={123}>
          Project 資料 and other files
        </PanelTitle>
        <PanelHint width={width}>↑↓ navigate · Enter select · Esc cancel</PanelHint>
      </Box>,
    );
    const rows = view.lastFrame()?.split('\n') ?? [];
    view.unmount();
    expect(rows).toHaveLength(2);
    expect(rows[0]).toContain('9/123');
    expect(rows[1]).toContain('Enter');
    expect(rows[1]).toContain('Esc');
    for (const row of rows) expect(displayWidth(row)).toBeLessThanOrEqual(width);
  });

  it('distinguishes focus without requiring background colors', () => {
    const previous = theme.supportsBackground;
    try {
      theme.supportsBackground = false;
      expect(panelFocus(true)).toEqual({ inverse: true });
      expect(panelFocus(false)).toEqual({});
      theme.supportsBackground = true;
      expect(panelFocus(true)).toHaveProperty('backgroundColor');
    } finally {
      theme.supportsBackground = previous;
    }
  });

  it('aligns skill descriptions after full-width names', () => {
    const entries = ['資料', 'docs'].map((name) => ({
      name,
      source: 'project' as const,
      trigger: 'Find docs',
      scope: [],
      path: name,
    }));
    const view = render(
      <Box width={40}>
        <SkillPicker columns={40} entries={entries} selected={0} />
      </Box>,
    );
    const rows =
      view
        .lastFrame()
        ?.split('\n')
        .filter((row) => row.includes('Find docs')) ?? [];
    view.unmount();
    expect(rows).toHaveLength(2);
    expect(rows[0]).toMatch(/資料 +Find docs/);
    const starts = rows.map((row) => displayWidth(row.split('Find docs')[0] ?? ''));
    expect(starts[0]).toBe(starts[1]);
  });

  it('keeps the metric visible when its label is long', () => {
    const view = render(
      <SidebarStatRow innerWidth={14} color="green" label="Context remaining" value="81%" />,
    );
    const frame = view.lastFrame() ?? '';
    view.unmount();
    expect(frame).toMatch(/81%$/);
    expect(displayWidth(frame)).toBeLessThanOrEqual(14);
  });
});
