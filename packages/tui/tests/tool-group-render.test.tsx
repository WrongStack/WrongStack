import { render } from 'ink-testing-library';
import React from 'react';
import { describe, expect, it } from 'vitest';
import { ToolCard } from '../src/components/history/tool-card.js';
import {
  estimateRenderGroupRows,
  groupEntries,
  ToolGroup,
  type ToolGroupData,
} from '../src/components/history/tool-group.js';
import { extractSageBlock } from '../src/components/history/utils.js';
import { Text } from '../src/ink.js';
import { displayWidth } from '../src/terminal-width.js';
import { theme } from '../src/theme.js';

const injectedMemory = [
  '--- SAGE: related project knowledge (Memory Injector) ---',
  '- [fact] <memory id="mem-1">remembered fact</memory>',
].join('\n');

describe('SAGE output separation and grouping', () => {
  it('leaves ordinary SAGE-like output untouched', () => {
    const output = [
      'command output',
      '--- SAGE: example from a fixture',
      'still ordinary output',
    ].join('\n');
    expect(extractSageBlock(output)).toEqual({ cleanOutput: output, sageLines: [] });
  });

  it('extracts a complete terminal injector suffix', () => {
    expect(extractSageBlock(`command output\n\n${injectedMemory}`)).toEqual({
      cleanOutput: 'command output',
      sageLines: injectedMemory.split('\n'),
    });
  });

  it('splits compact groups around an entry with injected memory', () => {
    const groups = groupEntries([
      { id: 1, kind: 'tool', name: 'read', durationMs: 1, ok: true, output: 'first' },
      { id: 2, kind: 'tool', name: 'read', durationMs: 1, ok: true, output: 'second' },
      {
        id: 3,
        kind: 'tool',
        name: 'read',
        durationMs: 1,
        ok: true,
        output: `third\n\n${injectedMemory}`,
      },
    ]);
    expect(groups).toHaveLength(2);
    expect(groups[0]).toMatchObject({
      type: 'tool-group',
      data: { entries: [{ id: 1 }, { id: 2 }] },
    });
    expect(groups[1]).toMatchObject({ type: 'single', entry: { id: 3 } });
  });

  it('includes the independent memory panel in virtual row estimates', () => {
    const base = estimateRenderGroupRows(
      {
        type: 'single',
        entry: {
          id: 1,
          kind: 'tool',
          name: 'write',
          durationMs: 1,
          ok: true,
          resultRenderMode: 'simple',
        },
      },
      80,
    );
    const injected = estimateRenderGroupRows(
      {
        type: 'single',
        entry: {
          id: 2,
          kind: 'tool',
          name: 'write',
          durationMs: 1,
          ok: true,
          resultRenderMode: 'simple',
          output: injectedMemory,
        },
      },
      80,
    );
    expect(injected).toBeGreaterThan(base);
  });

  it('accounts for wrapped memory content at narrow terminal widths', () => {
    const output = [
      '--- SAGE: related project knowledge (Memory Injector) ---',
      `- [fact] <memory id="mem-1">${'x'.repeat(160)}</memory>`,
    ].join('\n');
    const narrow = estimateRenderGroupRows(
      {
        type: 'single',
        entry: {
          id: 1,
          kind: 'tool',
          name: 'write',
          durationMs: 1,
          ok: true,
          resultRenderMode: 'simple',
          output,
        },
      },
      32,
    );
    const wide = estimateRenderGroupRows(
      {
        type: 'single',
        entry: {
          id: 1,
          kind: 'tool',
          name: 'write',
          durationMs: 1,
          ok: true,
          resultRenderMode: 'simple',
          output,
        },
      },
      120,
    );
    expect(narrow).toBeGreaterThan(wide);
  });

  // ── Regression: trailing blank/whitespace tolerance ──

  it('strips SAGE block followed by a trailing newline', () => {
    const output = `command output\n\n${injectedMemory}\n`;
    const result = extractSageBlock(output);
    expect(result.sageLines.length).toBe(2);
    expect(result.cleanOutput).toBe('command output');
  });

  it('strips SAGE block followed by trailing blank lines', () => {
    const output = `command output\n\n${injectedMemory}\n\n`;
    const result = extractSageBlock(output);
    expect(result.sageLines.length).toBe(2);
    expect(result.cleanOutput).toBe('command output');
  });

  it('strips SAGE block followed by trailing whitespace-only line', () => {
    const output = `command output\n\n${injectedMemory}\n   `;
    const result = extractSageBlock(output);
    expect(result.sageLines.length).toBe(2);
    expect(result.cleanOutput).toBe('command output');
  });

  it('strips SAGE block followed by mixed trailing blank and whitespace lines', () => {
    const output = `command output\n\n${injectedMemory}\n\n  \n\n`;
    const result = extractSageBlock(output);
    expect(result.sageLines.length).toBe(2);
    expect(result.cleanOutput).toBe('command output');
  });

  it('does NOT strip SAGE block followed by non-memory content', () => {
    // A real (non-blank) line after the SAGE block means it's not a
    // terminal suffix — the SAGE-like header might be legitimate tool output.
    const output = `command output\n\n${injectedMemory}\nsome real trailing content`;
    const result = extractSageBlock(output);
    expect(result.sageLines.length).toBe(0);
    expect(result.cleanOutput).toBe(output);
  });

  it('strips SAGE block with multiple memories followed by trailing newline', () => {
    const multiMemory = [
      '--- SAGE: related project knowledge (Memory Injector) ---',
      '- [fact] <memory id="mem-a">first memory</memory> [tags=a]',
      '- [decision][high] <memory id="mem-b">second memory</memory>',
      '- [bug_root_cause][critical] <memory id="mem-c">third memory</memory>',
    ].join('\n');
    const output = `tool result\n\n${multiMemory}\n\n`;
    const result = extractSageBlock(output);
    expect(result.sageLines.length).toBe(4);
    expect(result.cleanOutput).toBe('tool result');
  });
});

