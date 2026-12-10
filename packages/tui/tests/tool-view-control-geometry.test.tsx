import { render } from 'ink-testing-library';
import React from 'react';
import { describe, expect, it } from 'vitest';
import { ToolCard } from '../src/components/history/tool-card.js';
import { toolViewDeltaAt } from '../src/components/history/tool-card-geometry.js';
import { ToolGroup, type ToolGroupData } from '../src/components/history/tool-group.js';
import { Text } from '../src/ink.js';
import { stripAnsi } from '../src/terminal-width.js';

const UP = '▲';
const DOWN = '▼';

/**
 * The view-mode triangles are rendered by the card components and hit-tested
 * by the history controller. Verify the rendered and hit-tested columns
 * for both header shapes, so the two can never drift apart again.
 */
describe('tool view-mode control geometry', () => {
  const headerOf = (frame: string | undefined): string =>
    stripAnsi(frame ?? '')
      .split('\n')
      .find((line) => line.includes(UP)) ?? '';

  it('ToolCard renders the controls at the hit-tested columns', () => {
    const view = render(
      React.createElement(
        ToolCard,
        {
          glyph: 'X',
          color: 'blue',
          title: 'read',
          ok: true,
          termWidth: 80,
          hasBody: true,
          viewMode: 'normal' as const,
        },
        React.createElement(Text, null, 'result'),
      ),
    );
    const header = headerOf(view.lastFrame());
    view.unmount();
    expect(toolViewDeltaAt(header.indexOf(UP))).toBe(-1);
    expect(toolViewDeltaAt(header.indexOf(DOWN))).toBe(1);
  });

  it('a body-less ToolCard keeps the same control columns', () => {
    const view = render(
      React.createElement(ToolCard, {
        glyph: 'X',
        color: 'blue',
        title: 'read',
        ok: true,
        termWidth: 80,
        hasBody: false,
        viewMode: 'minimal' as const,
      }),
    );
    const header = headerOf(view.lastFrame());
    view.unmount();
    expect(toolViewDeltaAt(header.indexOf(UP))).toBe(-1);
    expect(toolViewDeltaAt(header.indexOf(DOWN))).toBe(1);
  });

  for (const viewMode of ['minimal', 'normal', 'full'] as const) {
    it(`ToolGroup (${viewMode}) renders the controls at the hit-tested columns`, () => {
      const data: ToolGroupData = {
        name: 'read',
        entries: [
          { id: 1, kind: 'tool', name: 'read', durationMs: 1, ok: true, output: 'a' },
          { id: 2, kind: 'tool', name: 'read', durationMs: 2, ok: true, output: 'b' },
        ],
        totalDurationMs: 3,
        okCount: 2,
        failCount: 0,
      };
      const view = render(React.createElement(ToolGroup, { data, termWidth: 80, viewMode }));
      const header = headerOf(view.lastFrame());
      view.unmount();
      expect(toolViewDeltaAt(header.indexOf(UP))).toBe(-1);
      expect(toolViewDeltaAt(header.indexOf(DOWN))).toBe(1);
    });
  }
});
