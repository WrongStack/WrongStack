import { render } from 'ink-testing-library';
import { describe, expect, it } from 'vitest';
import { reducer } from '../src/app-reducer.js';
import { Entry } from '../src/components/history/entry.js';
import { groupEntries, estimateRenderGroupRows } from '../src/components/history/tool-group.js';
import { toolViewDeltaAt } from '../src/components/history/tool-card-geometry.js';
import { displayWidth } from '../src/terminal-width.js';
import { shiftToolResultViewMode } from '../src/tool-result-view-mode.js';
import { createTestState } from './helpers/create-test-state.js';

const tool = {
  id: 7,
  kind: 'tool' as const,
  name: 'extension_tool',
  durationMs: 12,
  ok: true,
  output: 'first line\nsecond line\nthird line',
  copyOutput: 'first line\nsecond line\nthird line\ncanonical tail',
};

describe('tool result view modes', () => {
  it('renders header-only minimal, semantic normal, and canonical bounded full', () => {
    const minimal = render(<Entry entry={tool} termWidth={90} toolResultViewMode="minimal" />);
    expect(minimal.lastFrame()).toContain('extension_tool');
    expect(minimal.lastFrame()).toContain('▲  ▼');
    expect(minimal.lastFrame()).toMatch(/^ ⌕ ▲/u);
    expect(minimal.lastFrame()?.split('\n')).toHaveLength(1);
    expect(minimal.lastFrame()).not.toContain('first line');
    minimal.unmount();

    const normal = render(<Entry entry={tool} termWidth={90} toolResultViewMode="normal" />);
    expect(normal.lastFrame()).not.toMatch(/[╭╰│]/u);
    expect(normal.lastFrame()).toContain('first line second line third line');
    expect(normal.lastFrame()).not.toContain('canonical tail');
    normal.unmount();

    const full = render(<Entry entry={tool} termWidth={90} toolResultViewMode="full" />);
    expect(full.lastFrame()).toContain('first line');
    expect(full.lastFrame()).toContain('canonical tail');
    full.unmount();
  });

  it.each([true, false])('fits extension previews into narrow cards (ok=%s)', (ok) => {
    const output = `Result: ${'資料'.repeat(24)}`;
    const view = render(<Entry entry={{ ...tool, ok, output }} termWidth={36} />);
    const rows = (view.lastFrame() ?? '').split('\n').slice(1);
    view.unmount();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toContain('Result:');
    expect(displayWidth(rows[0] ?? '')).toBeLessThanOrEqual(36);
  });

  it.each([40, 78])('aligns search snippets within %i cells', (termWidth) => {
    const file = 'packages/example/src/components/資料/widget.ts';
    const output = JSON.stringify({
      matches: [9, 123].map((line) => ({ file, line, text: 'Widget 資料'.repeat(12) })),
    });
    const view = render(<Entry entry={{ ...tool, name: 'grep', output }} termWidth={termWidth} />);
    const rows = (view.lastFrame() ?? '').split('\n').slice(1);
    view.unmount();
    expect(rows).toHaveLength(2);
    expect(rows.join('\n').match(/widget\.ts/g)).toHaveLength(1);
    for (const row of rows) {
      expect(displayWidth(row)).toBeLessThanOrEqual(termWidth);
      expect(row).toContain('Widget');
    }
    expect(new Set(rows.map((row) => displayWidth(row.split('Widget')[0] ?? ''))).size).toBe(1);
  });

  it('keeps command output prominent without repeating success, but preserves failures', () => {
    for (const ok of [true, false]) {
      const output = JSON.stringify(
        ok ? { exit_code: 0, stdout: 'ready' } : { exit_code: 2, stderr: 'missing file' },
      );
      const view = render(<Entry entry={{ ...tool, name: 'bash', ok, output }} termWidth={60} />);
      const body = (view.lastFrame() ?? '').split('\n').slice(1).join('\n').trim();
      view.unmount();
      if (ok) expect(body).toBe('ready');
      else expect(body).toMatch(/exit 2\s+missing file/);
    }
  });

  it.each([40, 100])(
    'shows PowerShell output instead of process metadata at %i cells',
    (termWidth) => {
      const entry = { ...tool, name: 'pwsh' };
      for (const [ok, output, expected] of [
        [true, 'pwsh: Get-Date (exit_code=0 timed_out=false pid=345)\noutput:\nMonday', 'Monday'],
        [false, 'pwsh: run (exit_code=2 timed_out=false)\noutput:\nmissing file', 'exit 2'],
        [false, 'Permission denied', 'Permission denied'],
        [true, '{"message":"queued"}', 'queued'],
        [true, '{"exit_code":0,"output":"Monday"}', 'Monday'],
      ] as const) {
        const view = render(<Entry entry={{ ...entry, ok, output }} termWidth={termWidth} />);
        const body = (view.lastFrame() ?? '').split('\n').slice(1).join('\n').trim();
        view.unmount();
        expect(body).toContain(expected);
        expect(body).not.toContain('exit_code');
        if (expected === 'Monday') expect(body).toBe('Monday');
        if (expected === 'exit 2') expect(body).toContain('missing file');
      }
    },
  );

  it('caps full view at 40 lines', () => {
    const output = Array.from({ length: 50 }, (_, i) => `line-${i + 1}`).join('\n');
    const view = render(
      <Entry
        entry={{ ...tool, output, copyOutput: output }}
        termWidth={90}
        toolResultViewMode="full"
      />,
    );
    expect(view.lastFrame()).toContain('line-40');
    expect(view.lastFrame()).not.toContain('line-41');
    expect(view.lastFrame()).toContain('full view limited to 40 lines / 16 KiB');
    view.unmount();
  });

  it('maps the spaced tool-header cells to less/more actions', () => {
    const lessCol = 3;
    const moreCol = 6;
    expect(toolViewDeltaAt(lessCol)).toBe(-1);
    expect(toolViewDeltaAt(moreCol)).toBe(1);
    // One cell of slack to the right of each glyph — a one-cell target on a
    // one-row header is not reliably clickable.
    expect(toolViewDeltaAt(lessCol + 1)).toBe(-1);
    expect(toolViewDeltaAt(moreCol + 1)).toBe(1);
    // The dead cell between the controls fires neither.
    expect(toolViewDeltaAt(moreCol - 1)).toBeNull();
    // Cells left of the controls belong to the card lead.
    expect(toolViewDeltaAt(lessCol - 1)).toBeNull();
    expect(toolViewDeltaAt(Number.NaN)).toBeNull();
  });

  it('keeps overrides independent and clears them on a global change', () => {
    let state = createTestState();
    state = reducer(state, { type: 'toolResultViewSet', entryIds: [7], mode: 'full' });
    state = reducer(state, { type: 'toolResultViewSet', entryIds: [8], mode: 'minimal' });
    expect(state.toolResultViewOverrides.get(7)).toBe('full');
    expect(state.toolResultViewOverrides.get(8)).toBe('minimal');
    state = {
      ...state,
      settingsPicker: { ...state.settingsPicker, field: 62, toolResultViewMode: 'normal' },
    };
    state = reducer(state, { type: 'settingsValueChange', delta: 1 });
    expect(state.settingsPicker.toolResultViewMode).toBe('full');
    expect(state.toolResultViewOverrides.size).toBe(0);
  });

  it('clamps controls at the ends', () => {
    expect(shiftToolResultViewMode('minimal', -1)).toBe('minimal');
    expect(shiftToolResultViewMode('normal', -1)).toBe('minimal');
    expect(shiftToolResultViewMode('normal', 1)).toBe('full');
    expect(shiftToolResultViewMode('full', 1)).toBe('full');
  });
});