describe('<ToolCard /> frame', () => {
  it('leaves the top row blank after a failed tool summary', () => {
    const { lastFrame, unmount } = render(
      React.createElement(
        ToolCard,
        {
          glyph: '▤',
          color: 'blue',
          title: 'read',
          detail: 'src/a.ts',
          meta: '13ms',
          ok: false,
          termWidth: 80,
          hasBody: true,
        },
        React.createElement(Text, null, 'result'),
      ),
    );
    const lines = (lastFrame() ?? '').split('\n');
    const top = lines[0]?.trimEnd() ?? '';
    unmount();

    expect(top).toContain('read');
    expect(top).toContain('13ms');
    expect(top).not.toMatch(/[╭─]/);
    expect(lines.slice(1).map((line) => line.trimEnd())).toEqual(['  result']);
  });
});

describe('<ToolCard /> header', () => {
  const longCard = (termWidth: number, ok = true) =>
    render(
      React.createElement(ToolCard, {
        glyph: '◆',
        color: '#89b4fa',
        title: 'bash',
        detail: 'bun run lint --filter @wrongstack/tui -- --max-diagnostics=500 --reporter=json',
        meta: '412ms · 2 L · 1.8KB',
        ok,
        termWidth,
        hasBody: false,
        viewMode: 'normal',
      }),
    );

  /** Run `body` with and without the background chip (two extra cells). */
  const withAndWithoutChip = (body: (chip: boolean) => void) => {
    const original = theme.supportsBackground;
    try {
      for (const chip of [false, true]) {
        theme.supportsBackground = chip;
        body(chip);
      }
    } finally {
      theme.supportsBackground = original;
    }
  };

  it('right-aligns the meta at the row end', () => {
    withAndWithoutChip(() => {
      const view = longCard(100);
      const header = (view.lastFrame() ?? '').split('\n')[0]?.trimEnd() ?? '';
      view.unmount();
      expect(header.endsWith('412ms · 2 L · 1.8KB')).toBe(true);
      expect(header).toContain('bun run lint');
      expect(displayWidth(header)).toBeLessThanOrEqual(100);
    });
  });

  it('fits narrow rows by dropping whole meta parts, never cutting a number', () => {
    withAndWithoutChip((chip) => {
      for (const width of [40, 50, 60]) {
        const view = longCard(width, false);
        const lines = (view.lastFrame() ?? '').split('\n');
        view.unmount();
        const header = lines[0]?.trimEnd() ?? '';
        // ink-testing-library renders at 100 columns, so wrapping cannot be
        // observed directly: the header must fit the width it was given.
        expect(displayWidth(header), `${width} cols, chip=${chip}`).toBeLessThanOrEqual(width);
        expect(header).toMatch(/(412ms|2 L|1\.8KB)$/u);
        expect(header.startsWith(' ⌕ ▲  ▼  ×')).toBe(true);
      }
    });
  });

  it('keeps a long tool name from crowding out a group count and duration', () => {
    const name = 'mcp__claude_ai_Claude_Data__get_certified_query_source_items';
    const data: ToolGroupData = {
      name,
      totalDurationMs: 35,
      okCount: 3,
      failCount: 0,
      entries: [1, 2, 3].map((id) => ({
        id,
        kind: 'tool' as const,
        name,
        durationMs: 10,
        ok: true,
        input: {},
      })),
    };
    withAndWithoutChip((chip) => {
      for (const width of [60, 80]) {
        const view = render(React.createElement(ToolGroup, { data, termWidth: width }));
        const header = (view.lastFrame() ?? '').split('\n')[0]?.trimEnd() ?? '';
        view.unmount();
        expect(displayWidth(header), `${width} cols, chip=${chip}`).toBeLessThanOrEqual(width);
        expect(header).toContain('3 calls');
        expect(header.endsWith('35ms')).toBe(true);
      }
    });
  });
});

