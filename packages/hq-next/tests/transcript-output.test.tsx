// @vitest-environment jsdom

import '@testing-library/jest-dom/vitest';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Markdown } from '../src/hq/components/hq/markdown';
import { ToolResultView } from '../src/hq/components/hq/transcript/tool-result';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('Tool output', () => {
  it('shows every line when a collapsed output shrinks to the folding threshold', () => {
    const lines = Array.from({ length: 26 }, (_, index) => `Result line ${index + 1}`);
    const preview = lines.slice(0, 12).join('\n');
    const { rerender } = render(<ToolResultView toolName="read_file" result={lines.join('\n')} />);
    const output = screen.getByTestId('tool-result-pre');
    expect(output.textContent).toBe(preview);
    expect(screen.getByRole('button', { name: /show all 26 lines/ })).toBeVisible();

    const shorter = lines.slice(0, 25).join('\n');
    rerender(<ToolResultView toolName="read_file" result={shorter} />);
    expect(screen.queryByRole('button')).toBeNull();
    expect(output.textContent).toBe(shorter);
  });

  it('expands numbered output without losing line numbers or spacing, then folds it again', () => {
    const lines = Array.from({ length: 28 }, (_, index) => `${index + 1}→  sample line`);
    render(<ToolResultView toolName="read_file" result={lines.join('\n')} />);
    const output = screen.getByTestId('tool-result-pre');
    expect(output).toHaveAttribute('data-wrap', 'false');
    expect(output.textContent).toBe(lines.slice(0, 12).join('\n'));
    fireEvent.click(screen.getByRole('button', { name: /show all 28 lines/ }));
    expect(output.textContent).toBe(lines.join('\n'));
    fireEvent.click(screen.getByRole('button', { name: 'collapse to 12 lines' }));
    expect(output.textContent).toBe(lines.slice(0, 12).join('\n'));
  });

  it('starts small JSON open and large JSON closed and allows toggling both', () => {
    const small = { state: 'ready' };
    const large = Array.from({ length: 30 }, (_, index) => `row-${index}`);
    const { container } = render(
      <>
        <ToolResultView toolName="status" result={JSON.stringify(small)} />
        <ToolResultView toolName="list" result={JSON.stringify(large)} />
      </>,
    );

    expect(container.querySelector('pre')?.textContent).toBe(JSON.stringify(small, null, 2));
    const smallControl = screen.getByRole('button', { name: /JSON · 3 lines.*collapse/ });
    const largeControl = screen.getByRole('button', { name: /JSON · 32 lines.*expand/ });
    fireEvent.click(smallControl);
    expect(container.querySelector('pre')).toBeNull();
    fireEvent.click(largeControl);
    expect(container.querySelector('pre')?.textContent).toBe(JSON.stringify(large, null, 2));
    fireEvent.click(largeControl);
    expect(container.querySelector('pre')).toBeNull();
  });

  it('shows command output and its exit code as separate elements and handles empty output', () => {
    const { rerender } = render(
      <ToolResultView toolName="bash" result={'Build failed\nexit code: 2'} isError />,
    );
    expect(screen.getByTestId('tool-result-pre')).toHaveTextContent('Build failed');
    expect(screen.getByTestId('tool-result-pre')).not.toHaveTextContent('exit code');
    expect(screen.getByTestId('tool-result-exit')).toHaveTextContent('exit code 2');

    rerender(<ToolResultView toolName="bash" result="exit code: 0" />);
    expect(screen.getByTestId('tool-result-exit')).toHaveTextContent('exit code 0');
    expect(screen.queryByTestId('tool-result-pre')).toBeNull();

    rerender(<ToolResultView toolName="bash" result="Done in 12ms" />);
    expect(screen.getByTestId('tool-result-exit')).toHaveTextContent('12ms');
    expect(screen.getByTestId('tool-result-exit')).not.toHaveTextContent('exit code');
  });
});

describe('HQ Markdown', () => {
  const fence = '```';

  it('copies the exact fenced code while showing its language and line count', async () => {
    const code = 'const active = true;\n  log(active);';
    const writeText = vi.fn(async (_value: string) => {});
    vi.stubGlobal(
      'navigator',
      Object.create(window.navigator, { clipboard: { value: { writeText } } }),
    );
    render(<Markdown text={`${fence}js\n${code}\n${fence}`} />);
    const block = within(screen.getByTestId('markdown-code'));
    expect(block.getByTestId('markdown-code-lang')).toHaveTextContent('js');
    expect(block.getByText('2 lines')).toBeVisible();
    await act(async () => fireEvent.click(block.getByRole('button', { name: 'Copy' })));
    expect(writeText).toHaveBeenCalledExactlyOnceWith(code);
  });

  it('renders GFM tables, inline code and external links without turning inline code into a frame', () => {
    render(
      <Markdown
        text={[
          '[Runbook](https://docs.example.test/runbook)',
          '',
          '| Status | Count |',
          '| --- | --- |',
          '| `ready` | 3 |',
          '',
          fence,
          'one line',
          fence,
          '',
          fence,
          fence,
        ].join('\n')}
      />,
    );

    const link = screen.getByRole('link', { name: 'Runbook' });
    expect(link).toHaveAttribute('href', 'https://docs.example.test/runbook');
    expect(link).toHaveAttribute('target', '_blank');
    expect(link.getAttribute('rel')?.split(' ')).toEqual(
      expect.arrayContaining(['noopener', 'noreferrer']),
    );
    const table = within(screen.getByRole('table'));
    expect(table.getByRole('columnheader', { name: 'Status' })).toBeVisible();
    expect(table.getByText('ready', { selector: 'code' })).toBeVisible();
    expect(table.getByRole('cell', { name: '3' })).toBeVisible();
    const blocks = screen.getAllByTestId('markdown-code');
    expect(blocks).toHaveLength(2);
    expect(within(blocks[0]!).getByTestId('markdown-code-lang')).toHaveTextContent('text');
    expect(within(blocks[0]!).getByText('1 line')).toBeVisible();
    expect(within(blocks[1]!).getByText('0 lines')).toBeVisible();
  });
});
