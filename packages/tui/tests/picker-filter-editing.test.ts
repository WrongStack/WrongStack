import { describe, expect, it, vi } from 'vitest';
import { createInitialState } from '../src/app-initial-state.js';
import { EMPTY_KEY } from '../src/components/input.js';
import { tryAuthModelPickerKeys } from '../src/hooks/use-picker-keys-auth-model.js';
import { routePickerPaste } from '../src/hooks/use-picker-keys-paste.js';
import { tryToolsSettingsPickerKeys } from '../src/hooks/use-picker-keys-tools-settings.js';
import type { PickerKeysHost } from '../src/hooks/use-picker-keys-types.js';

const filters = [
  ['authPanel', 'filter', 'filter'],
  ['modelPicker', 'searchQuery', 'query'],
  ['themePicker', 'filter', 'text'],
  ['resourceMenu', 'filter', 'filter'],
  ['toolsPicker', 'filter', 'filter'],
  ['helpPanel', 'filter', 'filter'],
  ['memoryPanel', 'filter', 'filter'],
  ['statuslinePicker', 'filter', 'text'],
  ['projectPicker', 'filter', 'filter'],
] as const;

function fixture(panel: (typeof filters)[number][0], field: string, value: string) {
  const state = createInitialState({
    banner: false,
    model: 'test',
    cwd: '/project',
    restoredEntries: [],
    enhanceEnabled: false,
  });
  const active = {
    ...state[panel],
    open: true,
    filtering: true,
    view: 'catalog',
    step: 'model',
    [field]: value,
  };
  const dispatch = vi.fn<PickerKeysHost['dispatch']>();
  const partial: Partial<PickerKeysHost> = { state: { ...state, [panel]: active }, dispatch };
  const host = partial as PickerKeysHost;
  return { host, dispatch };
}

describe('filter editing', () => {
  it.each(['12', '2x'])('ignores a multi-key statusline shortcut %s', (input) => {
    const { host, dispatch } = fixture('statuslinePicker', 'filter', '');
    host.state.statuslinePicker.filtering = false;
    tryToolsSettingsPickerKeys(host, input, EMPTY_KEY, false, () => false);
    expect(dispatch).not.toHaveBeenCalled();
    tryToolsSettingsPickerKeys(host, '2', EMPTY_KEY, false, () => false);
    expect(dispatch).toHaveBeenCalledWith(
      expect.objectContaining({ type: 'statuslineSetLine', line: 2 }),
    );
  });

  it.each(filters)('%s accepts a typed Unicode character', (panel, field, output) => {
    const { host, dispatch } = fixture(panel, field, '');
    if (!tryAuthModelPickerKeys(host, '界', EMPTY_KEY, false, () => false)) {
      tryToolsSettingsPickerKeys(host, '界', EMPTY_KEY, false, () => false);
    }
    expect(dispatch).toHaveBeenCalledWith(expect.objectContaining({ [output]: '界' }));
  });
  it.each(filters)('%s backspaces one pasted grapheme', (panel, field, output) => {
    const { host, dispatch } = fixture(panel, field, 'a');
    const text = 'a👩‍💻';
    expect(routePickerPaste(host, '👩‍💻')).toBe(true);
    expect(dispatch).toHaveBeenLastCalledWith(expect.objectContaining({ [output]: text }));
    const next = fixture(panel, field, text);
    const key = { ...EMPTY_KEY, backspace: true };
    if (!tryAuthModelPickerKeys(next.host, '', key, false, () => false)) {
      tryToolsSettingsPickerKeys(next.host, '', key, false, () => false);
    }
    expect(next.dispatch).toHaveBeenCalledWith(expect.objectContaining({ [output]: 'a' }));
  });
});