describe('estimateRenderGroupRows', () => {
  it('uses width-aware bounded estimates for text entries', () => {
    const short = estimateRenderGroupRows(
      { type: 'single', entry: { id: 1, kind: 'assistant', text: 'short' } },
      80,
    );
    const wrapped = estimateRenderGroupRows(
      { type: 'single', entry: { id: 2, kind: 'assistant', text: 'x'.repeat(400) } },
      40,
    );
    const bounded = estimateRenderGroupRows(
      { type: 'single', entry: { id: 3, kind: 'assistant', text: 'x\n'.repeat(10_000) } },
      40,
    );

    expect(short).toBe(3);
    expect(wrapped).toBeGreaterThan(short);
    expect(bounded).toBe(202);
  });

  it('bounds structured diff estimates and keeps compact groups count-based', () => {
    const diffEstimate = estimateRenderGroupRows(
      {
        type: 'single',
        entry: {
          id: 1,
          kind: 'tool',
          name: 'edit',
          durationMs: 1,
          ok: true,
          output: '+line\n'.repeat(10_000),
        },
      },
      80,
    );
    const data: ToolGroupData = {
      name: 'read',
      totalDurationMs: 2,
      okCount: 2,
      failCount: 0,
      entries: [
        { id: 2, kind: 'tool', name: 'read', durationMs: 1, ok: true },
        { id: 3, kind: 'tool', name: 'read', durationMs: 1, ok: true },
      ],
    };

    expect(diffEstimate).toBe(203);
    expect(estimateRenderGroupRows({ type: 'tool-group', data }, 80)).toBe(3);
  });
});

