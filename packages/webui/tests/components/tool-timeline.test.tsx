import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { ToolLedgerCard } from '../../src/components/MessageBubble/ToolLedgerCard.js';
import {
  changedFilesFromTools,
  errorExcerpt,
  extractDiffSummary,
  extractHttpUrl,
  extractTodoPlan,
  groupConsecutiveLookups,
  parseMcpToolName,
  pathParts,
  toolFamily,
} from '../../src/components/MessageBubble/tool-steps-model.js';
import { ToolGroup } from '../../src/components/ToolGroup.js';
import { ToolResult } from '../../src/components/ToolResult.js';
import type { ChatMessage } from '../../src/stores/types.js';

function makeTool(
  id: string,
  toolName: string,
  toolInput: unknown,
  overrides: Partial<ChatMessage> = {},
): ChatMessage {
  return {
    id,
    role: 'tool',
    content: '',
    timestamp: 1,
    toolName,
    toolInput,
    toolResult: 'ok',
    ...overrides,
  };
}

describe('tool-steps-model', () => {
  it('classifies tool families and splits file paths into folder + filename', () => {
    expect(toolFamily('read')).toBe('read');
    expect(toolFamily('grep')).toBe('search');
    expect(toolFamily('edit')).toBe('edit');
    expect(toolFamily('bash')).toBe('shell');
    expect(toolFamily('git_status')).toBe('git');
    expect(toolFamily('tool_script')).toBe('toolflow');
    expect(pathParts('packages/webui/src/ToolGroup.tsx')).toEqual({
      folder: 'packages/webui/src/',
      name: 'ToolGroup.tsx',
    });
    expect(pathParts('README.md')).toEqual({ folder: '', name: 'README.md' });
  });

  it('extracts multi-line error excerpts from the end for shell commands and start for others', () => {
    const out = 'line 1\nline 2\nline 3\nline 4\nError: test failed';
    expect(errorExcerpt(out, 2, true)).toBe('line 4\nError: test failed');
    expect(errorExcerpt(out, 2, false)).toBe('line 1\nline 2');
  });

  it('extracts diff summary and inline diff for small edits', () => {
    const summary = extractDiffSummary('edit', {
      path: 'src/a.ts',
      old_string: 'const a = 1;',
      new_string: 'const a = 2;\nconst b = 3;',
    });
    expect(summary).toEqual({
      added: 2,
      removed: 1,
      path: 'src/a.ts',
      inlineDiff: {
        removed: ['const a = 1;'],
        added: ['const a = 2;', 'const b = 3;'],
      },
    });
  });

  it('folds consecutive finished read/search calls while keeping running and failed calls separate', () => {
    const msgs = [
      makeTool('r1', 'read', { path: 'src/a.ts' }),
      makeTool('r2', 'read', { path: 'src/b.ts' }),
      makeTool('r3', 'read', { path: 'src/c.ts' }, { isError: true }),
      makeTool('r4', 'read', { path: 'src/d.ts' }, { toolResult: undefined }),
    ];
    const items = groupConsecutiveLookups(msgs, true);
    expect(items).toHaveLength(3);
    expect(items[0]?.kind).toBe('lookup-group');
    if (items[0]?.kind === 'lookup-group') {
      expect(items[0].verb).toBe('read');
      expect(items[0].messages).toHaveLength(2);
    }
    expect(items[1]?.kind).toBe('tool');
    expect(items[2]?.kind).toBe('tool');
  });

  it('extracts todo plan items and changed files summary', () => {
    const plan = extractTodoPlan('todo', {
      todos: [
        { id: '1', content: 'Inspect desktop UI', status: 'completed' },
        { id: '2', content: 'Upgrade WebUI', status: 'in_progress' },
      ],
    });
    expect(plan).toHaveLength(2);
    expect(plan[0]?.status).toBe('completed');

    const changed = changedFilesFromTools([
      makeTool('e1', 'edit', { path: 'src/a.ts', old_string: 'x', new_string: 'y\nz' }),
      makeTool('e2', 'edit', { path: 'src/a.ts', old_string: 'z', new_string: 'w' }),
      makeTool(
        'e3',
        'edit',
        { path: 'src/failed.ts', old_string: 'a', new_string: 'b' },
        { isError: true },
      ),
    ]);
    expect(changed).toEqual([{ path: 'src/a.ts', added: 3, removed: 2 }]);
  });
});

