import type { Action, State } from './app-reducer.js';
import type { KeyEvent } from './components/input.js';
import {
  buildSettingsFilterState,
  focusedSettingsSearchField,
} from './components/settings-picker-filter.js';
import { pickerBackspace, pickerInputText } from './picker-text-input.js';

/** Search selects a field. Values change only after leaving search. */
export function routeSettingsSearchKey(
  picker: Pick<State['settingsPicker'], 'field' | 'filter'>,
  input: string,
  key: KeyEvent,
  isEnter: boolean,
  dispatch: (action: Action) => void,
  debouncedEnter: () => boolean,
): boolean {
  if (!picker.filter) {
    if (key.ctrl || key.meta || !input.startsWith('/')) return false;
    dispatch({ type: 'settingsFilterSet', filter: pickerInputText(input) });
    return true;
  }
  if (key.escape) {
    dispatch({ type: 'settingsFilterSet', filter: '' });
    return true;
  }
  if (key.ctrl || key.meta) return true;
  if (key.backspace) {
    dispatch({ type: 'settingsFilterSet', filter: pickerBackspace(picker.filter) });
    return true;
  }
  const delta =
    key.mouse?.kind === 'wheel'
      ? key.mouse.wheel > 0
        ? -1
        : 1
      : key.upArrow
        ? -1
        : key.downArrow
          ? 1
          : 0;
  if (isEnter || delta !== 0) {
    if (isEnter && debouncedEnter()) return true;
    const { filterActive, filteredFieldIndices: matches } = buildSettingsFilterState(picker.filter);
    const field = focusedSettingsSearchField(picker.field, matches);
    if (isEnter && (!filterActive || field !== undefined)) {
      if (field !== undefined) dispatch({ type: 'settingsFieldSet', field });
      dispatch({ type: 'settingsFilterSet', filter: '' });
    } else if (delta !== 0 && field !== undefined) {
      const index = (matches.indexOf(field) + delta + matches.length) % matches.length;
      dispatch({ type: 'settingsFieldSet', field: matches[index]! });
    }
    return true;
  }
  const text = pickerInputText(input);
  if (text) dispatch({ type: 'settingsFilterSet', filter: picker.filter + text });
  return true;
}
