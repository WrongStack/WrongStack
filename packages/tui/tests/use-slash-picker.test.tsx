// @vitest-environment jsdom

import { act, renderHook } from '@testing-library/react';
import { useReducer } from 'react';
import { describe, expect, it } from 'vitest';
import { reducer } from '../src/app-reducer.js';
import { useSlashPicker } from '../src/hooks/use-slash-picker.js';
import { createTestState } from './helpers/create-test-state.js';

function mount() {
  const slashRegistry = {
    listWithOwner: () => [
      { cmd: { name: 'model', description: 'Pick a model' }, owner: 'core', fullName: 'model' },
    ],
  };
  return renderHook(() => {
    const [state, dispatch] = useReducer(reducer, createTestState());
    useSlashPicker({ state, dispatch, slashRegistry: slashRegistry as never, setDraft: () => {} });
    return { state, dispatch };
  });
}

type View = ReturnType<typeof mount>;
const type = (view: View, buffer: string) =>
  act(() => view.result.current.dispatch({ type: 'setBuffer', buffer, cursor: buffer.length }));
const isOpen = (view: View) => view.result.current.state.slashPicker.open;

describe('slash menu dismissal', () => {
  it('stays closed after Esc until the draft changes', () => {
    const view = mount();
    type(view, '/');
    expect(isOpen(view)).toBe(true);

    act(() => view.result.current.dispatch({ type: 'slashPickerClose' }));
    expect(isOpen(view)).toBe(false);

    type(view, '/m');
    expect(isOpen(view)).toBe(true);
  });

  it('opens again for the same text once the draft was cleared', () => {
    const view = mount();
    type(view, '/');
    act(() => view.result.current.dispatch({ type: 'slashPickerClose' }));
    type(view, '');
    type(view, '/');
    expect(isOpen(view)).toBe(true);
  });

  it('gives way to an F-key panel instead of rendering beside it', () => {
    const view = mount();
    type(view, '/');
    act(() => view.result.current.dispatch({ type: 'toggleMonitor' }));
    expect(view.result.current.state.monitorOpen).toBe(true);
    expect(isOpen(view)).toBe(false);
  });
});
