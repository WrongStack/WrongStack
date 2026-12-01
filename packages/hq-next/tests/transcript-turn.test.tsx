// @vitest-environment jsdom

import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import type { HqTranscriptEntry } from '@wrongstack/hq';
import { afterEach, describe, expect, it } from 'vitest';
import { TranscriptTurn } from '../src/features/transcript/turn';
import { TranscriptExpansionProvider } from '../src/hq/components/hq/transcript/expansion';
import { T0 } from './hq/fixtures/hq';

afterEach(cleanup);

describe('Transcript turns', () => {
  it('attributes messages to speakers, renders assistant Markdown and omits blank system notes', () => {
    const roster = new Map([['worker', 'Review agent']]);
    render(
      <>
        <TranscriptTurn entry={{ role: 'user', ts: T0, text: 'Review the notes' }} />
        <TranscriptTurn
          entry={{ role: 'assistant', ts: T0, text: '## Review finished', agentId: 'worker' }}
          agentNames={roster}
        />
        <TranscriptTurn entry={{ role: 'system', ts: T0, text: 'Session restored' }} />
        <TranscriptTurn entry={{ role: 'system', ts: T0, text: '  ' }} />
        <TranscriptTurn entry={{ role: 'error', ts: T0, text: 'Session ended unexpectedly' }} />
      </>,
    );

    expect(screen.getAllByTestId('transcript-turn')).toHaveLength(4);
    expect(screen.getByText(/^You ·/)).toBeVisible();
    expect(screen.getByText('Review the notes')).toBeVisible();
    expect(screen.getByText(/^Review agent ·/)).toBeVisible();
    expect(screen.getByRole('heading', { name: 'Review finished' })).toBeVisible();
    expect(screen.getByText(/^Session restored ·/)).toBeVisible();
    expect(screen.getByText(/^Error ·/)).toBeVisible();
    expect(screen.getByText('Session ended unexpectedly')).toBeVisible();
  });

  it('remembers an expanded thought when its row unmounts and mounts again', () => {
    const entry: HqTranscriptEntry = {
      role: 'thinking',
      ts: T0,
      text: '\nPlanning the review\n\n**Check the draft**',
    };
    const turn = (visible: boolean, key = 'thought-1') => (
      <TranscriptExpansionProvider>
        {visible && <TranscriptTurn entry={entry} turnKey={key} />}
      </TranscriptExpansionProvider>
    );

    const { rerender } = render(turn(true));
    const thought = screen.getByRole('button', { name: /^Thought/ });
    expect(thought).toHaveAttribute('aria-expanded', 'false');
    expect(within(thought).getByText('Planning the review')).toBeVisible();
    expect(screen.queryByText('Check the draft')).toBeNull();
    fireEvent.click(thought);
    expect(screen.getByText('Check the draft')).toBeVisible();
    rerender(turn(false));
    expect(screen.queryByRole('button')).toBeNull();
    rerender(turn(true));
    expect(screen.getByRole('button', { name: 'Thought' })).toHaveAttribute(
      'aria-expanded',
      'true',
    );
    expect(screen.getByText('Check the draft')).toBeVisible();
    rerender(turn(true, 'thought-2'));
    expect(screen.getByRole('button', { name: /^Thought/ })).toHaveAttribute(
      'aria-expanded',
      'false',
    );
    expect(screen.queryByText('Check the draft')).toBeNull();
  });

  it('updates a running tool row to a failed tool with expandable input and output', () => {
    const entry: HqTranscriptEntry = {
      role: 'tool',
      ts: T0,
      tool: 'read_file',
      toolInput: JSON.stringify({ path: 'example.md' }),
      text: '',
    };
    const { rerender } = render(<TranscriptTurn entry={entry} />);
    expect(screen.getByTitle('Running')).toBeVisible();
    const tool = screen.getByRole('button', { name: /^read_file/ });
    fireEvent.click(tool);
    expect(screen.getByText('Input')).toBeVisible();
    expect(screen.getByText(/"path": "example.md"/)).toBeVisible();
    expect(screen.getByText('No output.')).toBeVisible();

    rerender(
      <TranscriptTurn
        entry={{ ...entry, role: 'error', text: 'File unavailable', durationMs: 125 }}
      />,
    );
    const failed = screen.getByTestId('transcript-turn');
    expect(within(failed).queryByTitle('Running')).toBeNull();
    expect(within(failed).getByLabelText('Failed')).toBeVisible();
    expect(within(failed).getByText('125ms')).toBeVisible();
    expect(within(failed).getByText('File unavailable')).toBeVisible();
    expect(within(failed).getByRole('button', { name: 'Copy output' })).toBeEnabled();
    fireEvent.click(within(failed).getByRole('button', { name: /^read_file/ }));
    expect(screen.queryByText('File unavailable')).toBeNull();
  });

  it('shows a completed checklist and a file edit with a compact result', () => {
    render(
      <>
        <TranscriptTurn
          entry={{
            ts: T0,
            role: 'tool',
            tool: 'TodoWrite',
            text: '',
            durationMs: 15,
            toolInput: JSON.stringify({
              todos: [
                { content: 'Read brief', status: 'completed' },
                { content: 'Draft changes', status: 'in_progress' },
                { content: 'Review changes', status: 'pending' },
              ],
            }),
          }}
        />
        <TranscriptTurn
          entry={{
            ts: T0,
            role: 'tool',
            tool: 'edit_file',
            text: 'File updated\nVerbose edit details',
            durationMs: 12,
            toolInput: JSON.stringify({
              path: 'notes.txt',
              old_string: 'Draft text',
              new_string: 'Reviewed text',
            }),
          }}
        />
      </>,
    );
    fireEvent.click(screen.getByRole('button', { name: /^TodoWrite/ }));
    expect(screen.getByText('Plan · 1 of 3 done')).toBeVisible();
    expect(screen.getByText('Read brief')).toBeVisible();
    expect(screen.getByText('Draft changes')).toBeVisible();
    expect(screen.getByText('Review changes')).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: /^edit_file/ }));
    expect(screen.getByText('Draft text')).toBeVisible();
    expect(screen.getByText('Reviewed text')).toBeVisible();
    expect(screen.getByText('File updated')).toBeVisible();
    expect(screen.queryByText('Verbose edit details')).toBeNull();
  });
});