it('summarizes repeated batch successes and puts late failures first', () => {
  const results = [
    ...Array.from({ length: 9 }, () => ({ tool: 'read', success: true })),
    { tool: 'write', success: false, error: 'denied' },
  ];
  const entry = {
    ...tool,
    name: 'batch_tool_use',
    ok: false,
    output: JSON.stringify({ results, total: 10, succeeded: 9, failed: 1 }),
  };
  const view = render(<Entry entry={entry} termWidth={80} toolResultViewMode="normal" />);
  const rows = view.lastFrame()?.split('\n');
  view.unmount();
  expect(rows).toHaveLength(4);
  expect(rows?.[2]).toContain('#10 write · denied');
  expect(rows?.[3]).toContain('read ×9');
});

describe('search and process previews', () => {
  function preview(
    name: string,
    ok: boolean,
    output: string,
    termWidth = 40,
    pattern = 'activeTool',
  ) {
    const view = render(
      <Entry
        entry={{ ...tool, name, ok, output, input: { pattern } }}
        termWidth={termWidth}
        toolResultViewMode="normal"
      />,
    );
    const rows = (view.lastFrame() ?? '').split('\n');
    view.unmount();
    for (const row of rows) expect(displayWidth(row)).toBeLessThanOrEqual(termWidth);
    return rows.slice(1).map((row) => row.trim());
  }
  it.each(['grep', 'grep_search', 'search'])(
    'distinguishes a failed %s from an empty search',
    (name) => {
      expect(
        preview(name, false, JSON.stringify({ error: { message: 'Directory missing' } })),
      ).toEqual(['Directory missing']);
      expect(preview(name, true, JSON.stringify({ matches: [] }))).toEqual(['no matches']);
    },
  );
  it.each([32, 40, 52, 80])('keeps literal matches visible at %i cells', (width) => {
    const file = ['C:', 'src', '資料', 'widget.ts'].join('\\');
    const rows = preview(
      'grep',
      true,
      JSON.stringify({
        matches: [41, 42].map((line) => ({
          file,
          line,
          text: '   ' + '資料 '.repeat(20) + '[abc] value',
        })),
      }),
      width,
      '[abc]',
    );
    expect(rows).toHaveLength(2);
    expect(rows.join(' ').match(/widget\.ts/g)).toHaveLength(1);
    for (const row of rows) expect(row).toContain('[abc]');
  });
  it('reserves failure diagnostics and accounts for both streams', () => {
    const rows = preview(
      'bash',
      false,
      JSON.stringify({
        exit_code: 2,
        stdout: 'setup\nloading\nchecking\nfetch\ndone',
        stderr: 'Build failed\nfoo\nbar\nbaz\nmissing',
      }),
    );
    expect(rows).toEqual([
      'x exit 2',
      'Build failed',
      'foo',
      'bar',
      '+2 more stderr lines',
      'setup',
      '+4 more stdout lines',
    ]);
  });
  it.each(['bash', 'pwsh', 'shell'])(
    'shows %s message errors and avoids identical streams',
    (name) => {
      expect(preview(name, false, JSON.stringify({ message: 'Build failed' }))).toEqual([
        'Build failed',
      ]);
      expect(
        preview(name, false, JSON.stringify({ exit_code: 1, stdout: 'denied', stderr: 'denied' })),
      ).toEqual(['x exit 1', 'denied']);
    },
  );
});