describe('<ToolGroup /> and <ToolLedgerCard /> timeline UX', () => {
  it('renders spectrum bar, folded lookup chips, and turn-changes bar in ToolGroup', () => {
    const openListener = vi.fn();
    window.addEventListener('wrongstack:open-file', openListener);
    try {
      const { container } = render(
        <ToolGroup
          defaultOpen
          tools={[
            makeTool('r1', 'read', { path: 'src/alpha.ts' }),
            makeTool('r2', 'read', { path: 'src/beta.ts' }),
            makeTool('e1', 'edit', {
              path: 'src/alpha.ts',
              old_string: 'const oldVal = 1;',
              new_string: 'const newVal = 2;',
            }),
          ]}
        />,
      );

      // Step spectrum draws one segment per tool call
      expect(container.querySelectorAll('.ws-turn-spectrum > i')).toHaveLength(3);

      // Consecutive reads fold into a single lookup group with filename chips
      const lookupBtn = screen.getByRole('button', { name: /Read 2 files/i });
      expect(lookupBtn).toBeTruthy();
      expect(lookupBtn.textContent).toContain('alpha.ts');
      expect(lookupBtn.textContent).toContain('beta.ts');

      // Expanding the lookup group reveals individual read rows
      fireEvent.click(lookupBtn);
      expect(container.querySelector('[data-message-id="r1"]')).toBeTruthy();
      expect(container.querySelector('[data-message-id="r2"]')).toBeTruthy();

      // Turn changes summary bar shows changed file and dispatches open-file on click
      expect(screen.getByText('1 file changed')).toBeTruthy();
      const fileButtons = screen.getAllByRole('button', { name: 'alpha.ts' });
      fireEvent.click(fileButtons[0]!);
      expect(openListener).toHaveBeenCalledTimes(1);
    } finally {
      window.removeEventListener('wrongstack:open-file', openListener);
    }
  });

  it('renders inline diff for small edits, plan checklist for todo, and tail error excerpt for bash', () => {
    const { container, rerender } = render(
      <ToolLedgerCard
        message={makeTool('e1', 'edit', {
          path: 'packages/webui/src/App.tsx',
          old_string: 'oldLine()',
          new_string: 'newLine()',
        })}
      />,
    );

    // Muted folder + bright filename split
    expect(container.querySelector('.ws-step-folder')?.textContent).toBe('packages/webui/src/');
    expect(container.querySelector('.ws-step-file')?.textContent).toBe('App.tsx');
    // Inline diff preview visible while collapsed
    expect(container.querySelector('.ws-step-diff')?.textContent).toContain('oldLine()');
    expect(container.querySelector('.ws-step-diff')?.textContent).toContain('newLine()');

    // Todo plan card
    rerender(
      <ToolLedgerCard
        message={makeTool('t1', 'todo', {
          todos: [
            { id: '1', content: 'Step one', status: 'completed' },
            { id: '2', content: 'Step two', status: 'in_progress' },
          ],
        })}
      />,
    );
    expect(screen.getByRole('progressbar')).toBeTruthy();
    expect(screen.getByText('1 of 2 done')).toBeTruthy();

    // Bash failure shows last lines as error excerpt
    rerender(
      <ToolLedgerCard
        message={makeTool(
          'b1',
          'bash',
          { command: 'bun run test' },
          {
            isError: true,
            toolResult: 'banner line\nrunning...\nAssertionError: expected 1 to be 2',
          },
        )}
      />,
    );
    expect(screen.getByRole('note', { name: 'Error output' }).textContent).toContain(
      'AssertionError: expected 1 to be 2',
    );
  });

  it('renders ungrouped timeline directly without folding reads when grouped={false}', () => {
    const { container } = render(
      <ToolGroup
        grouped={false}
        tools={[
          makeTool('r1', 'read', { path: 'src/a.ts' }),
          makeTool('r2', 'read', { path: 'src/b.ts' }),
          makeTool('e1', 'edit', { path: 'src/a.ts', old_string: 'x', new_string: 'y' }),
        ]}
      />,
    );

    // No outer collapsible group header button
    expect(container.querySelector('.ws-tool-group-header')).toBeNull();
    // Both reads remain visible as individual timeline rows (unfolded)
    expect(container.querySelector('[data-message-id="r1"]')).toBeTruthy();
    expect(container.querySelector('[data-message-id="r2"]')).toBeTruthy();
    expect(container.querySelector('[data-message-id="e1"]')).toBeTruthy();
    // Turn changes bar still renders below finished edits
    expect(screen.getByText('1 file changed')).toBeTruthy();
  });

  it('renders structured file-list, grep-matches, and unified-diff views in ToolResult', () => {
    const openListener = vi.fn();
    window.addEventListener('wrongstack:open-file', openListener);
    try {
      const { container, rerender } = render(
        <ToolResult
          toolName="glob"
          result={JSON.stringify({ files: ['src/ui/Alpha.tsx', 'src/ui/Beta.tsx'] })}
        />,
      );
      expect(container.querySelector('[data-tool-result-shape="file-list"]')).toBeTruthy();
      fireEvent.click(screen.getByRole('button', { name: /Alpha\.tsx/ }));
      expect(openListener).toHaveBeenCalledTimes(1);

      rerender(
        <ToolResult
          toolName="grep"
          result={JSON.stringify({
            count: 2,
            matches: [
              { file: 'src/a.ts', line: 12, text: 'export const x = 1;' },
              { file: 'src/a.ts', line: 20, text: 'return x + 1;' },
            ],
          })}
        />,
      );
      expect(container.querySelector('[data-tool-result-shape="grep-matches"]')).toBeTruthy();
      expect(screen.getByText('2 matches')).toBeTruthy();
      expect(screen.getByText('export const x = 1;')).toBeTruthy();

      rerender(
        <ToolResult
          toolName="edit"
          result={JSON.stringify({
            path: 'src/a.ts',
            diff: '--- a.ts\n+++ b.ts\n@@ -1 +1 @@\n-old\n+new',
          })}
        />,
      );
      expect(container.querySelector('[data-tool-result-shape="unified-diff"]')).toBeTruthy();

      // Numbered read output splits line numbers into a gutter + code column
      rerender(
        <ToolResult
          toolName="read"
          result={'read (path=src/a.ts, total_lines=2)\n  1→const a = 1;\n  2→const b = 2;'}
        />,
      );
      expect(container.querySelector('[data-tool-result-shape="numbered-code"]')).toBeTruthy();
      expect(container.textContent).toContain('const a = 1;');

      // Tree JSON renders directory/file counts and clickable files
      rerender(
        <ToolResult
          toolName="tree"
          result={JSON.stringify({
            total_files: 4,
            total_dirs: 2,
            entries: [
              { path: 'src/ui', kind: 'dir' },
              { path: 'src/ui/Card.tsx', kind: 'file' },
            ],
          })}
        />,
      );
      expect(container.querySelector('[data-tool-result-shape="tree"]')).toBeTruthy();
      expect(screen.getByText(/4 files · 2 dirs/)).toBeTruthy();
      fireEvent.click(screen.getByRole('button', { name: /Card\.tsx/ }));
      expect(openListener).toHaveBeenCalledTimes(2);

      // Plain-text grep lines parse into grouped clickable grep-matches
      rerender(
        <ToolResult
          toolName="grep"
          result={'src/a.ts:10:const alpha = 1;\nsrc/a.ts:24:return alpha;'}
        />,
      );
      expect(container.querySelector('[data-tool-result-shape="grep-matches"]')).toBeTruthy();
      expect(screen.getByText('const alpha = 1;')).toBeTruthy();
    } finally {
      window.removeEventListener('wrongstack:open-file', openListener);
    }
  });

  it('shows TurnChangesBar underneath a single finished edit tool call', () => {
    render(
      <ToolGroup
        tools={[
          makeTool('e1', 'edit', {
            path: 'packages/webui/src/App.tsx',
            old_string: 'before',
            new_string: 'after',
          }),
        ]}
      />,
    );
    expect(screen.getByText('1 file changed')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Review changes' })).toBeTruthy();
  });

  it('filters long file lists and grep matches inline inside ToolResult', () => {
    const files = Array.from({ length: 10 }, (_, i) => `src/module-${i}/Component${i}.tsx`);
    const { rerender } = render(<ToolResult toolName="glob" result={JSON.stringify({ files })} />);
    const fileFilter = screen.getByLabelText('Filter files…');
    fireEvent.change(fileFilter, { target: { value: 'Component7' } });
    expect(screen.getByText('1/10')).toBeTruthy();
    expect(screen.getByText('Component7.tsx')).toBeTruthy();
    expect(screen.queryByText('Component0.tsx')).toBeNull();

    const matches = Array.from({ length: 8 }, (_, i) => ({
      file: `src/f${i}.ts`,
      line: i + 1,
      text: i === 5 ? 'specialNeedle()' : `ordinaryLine(${i})`,
    }));
    rerender(<ToolResult toolName="grep" result={JSON.stringify({ count: 8, matches })} />);
    const matchFilter = screen.getByLabelText('Filter matches…');
    fireEvent.change(matchFilter, { target: { value: 'specialNeedle' } });
    expect(screen.getByText('1/8')).toBeTruthy();
    expect(screen.getByText('specialNeedle()')).toBeTruthy();
    expect(screen.queryByText('ordinaryLine(0)')).toBeNull();
  });

  it('shows collapsed error peek and supports expand/collapse all in ToolGroup', () => {
    const { container } = render(
      <ToolGroup
        tools={[
          makeTool('r1', 'read', { path: 'src/a.ts' }, { toolResult: 'file a content' }),
          makeTool(
            'b1',
            'bash',
            { command: 'bun run test', cwd: 'packages/webui' },
            { isError: true, toolResult: 'running...\nFATAL: boom' },
          ),
        ]}
      />,
    );

    // Collapsed group shows the failed tool's error line without clicking
    const peek = screen.getByTestId('tool-group-error-peek');
    expect(peek.textContent).toContain('bash:');
    expect(peek.textContent).toContain('FATAL: boom');

    // Open group and click Expand all
    fireEvent.click(screen.getByRole('button', { name: /2 tool calls/i }));
    expect(screen.queryByTestId('tool-group-error-peek')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'expand' }));
    expect(container.textContent).toContain('file a content');
    expect(container.textContent).toContain('cwd:');
    expect(container.textContent).toContain('packages/webui');

    // Collapse all hides expanded bodies again
    fireEvent.click(screen.getByRole('button', { name: 'collapse' }));
    expect(container.textContent).not.toContain('file a content');
  });

  it('splits MCP tool names into a clean tool label and server badge', () => {
    expect(parseMcpToolName('mcp__github__list_pull_requests')).toEqual({
      server: 'github',
      tool: 'list_pull_requests',
    });
    expect(parseMcpToolName('mcp:linear:search_issues')).toEqual({
      server: 'linear',
      tool: 'search_issues',
    });
    expect(parseMcpToolName('read')).toBeNull();

    render(
      <ToolLedgerCard
        message={makeTool('m1', 'mcp__github__list_pull_requests', { repo: 'wrongstack' })}
      />,
    );
    expect(screen.getByText('list_pull_requests')).toBeTruthy();
    expect(screen.getByTestId('mcp-server-badge').textContent).toBe('github');
  });

  it('supports wrap toggle in NumberedCodeResult and clickable match rows in GrepMatchesResult', () => {
    const openListener = vi.fn();
    window.addEventListener('wrongstack:open-file', openListener);
    try {
      const { rerender } = render(
        <ToolResult
          toolName="read"
          result={'read (path=src/long.ts)\n  1→const veryLongLine = "hello";'}
        />,
      );
      const wrapBtn = screen.getByRole('button', { name: 'wrap' });
      expect(wrapBtn.getAttribute('aria-pressed')).toBe('false');
      fireEvent.click(wrapBtn);
      expect(screen.getByRole('button', { name: 'wrapped' }).getAttribute('aria-pressed')).toBe(
        'true',
      );

      rerender(<ToolResult toolName="grep" result={'src/a.ts:12:export const needle = true;'} />);
      fireEvent.click(screen.getByText('export const needle = true;'));
      expect(openListener).toHaveBeenCalledTimes(1);
    } finally {
      window.removeEventListener('wrongstack:open-file', openListener);
    }
  });

  it('shows counted tool breakdown in ToolGroup header, diagnostic line tinting, and safe URL pills', () => {
    expect(extractHttpUrl({ url: 'https://example.com/docs/api' })).toEqual({
      href: 'https://example.com/docs/api',
      label: 'example.com/docs/api',
    });
    expect(extractHttpUrl({ url: 'javascript:alert(1)' })).toBeNull();

    const { container, rerender } = render(
      <ToolGroup
        tools={[
          makeTool('r1', 'read', { path: 'src/a.ts' }),
          makeTool('r2', 'read', { path: 'src/b.ts' }),
          makeTool('e1', 'edit', { path: 'src/a.ts', old_string: 'x', new_string: 'y' }),
        ]}
      />,
    );
    expect(container.textContent).toContain('read ×2, edit');

    rerender(
      <ToolResult
        toolName="bash"
        result={'✓ unit test passed\nWARN slow query\nFAIL integration test\nexit code: 1'}
      />,
    );
    expect(container.querySelector('[data-diag-tone="pass"]')?.textContent).toContain(
      'unit test passed',
    );
    expect(container.querySelector('[data-diag-tone="warn"]')?.textContent).toContain('slow query');
    expect(container.querySelector('[data-diag-tone="fail"]')?.textContent).toContain(
      'integration test',
    );

    rerender(
      <ToolLedgerCard message={makeTool('w1', 'web_fetch', { url: 'https://example.com/docs' })} />,
    );
    fireEvent.click(screen.getByRole('button', { name: /web_fetch/i }));
    const link = screen.getByTestId('tool-url-link') as HTMLAnchorElement;
    expect(link.href).toBe('https://example.com/docs');
    expect(link.rel).toBe('noopener noreferrer');
  });

  it('extracts every modified file from a multi-file ACP patch tool for TurnChangesBar', () => {
    const files = changedFilesFromTools([
      makeTool('p1', 'patch', {
        path: 'src/a.ts',
        files: ['src/a.ts', 'src/b.ts', 'src/c.ts'],
      }),
    ]);
    expect(files.map((f) => f.path)).toEqual(['src/a.ts', 'src/b.ts', 'src/c.ts']);
  });
});
