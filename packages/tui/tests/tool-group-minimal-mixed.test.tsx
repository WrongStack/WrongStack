import { render } from 'ink-testing-library';
import React from 'react';
import { describe, expect, it } from 'vitest';
import {
  groupEntries,
  ToolGroup,
  type ToolGroupData,
} from '../src/components/history/tool-group.js';
import { displayWidth } from '../src/terminal-width.js';
import type { ToolResultViewMode } from '../src/tool-result-view-mode.js';

const sageInjected = [
  '--- SAGE: related project knowledge (Memory Injector) ---',
  '- [fact] <memory id="mem-1">remembered fact</memory>',
].join('\n');

function tool(id: number, name: string, ok = true) {
  return { id, kind: 'tool' as const, name, durationMs: 1, ok, input: { path: `f${id}` } };
}

describe('minimal-mode mixed tool grouping', () => {
  it('groups consecutive eligible tools of different names in minimal mode', () => {
    const groups = groupEntries(
      [tool(1, 'read'), tool(2, 'bash'), tool(3, 'grep')],
      () => 'minimal',
    );
    expect(groups).toHaveLength(1);
    expect(groups[0]).toMatchObject({
      type: 'tool-group',
      data: { name: 'tools', entries: [{ id: 1 }, { id: 2 }, { id: 3 }] },
    });
  });

  it('keeps normal mode limited to same-tool runs', () => {
    const groups = groupEntries(
      [tool(1, 'read'), tool(2, 'bash'), tool(3, 'bash')],
      () => 'normal',
    );
    expect(groups).toHaveLength(2);
    expect(groups[0]).toMatchObject({ type: 'single', entry: { id: 1 } });
    expect(groups[1]).toMatchObject({
      type: 'tool-group',
      data: { name: 'bash', entries: [{ id: 2 }, { id: 3 }] },
    });
  });

  it('keeps full mode entirely individual', () => {
    const groups = groupEntries([tool(1, 'bash'), tool(2, 'bash')], () => 'full');
    expect(groups).toHaveLength(2);
    expect(groups.every((g) => g.type === 'single')).toBe(true);
  });

  it('excludes structured-diff tools and SAGE-injected entries from minimal groups', () => {
    const groups = groupEntries(
      [
        tool(1, 'read'),
        tool(2, 'edit'),
        { ...tool(3, 'bash'), output: `out\n\n${sageInjected}` },
        tool(4, 'grep'),
      ],
      () => 'minimal',
    );
    // `edit` and the SAGE entry split the run, so `read` and `grep` are
    // isolated (flushed as singles) rather than grouped.
    expect(groups).toHaveLength(4);
    expect(groups.map((g) => (g.type === 'single' ? g.entry.id : g.data.entries[0]?.id))).toEqual([
      1, 2, 3, 4,
    ]);
    expect(groups.every((g) => g.type === 'single')).toBe(true);
  });

  it('splits runs at mode boundaries', () => {
    const overrides = new Map<number, ToolResultViewMode>([[2, 'full']]);
    const groups = groupEntries(
      [tool(1, 'read'), tool(2, 'bash'), tool(3, 'grep'), tool(4, 'grep')],
      (id) => overrides.get(id) ?? 'minimal',
    );
    expect(groups).toHaveLength(3);
    expect(groups[0]).toMatchObject({ type: 'single', entry: { id: 1 } });
    expect(groups[1]).toMatchObject({ type: 'single', entry: { id: 2 } });
    expect(groups[2]).toMatchObject({
      type: 'tool-group',
      data: { name: 'grep', entries: [{ id: 3 }, { id: 4 }] },
    });
  });

  it('bounds minimal mixed groups at the group ceiling', () => {
    const entries = Array.from({ length: 26 }, (_, i) => tool(i + 1, i % 2 ? 'bash' : 'read'));
    const groups = groupEntries(entries, () => 'minimal');
    expect(groups.filter((g) => g.type === 'tool-group').length * 12).toBeGreaterThanOrEqual(26);
    for (const g of groups) {
      if (g.type === 'tool-group') expect(g.data.entries.length).toBeLessThanOrEqual(12);
    }
  });

  it('renders the minimal mixed header borderless with fail tally and lead columns intact', () => {
    const data: ToolGroupData = {
      name: 'tools',
      totalDurationMs: 5,
      okCount: 2,
      failCount: 1,
      entries: [tool(1, 'read'), tool(2, 'bash', false), tool(3, 'grep')],
    };
    const { lastFrame, unmount } = render(
      React.createElement(ToolGroup, { data, termWidth: 80, viewMode: 'minimal' }),
    );
    const frame = lastFrame() ?? '';
    unmount();
    const lines = frame.split('\n').filter((line) => line.trim().length > 0);
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatch(/tools +3 calls/u);
    expect(lines[0]).toContain('bash · 1 failed');
    expect(lines[0]).toContain('read · bash · grep');
    // Shared three-space card lead: triangles sit at the hit-test columns.
    expect(lines[0]?.startsWith(' ⌕ ▲  ▼')).toBe(true);
    expect(frame).not.toContain('╭');
    expect(frame).not.toContain('╰');
  });
});

it.each([32, 40, 52, 80])(
  'identifies a failed tool without adding a row at %i cells',
  (termWidth) => {
    const entries = [tool(1, 'read'), tool(2, 'bash', false), tool(3, 'grep')];
    const group = groupEntries(entries, () => 'minimal')[0];
    if (group?.type !== 'tool-group') throw new Error('expected group');
    const view = render(<ToolGroup data={group.data} termWidth={termWidth} viewMode="minimal" />);
    const line = view.lastFrame() ?? '';
    view.unmount();
    expect(line).not.toContain('\n');
    expect(displayWidth(line)).toBeLessThanOrEqual(termWidth - 2);
    expect(line).toContain('bash');
    expect(line).toContain('failed');
    expect(line).toMatch(/1\/3 failed|3 calls/u);
    expect(line).not.toContain('…');
  },
);