it.each([
  ['grep', { pattern: 'activeTool' }, '"activeTool"'],
  ['bash', { command: 'bun run build' }, 'bun run build'],
] as const)(
  'prioritizes the %s argument over timing on narrow headers',
  (name, input, expected) => {
    for (const termWidth of [32, 80]) {
      const view = render(
        <Entry
          entry={{ ...tool, name, input, durationMs: 310 }}
          termWidth={termWidth}
          toolResultViewMode="minimal"
        />,
      );
      const line = view.lastFrame() ?? '';
      view.unmount();
      expect(line).toContain(expected);
      expect(line.includes('310ms')).toBe(termWidth === 80);
      expect(displayWidth(line)).toBeLessThanOrEqual(termWidth);
    }
  },
);
it('prioritizes serialized timeout diagnostics without losing the full transcript', () => {
  const output = [
    'bash: command (timed_out=true)',
    'stdout:',
    'partial',
    'stderr:',
    'Deadline exceeded',
  ].join('\n');
  const entry = { ...tool, name: 'bash', ok: false, output, copyOutput: output };
  const view = render(<Entry entry={entry} termWidth={60} toolResultViewMode="normal" />);
  const frame = view.lastFrame() ?? '';
  view.unmount();
  expect(frame).toMatch(/timed out\s+Deadline exceeded\s+partial/u);
  const full = render(<Entry entry={entry} termWidth={60} toolResultViewMode="full" />);
  expect(full.lastFrame()).toMatch(/stdout:\s+partial\s+stderr:\s+Deadline exceeded/u);
  full.unmount();
});

