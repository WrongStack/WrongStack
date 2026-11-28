import { describe, expect, it } from 'vitest';
import {
  type PanelLauncherAction,
  type PanelLauncherState,
  panelLauncherEntries,
  updatePanelLauncher,
} from '../src/panel-launcher.js';

/**
 * `selected` is an index into the CURRENT search results, not into the static
 * panel table: the key router resolves Enter as
 * `panelLauncherEntries(query)[selected]`
 * (src/hooks/use-picker-keys-navigation.ts:180) and renders the highlight from
 * the same filtered list (src/components/f-key-picker.tsx:22). If the selection
 * and the filtered list drift apart, Enter either opens a panel the user did
 * not pick or — with a narrower query — resolves `undefined` and silently does
 * nothing.
 *
 * These tests pin that pairing across the launcher's own transitions instead of
 * trusting a single rendered frame with `selected: 0`.
 */

const open = (query = ''): PanelLauncherState => ({ open: true, selected: 0, query });

function apply(state: PanelLauncherState, ...actions: PanelLauncherAction[]): PanelLauncherState {
  return actions.reduce(updatePanelLauncher, state);
}

/** The entry Enter would open for `state`, mirroring the key router. */
function resolved(state: PanelLauncherState) {
  return panelLauncherEntries(state.query)[state.selected];
}

describe('panel launcher selection indexes the filtered list', () => {
  it('opens with the first entry of the full table selected', () => {
    const opened = updatePanelLauncher(open(), { type: 'fKeyPickerOpen' });
    expect(opened.selected).toBe(0);
    expect(resolved(opened)?.key).toBe(panelLauncherEntries('')[0]?.key);
  });

  it('resets a deep selection to the first match when a query is typed', () => {
    // The user navigated to the 13th row, then narrowed the list to one row.
    const before = { open: true, selected: 12, query: '' };
    const after = apply(before, { type: 'fKeyPickerSearch', query: 'kanban' });

    expect(panelLauncherEntries('kanban')).toHaveLength(1);
    expect(after.selected).toBe(0);
    // The stale index would have resolved past the end of the results.
    expect(panelLauncherEntries('kanban')[before.selected]).toBeUndefined();
    expect(resolved(after)?.key).toBe(12);
  });

  it('wraps moves inside the search results, not the full table', () => {
    const filtered = panelLauncherEntries('work');
    expect(filtered.length).toBeGreaterThan(1);
    expect(filtered.length).toBeLessThan(panelLauncherEntries('').length);

    const first = open('work');
    const backwards = apply(first, { type: 'fKeyPickerMove', delta: -1 });
    // Wrapping up from the first result lands on the LAST VISIBLE result; using
    // the unfiltered table size here would skip past the end of the results.
    expect(backwards.selected).toBe(filtered.length - 1);
    expect(resolved(backwards)).toBe(filtered[filtered.length - 1]);

    const wrappedDown = apply(
      { open: true, selected: filtered.length - 1, query: 'work' },
      { type: 'fKeyPickerMove', delta: 1 },
    );
    expect(wrappedDown.selected).toBe(0);
    expect(resolved(wrappedDown)).toBe(filtered[0]);
  });

  it('keeps the selection resolvable across a typed query, moves, and clearing', () => {
    // Whole journey in one state, the way a PTY delivers it: type, walk, clear.
    let state = open();
    for (const query of ['w', 'wo', 'work']) {
      state = apply(state, { type: 'fKeyPickerSearch', query });
      expect(state.selected).toBe(0);
      expect(resolved(state)).toBe(panelLauncherEntries(query)[0]);
    }
    state = apply(
      state,
      { type: 'fKeyPickerMove', delta: 1 },
      { type: 'fKeyPickerMove', delta: 1 },
      { type: 'fKeyPickerMove', delta: -1 },
    );
    const filtered = panelLauncherEntries('work');
    expect(state.selected).toBe(1);
    expect(resolved(state)).toBe(filtered[1]);

    // Esc-clearing the query restores the full table and first-row focus.
    state = apply(state, { type: 'fKeyPickerSearch', query: '' });
    expect(state.selected).toBe(0);
    expect(resolved(state)).toBe(panelLauncherEntries('')[0]);
  });

  it('stays in range when the query matches nothing', () => {
    // No match is a normal state (the picker keeps rendering the search box);
    // the selection must stay a harmless 0 rather than drift to a stale row.
    let state = apply(
      { open: true, selected: 9, query: '' },
      { type: 'fKeyPickerSearch', query: 'zzz' },
    );
    expect(panelLauncherEntries('zzz')).toHaveLength(0);
    expect(state.selected).toBe(0);

    state = apply(
      state,
      { type: 'fKeyPickerMove', delta: 1 },
      { type: 'fKeyPickerMove', delta: -1 },
    );
    expect(state.selected).toBe(0);
    expect(resolved(state)).toBeUndefined();
  });

  it('bounds a pasted query and keeps the selection valid for it', () => {
    const pasted = 'x'.repeat(200);
    const state = apply(
      { open: true, selected: 6, query: '' },
      {
        type: 'fKeyPickerSearch',
        query: pasted,
      },
    );
    expect(state.query).toHaveLength(120);
    expect(state.selected).toBe(0);
    expect(resolved(state)).toBe(panelLauncherEntries(state.query)[0]);
  });
});
