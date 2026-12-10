import { render } from 'ink-testing-library';
import { describe, expect, it } from 'vitest';
import { Scrollbar } from '../src/components/history/scrollbar-rail.js';
import { SidebarScrollbar } from '../src/components/sidebar-scrollbar.js';
import { stripAnsi } from '../src/terminal-width.js';
import { glyphs } from '../src/ui-glyphs.js';

describe.each([
  [
    'sidebar',
    (rows: number, offset: number, overflow: number) => (
      <SidebarScrollbar viewportRows={rows} offset={offset} maxScroll={overflow} />
    ),
  ],
  [
    'chat',
    (rows: number, offset: number, overflow: number) => (
      <Scrollbar rows={rows} offset={overflow - offset} total={rows + overflow} markedRow={-1} />
    ),
  ],
] as const)('%s scroll rail', (name, rail) => {
  it('draws nothing when the content fits', () => {
    const view = render(rail(6, 0, 0));
    try {
      expect(stripAnsi(view.lastFrame() ?? '').trim()).toBe('');
    } finally {
      view.unmount();
    }
  });

  it.each([0, 6, 12])('draws the slim thumb and track at offset %i', (offset) => {
    const view = render(rail(6, offset, 12));
    try {
      const rows = stripAnsi(view.lastFrame() ?? '')
        .split('\n')
        .map((row) => row.trim());
      const thumb = glyphs.railMid;
      const dot = glyphs.dividerDot;
      const expected =
        offset === 0
          ? [thumb, thumb, '', '', '', dot]
          : offset === 6
            ? [dot, '', thumb, thumb, '', dot]
            : [dot, '', '', '', thumb, thumb];
      expect(rows).toEqual(name === 'chat' ? expected.map((cell) => cell || dot) : expected);
    } finally {
      view.unmount();
    }
  });

  it('shows just the thumb in a single overflowing row', () => {
    const view = render(rail(1, 5, 5));
    try {
      expect(stripAnsi(view.lastFrame() ?? '').trim()).toBe(glyphs.railMid);
    } finally {
      view.unmount();
    }
  });

  it('draws nothing in a zero-row viewport', () => {
    const view = render(rail(0, 0, 5));
    try {
      expect(stripAnsi(view.lastFrame() ?? '').trim()).toBe('');
    } finally {
      view.unmount();
    }
  });
});
