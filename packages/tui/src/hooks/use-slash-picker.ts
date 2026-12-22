import { type Dispatch, useCallback, useEffect, useRef } from 'react';
import type { Action } from '../app-action-type.js';
import type { AppProps } from '../app-props.js';
import type { State } from '../app-state.js';
import { buildSlashCommandMatches, slashPickerQuery } from '../slash-command-search.js';

interface SlashPickerOptions {
  state: State;
  slashRegistry: AppProps['slashRegistry'];
  dispatch: Dispatch<Action>;
  setDraft: (buffer: string, cursor: number) => void;
}

/** Synchronizes the slash menu with the active command token. */
export function useSlashPicker({
  state,
  slashRegistry,
  dispatch,
  setDraft,
}: SlashPickerOptions): () => void {
  // The draft the menu was last opened for. The menu closing while the draft
  // is unchanged means someone dismissed it (Esc, Ctrl+C, another panel), so
  // it stays closed until the draft changes.
  const openedForRef = useRef<string | null>(null);

  useEffect(() => {
    // Bash mode owns the whole buffer as a raw shell command — `/etc/hosts`
    // or `/ping` must NOT pop the slash menu there.
    if (state.bashMode) {
      openedForRef.current = null;
      if (state.slashPicker.open) dispatch({ type: 'slashPickerClose' });
      return;
    }
    const query = slashPickerQuery(state.buffer);
    if (query === undefined) {
      openedForRef.current = null;
      if (state.slashPicker.open) dispatch({ type: 'slashPickerClose' });
      return;
    }
    if (!state.slashPicker.open && openedForRef.current === state.buffer) return;
    openedForRef.current = state.buffer;
    const matches = buildSlashCommandMatches(slashRegistry.listWithOwner(), query);
    if (!state.slashPicker.open || state.slashPicker.query !== query) {
      dispatch({ type: 'slashPickerOpen', query, matches });
    }
  }, [
    state.buffer,
    state.bashMode,
    state.slashPicker.open,
    state.slashPicker.query,
    slashRegistry,
    dispatch,
  ]);

  return useCallback(() => {
    const { open, matches, selected } = state.slashPicker;
    if (!open || matches.length === 0) return;
    const picked = matches[selected];
    if (!picked) return;
    const command = picked.argsHint !== undefined ? `/${picked.name} ` : `/${picked.name}`;
    setDraft(command, command.length);
    dispatch({ type: 'slashPickerClose' });
  }, [state.slashPicker, setDraft, dispatch]);
}