describe('batch outcomes', () => {
  const calls = ['read', 'write', 'read'].map((tool) => ({
    tool,
    input: { path: 'packages/tui/src/history/config.ts' },
  }));
  const entry = {
    ...tool,
    name: 'batch_tool_use',
    input: { calls },
    output: JSON.stringify({
      results: [
        { tool: 'read', success: true },
        { tool: 'write', success: false, error: { message: 'denied' } },
        { tool: 'read', success: true },
      ],
    }),
  };
  it.each([32, 40, 80])(
    'surfaces child failures even when the wrapper succeeded at %i cells',
    (termWidth) => {
      const view = render(
        <Entry entry={entry} termWidth={termWidth} toolResultViewMode="normal" />,
      );
      const rows = view.lastFrame()?.split('\n') ?? [];
      view.unmount();
      expect(rows[0]).toContain('×');
      expect(rows[1]).toContain('2/3 succeeded · 1 failed');
      expect(rows[2]).toMatch(/#2 .*config\.ts +write · denied/u);
      expect(rows[3]).toContain('read ×2');
      expect(rows).toHaveLength(estimateRenderGroupRows(groupEntries([entry])[0]!, termWidth));
      for (const row of rows) expect(displayWidth(row)).toBeLessThanOrEqual(termWidth);
      const minimal = render(
        <Entry entry={entry} termWidth={termWidth} toolResultViewMode="minimal" />,
      );
      expect(minimal.lastFrame()).toContain('1/3 failed');
      expect(minimal.lastFrame()).not.toContain('\n');
      minimal.unmount();
    },
  );
  it('keeps a failed child out of successful minimal groups', () => {
    expect(
      groupEntries([tool, entry, { ...tool, id: 9 }], () => 'minimal').map((g) => g.type),
    ).toEqual(['single', 'single', 'single']);
  });
  it('reserves an omission count for incomplete and long batches', () => {
    for (const size of [2, 10]) {
      const output = JSON.stringify({
        total: 10,
        failed: 10,
        results: Array.from({ length: size }, () => ({
          tool: 'read',
          success: false,
          error: 'denied',
        })),
      });
      const view = render(
        <Entry entry={{ ...entry, output }} termWidth={40} toolResultViewMode="normal" />,
      );
      const rows = view.lastFrame()?.split('\n') ?? [];
      view.unmount();
      expect(rows).toHaveLength(3 + Math.min(size, 5));
      expect(rows.at(-1)).toContain('+' + (10 - Math.min(size, 5)) + ' more failed');
    }
  });
  it('shows a wrapper error without inventing a zero count', () => {
    const view = render(
      <Entry
        entry={{ ...entry, ok: false, output: '{"error":"Invalid input"}' }}
        termWidth={40}
        toolResultViewMode="normal"
      />,
    );
    expect(view.lastFrame()).toContain('Invalid input');
    expect(view.lastFrame()).not.toContain('0/0');
    view.unmount();
  });
});