describe('<ToolGroup /> frame', () => {
  it('leaves the top row blank after a failed group summary', () => {
    const data: ToolGroupData = {
      name: 'read',
      totalDurationMs: 35,
      okCount: 2,
      failCount: 1,
      entries: [
        { id: 1, kind: 'tool', name: 'read', durationMs: 13, ok: true, input: { path: 'a.ts' } },
        { id: 2, kind: 'tool', name: 'read', durationMs: 9, ok: false, input: { path: 'b.ts' } },
        { id: 3, kind: 'tool', name: 'read', durationMs: 13, ok: true, input: { path: 'c.ts' } },
      ],
    };

    const { lastFrame, unmount } = render(React.createElement(ToolGroup, { data, termWidth: 80 }));
    const lines = (lastFrame() ?? '').split('\n');
    const top = lines[0]?.trimEnd() ?? '';
    const bottom = lines.at(-1)?.trimEnd() ?? '';
    unmount();

    expect(top).toMatch(/read +3 calls/u);
    // Total duration and failure tally are right-aligned at the row's end.
    expect(top.endsWith('35ms · 1 failed')).toBe(true);
    // Borderless shared card lead: the header starts with the three-space
    // lead and the ▲/▼ view controls at the hit-test columns.
    expect(top.startsWith(' ⌕ ▲  ▼')).toBe(true);
    expect(lines).toHaveLength(4);
    expect(bottom).toContain('#3');
    expect(lines.join('\n')).not.toMatch(/[╭╰┌└│─]/);
  });

  it('shows the useful argument detail for every grouped call', () => {
    const data: ToolGroupData = {
      name: 'codebase-search',
      totalDurationMs: 18,
      okCount: 3,
      failCount: 0,
      entries: [
        {
          id: 1,
          kind: 'tool',
          name: 'codebase-search',
          durationMs: 5,
          ok: true,
          input: { query: 'tool grouping', kind: 'function' },
        },
        {
          id: 2,
          kind: 'tool',
          name: 'codebase-search',
          durationMs: 6,
          ok: true,
          input: { query: 'history renderer', lang: 'ts' },
        },
        {
          id: 3,
          kind: 'tool',
          name: 'codebase-search',
          durationMs: 7,
          ok: true,
          input: { query: 'format arguments', file: 'packages/tui/src/components/history' },
        },
      ],
    };

    const { lastFrame, unmount } = render(React.createElement(ToolGroup, { data, termWidth: 100 }));
    const frame = lastFrame() ?? '';
    unmount();

    expect(frame).toMatch(/codebase-search +3 calls/u);
    expect(frame).toContain('"tool grouping" · function');
    expect(frame).toContain('"history renderer" · ts');
    expect(frame).toContain('"format arguments" · in');
  });

  it('uses the generic argument fallback for grouped extension tools', () => {
    const data: ToolGroupData = {
      name: 'custom-tool',
      totalDurationMs: 2,
      okCount: 2,
      failCount: 0,
      entries: [
        {
          id: 1,
          kind: 'tool',
          name: 'custom-tool',
          durationMs: 1,
          ok: true,
          input: { query: 'first custom lookup' },
        },
        {
          id: 2,
          kind: 'tool',
          name: 'custom-tool',
          durationMs: 1,
          ok: true,
          input: { name: 'second target' },
        },
      ],
    };

    const { lastFrame, unmount } = render(React.createElement(ToolGroup, { data, termWidth: 80 }));
    const frame = lastFrame() ?? '';
    unmount();

    expect(frame).toContain('first custom lookup');
    expect(frame).toContain('second target');
  });

  it('keeps replace_file_content and write_to_file as standalone structured diff entries', () => {
    const groups = groupEntries([
      { id: 1, kind: 'tool', name: 'replace_file_content', durationMs: 1, ok: true },
      { id: 2, kind: 'tool', name: 'replace_file_content', durationMs: 1, ok: true },
      { id: 3, kind: 'tool', name: 'write_to_file', durationMs: 1, ok: true },
      { id: 4, kind: 'tool', name: 'write_to_file', durationMs: 1, ok: true },
    ]);
    expect(groups).toHaveLength(4);
    expect(groups.every((g) => g.type === 'single')).toBe(true);
  });
});

it.each([36, 80])('folds older successes while retaining errors at %i cells', (termWidth) => {
  const entries = Array.from({ length: 12 }, (_, i) => ({
    id: i + 1,
    kind: 'tool' as const,
    name: 'read',
    durationMs: 10,
    ok: i !== 1,
    input: { path: '資料/'.repeat(5) + i + '.ts' },
    output: i === 1 ? JSON.stringify({ error: 'denied' }) : 'ok',
  }));
  const group = groupEntries(entries)[0];
  if (group?.type !== 'tool-group') throw new Error('expected read group');
  const view = render(<ToolGroup data={group.data} termWidth={termWidth} />);
  const frame = view.lastFrame() ?? '';
  view.unmount();
  expect(frame).toContain('+8 more');
  expect(frame).toContain('#2');
  expect(frame).toContain('denied');
  expect(frame).toContain('11.ts');
  expect(frame).not.toContain('10ms');
  const rows = frame.split('\n');
  expect(rows).toHaveLength(6);
  expect(estimateRenderGroupRows(group, termWidth)).toBe(rows.length);
  for (const row of rows) expect(displayWidth(row)).toBeLessThanOrEqual(termWidth);
});

