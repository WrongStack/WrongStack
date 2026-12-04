// Accessibility contract for the composed `@` file-mention popup.
//
// The `$skill` and `#github` autocompletes expose `role="listbox"` /
// `role="option"` and hand their `listId` + `activeId` to the composer
// textarea's `aria-controls` / `aria-activedescendant` (see
// src/components/ChatInput/skill-mention-picker.tsx). The `@` file picker
// was the outlier: its rows were plain buttons with no programmatic
// selected state and no listbox role, so a screen-reader operator typing
// `@` was never told a list appeared, or which file Enter would insert
// (WCAG 2.2 SC 4.1.2 Name, Role, Value; APG listbox pattern).
//
// This file is both the before-proof and the permanent regression test:
// the same assertions fail on the unfixed component and pass after it.

import { act, fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const filesListeners = new Set<(message: unknown) => void>();
const listFiles = vi.fn();

const wsClient = {
  on: vi.fn((type: string, callback: (message: unknown) => void) => {
    if (type === 'files.list') filesListeners.add(callback);
    return () => {
      filesListeners.delete(callback);
    };
  }),
  listFiles,
};

vi.mock('@/lib/ws-client', () => ({ getWSClient: () => wsClient }));
vi.mock('@/hooks/useWebSocket', () => ({ useWebSocket: () => ({ client: wsClient }) }));

import { FilePicker } from '../../src/components/FilePicker.js';
import { useConfigStore } from '../../src/stores/config-store.js';

const FILES = ['src/alpha.ts', 'src/beta.ts'];

interface FileMentionListState {
  listId: string;
  activeId?: string | undefined;
}

/** The reply arrives only after the picker's 80 ms debounce set its query. */
async function deliverFiles(files: string[] = FILES) {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 150));
  });
  await act(async () => {
    for (const listener of filesListeners) {
      listener({ type: 'files.list', payload: { files, query: 'a' } });
    }
  });
}

describe('@ file-mention popup accessibility', () => {
  beforeEach(() => {
    filesListeners.clear();
    listFiles.mockClear();
    wsClient.on.mockClear();
    useConfigStore.setState({ wsUrl: 'ws://a11y.test' });
  });

  it('controls: renders the matching files and picks the clicked one', async () => {
    const onPick = vi.fn();
    render(<FilePicker query="a" onPick={onPick} onClose={vi.fn()} />);
    await deliverFiles();

    // Role-agnostic on purpose: this control must pass on the unfixed
    // component too, so it asserts rendering and the click contract only.
    expect(screen.getByText('src/alpha.ts')).toBeTruthy();
    expect(screen.getByText('src/beta.ts')).toBeTruthy();

    fireEvent.click(screen.getByText('src/alpha.ts'));
    expect(onPick).toHaveBeenCalledWith('src/alpha.ts');
  });

  it('exposes the popup as a named listbox whose active row is aria-selected', async () => {
    const onListStateChange = vi.fn<(state: FileMentionListState | null) => void>();
    render(
      <FilePicker
        query="a"
        onPick={vi.fn()}
        onClose={vi.fn()}
        onListStateChange={onListStateChange}
      />,
    );
    await deliverFiles();

    const listbox = screen.getByRole('listbox');
    expect(listbox.getAttribute('aria-label')).toBeTruthy();

    const options = screen.getAllByRole('option');
    expect(options).toHaveLength(2);
    expect(options[0]?.getAttribute('aria-selected')).toBe('true');
    expect(options[1]?.getAttribute('aria-selected')).toBe('false');

    // The keyboard cursor must move the programmatic selection with it.
    fireEvent.keyDown(window, { key: 'ArrowDown' });
    const afterMove = screen.getAllByRole('option');
    expect(afterMove[0]?.getAttribute('aria-selected')).toBe('false');
    expect(afterMove[1]?.getAttribute('aria-selected')).toBe('true');

    // The composer textarea can only announce the active row when the
    // picker reports a list id + the id of the active option.
    const lastState = onListStateChange.mock.calls.at(-1)?.[0] as FileMentionListState | null;
    expect(lastState).toBeTruthy();
    expect(lastState?.activeId).toBe(afterMove[1]?.id);
    expect(document.getElementById(String(lastState?.activeId))).toBe(afterMove[1]);
  });
});