it('keeps consecutive batch summaries individually visible in normal view', () => {
  const entries = [1, 2].map((id) => ({
    id,
    kind: 'tool' as const,
    name: 'batch_tool_use',
    durationMs: 1,
    ok: true,
  }));
  expect(groupEntries(entries)).toHaveLength(2);
  expect(groupEntries(entries, () => 'minimal')).toHaveLength(1);
});

it.each([40, 78])('pairs targets and results without extra rows at %i cells', (termWidth) => {
  for (const [name, input, output, expected] of [
    [
      'read',
      { path: 'src/main.ts' },
      'read: src/main.ts (total_lines=72)\n4→foo\n5→bar',
      'L4–5 of 72',
    ],
    [
      'grep',
      { pattern: 'test' },
      JSON.stringify({ matches: [{ file: 'a.ts', line: 9, text: 'test' }] }),
      'a.ts:9',
    ],
    [
      'bash',
      { command: 'bun test' },
      JSON.stringify({ exit_code: 0, stdout: '12 passed\nnext line' }),
      '12 passed',
    ],
    ['bash', { command: 'git status' }, 'clean', 'clean'],
  ] as const) {
    const group = groupEntries(
      [1, 2].map((id) => ({
        id,
        kind: 'tool' as const,
        name,
        input,
        output,
        durationMs: 3,
        ok: true,
      })),
    )[0];
    if (group?.type !== 'tool-group') throw new Error('expected group');
    const view = render(<ToolGroup data={group.data} termWidth={termWidth} />);
    const rows = view.lastFrame()?.split('\n') ?? [];
    view.unmount();
    expect(rows).toHaveLength(3);
    for (const row of rows.slice(1)) {
      expect(row).toContain(expected);
      expect(row).not.toContain('#');
      expect(displayWidth(row)).toBeLessThanOrEqual(termWidth);
    }
  }
});

it('uses spare argument cells for a failed command result at 40 columns', () => {
  const entries = [1, 2].map((id) => ({
    id,
    kind: 'tool' as const,
    name: 'bash',
    input: { command: 'bun test' },
    output: JSON.stringify(
      id === 1
        ? { exit_code: 0, stdout: 'passed' }
        : { exit_code: 1, stderr: 'Missing config.toml' },
    ),
    ok: id === 1,
    durationMs: 465,
  }));
  const group = groupEntries(entries)[0];
  if (group?.type !== 'tool-group') throw new Error('expected group');
  const view = render(<ToolGroup data={group.data} termWidth={40} />);
  const rows = view.lastFrame()?.split('\n') ?? [];
  view.unmount();
  expect(rows).toHaveLength(3);
  expect(rows[0]).toContain('1/2 failed');
  expect(rows[2]).toMatch(/#2 bun test +Missing config.toml/u);
  for (const row of rows) expect(displayWidth(row)).toBeLessThanOrEqual(38);
});

it('preserves the filename and line number for both serialized and JSON search groups', () => {
  const file = 'packages/tui/src/history/widget.ts';
  const entries = [
    JSON.stringify({ matches: [{ file, line: 42, text: 'active' }] }),
    file + ' (1 match(es), showing 1)\n42:active',
  ].map((output, id) => ({
    id,
    kind: 'tool' as const,
    name: 'grep',
    input: { pattern: 'active' },
    output,
    ok: true,
    durationMs: 3,
  }));
  const group = groupEntries(entries)[0];
  if (group?.type !== 'tool-group') throw new Error('expected group');
  const view = render(<ToolGroup data={group.data} termWidth={40} />);
  const rows = view.lastFrame()?.split('\n') ?? [];
  view.unmount();
  expect(rows).toHaveLength(3);
  for (const row of rows.slice(1)) expect(row).toMatch(/widget\.ts:42$/u);
});
