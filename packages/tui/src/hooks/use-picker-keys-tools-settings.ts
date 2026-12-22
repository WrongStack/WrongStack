import type { KeyEvent } from '../components/input.js';
import { filterResourceMenuItems } from '../components/resource-menu.js';
import { settingsPickerJumpField } from '../components/settings-picker.js';
import {
  adjacentSettingsSectionField,
  settingsPageKeyField,
} from '../components/settings-picker-sections.js';
import { pickerBackspace, pickerInputText } from '../picker-text-input.js';
import { routeSettingsSearchKey } from '../settings-search-keys.js';
import { tryBrainStatuslinePickerKeys } from './use-picker-keys-brain-statusline.js';
import { tryNavigationPickerKeys } from './use-picker-keys-navigation.js';
import type { PickerKeysHost } from './use-picker-keys-types.js';

export function tryToolsSettingsPickerKeys(
  host: PickerKeysHost,
  input: string,
  key: KeyEvent,
  isEnter: boolean,
  debouncedEnter: (host: PickerKeysHost) => boolean,
): boolean {
  const { state, dispatch } = host;

  // ── Shared operational resource menu ──────────────────────
  if (state.resourceMenu.open) {
    if (key.ctrl || key.meta) return true;
    const pending = state.resourceMenu.pendingAction;
    if (pending) {
      if (input.toLowerCase() === 'y') {
        dispatch({ type: 'resourceMenuClose' });
        host.submit?.(pending.command);
      } else if (input.toLowerCase() === 'n' || key.escape) {
        dispatch({ type: 'resourceMenuConfirm', action: undefined });
      }
      return true;
    }
    if (state.resourceMenu.filtering) {
      if (key.escape) {
        dispatch({ type: 'resourceMenuFilter', filter: '', active: false });
      } else if (isEnter) {
        dispatch({
          type: 'resourceMenuFilter',
          filter: state.resourceMenu.filter,
          active: false,
        });
      } else if (key.backspace) {
        dispatch({
          type: 'resourceMenuFilter',
          filter: state.resourceMenu.filter.slice(0, -1),
          active: true,
        });
      } else if (input && !key.ctrl && !key.meta) {
        dispatch({
          type: 'resourceMenuFilter',
          filter: state.resourceMenu.filter + input,
          active: true,
        });
      }
      return true;
    }
    if (input === '/') {
      dispatch({ type: 'resourceMenuFilter', filter: '', active: true });
      return true;
    }
    if (key.escape) {
      dispatch({ type: 'resourceMenuClose' });
      return true;
    }
    if (key.mouse?.kind === 'wheel' || key.upArrow || key.downArrow) {
      const delta =
        key.mouse?.kind === 'wheel' ? (key.mouse.wheel > 0 ? -1 : 1) : key.upArrow ? -1 : 1;
      dispatch({ type: 'resourceMenuMove', delta });
      return true;
    }
    const item = state.resourceMenu.snapshot
      ? filterResourceMenuItems(state.resourceMenu.snapshot, state.resourceMenu.filter)[
          state.resourceMenu.selected
        ]
      : undefined;
    const action = isEnter
      ? item?.actions?.[0]
      : item?.actions?.find((candidate) => candidate.key.toLowerCase() === input.toLowerCase());
    if (action) {
      if (debouncedEnter(host)) return true;
      if (action.confirm) {
        dispatch({ type: 'resourceMenuConfirm', action });
      } else {
        dispatch({ type: 'resourceMenuClose' });
        host.submit?.(action.command);
      }
      return true;
    }
    return true;
  }

  // ── Design picker ─────────────────────────────────────────
  if (state.designPicker.open) {
    if (key.ctrl || key.meta) return true;
    if (key.escape) {
      dispatch({ type: 'designPickerClose' });
      return true;
    }
    if (key.mouse?.kind === 'wheel') {
      dispatch({ type: 'designPickerMove', delta: key.mouse.wheel > 0 ? -1 : 1 });
      return true;
    }
    if (key.upArrow) {
      dispatch({ type: 'designPickerMove', delta: -1 });
      return true;
    }
    if (key.downArrow) {
      dispatch({ type: 'designPickerMove', delta: 1 });
      return true;
    }
    if (key.leftArrow || key.rightArrow) {
      const stacks = ['web', 'react-native', 'flutter', 'swiftui', 'compose'];
      const cur = stacks.indexOf(state.designPicker.stack);
      const delta = key.rightArrow ? 1 : -1;
      const next = stacks[(cur + delta + stacks.length) % stacks.length] ?? 'web';
      dispatch({ type: 'designPickerStack', stack: next });
      return true;
    }
    if (isEnter) {
      if (debouncedEnter(host)) return true;
      const kit = state.designPicker.kits[state.designPicker.selected];
      const stack = state.designPicker.stack;
      dispatch({ type: 'designPickerClose' });
      if (kit) host.submit?.(`/design ${kit.id} ${stack}`);
      return true;
    }
    return true;
  }

  // ── Prompt picker ──────────────────────────────────────────
  if (state.promptPicker.open) {
    if (key.ctrl || key.meta) return true;
    if (input === '1' || input === '2' || input === '3') {
      dispatch({
        type: 'promptPickerLevel',
        level: input === '1' ? 'simple' : input === '2' ? 'detailed' : 'advanced',
      });
      return true;
    }
    if (key.escape) {
      dispatch({ type: 'promptPickerClose' });
      return true;
    }
    if (key.mouse?.kind === 'wheel') {
      dispatch({ type: 'promptPickerMove', delta: key.mouse.wheel > 0 ? -1 : 1 });
      return true;
    }
    if (key.upArrow) {
      dispatch({ type: 'promptPickerMove', delta: -1 });
      return true;
    }
    if (key.downArrow) {
      dispatch({ type: 'promptPickerMove', delta: 1 });
      return true;
    }
    if (key.leftArrow) {
      dispatch({ type: 'promptPickerCategory', delta: -1 });
      return true;
    }
    if (key.rightArrow) {
      dispatch({ type: 'promptPickerCategory', delta: 1 });
      return true;
    }
    if (input.toLowerCase() === 'f') {
      host.onPromptPickerFavorite?.();
      return true;
    }
    if (input.toLowerCase() === 'e') {
      host.onPromptPickerEdit?.();
      return true;
    }
    if (isEnter) {
      if (debouncedEnter(host)) return true;
      host.onPromptPickerEnter?.();
      return true;
    }
    return true;
  }

  // ── Resume picker ─────────────────────────────────────────
  if (state.resumePicker.open) {
    if (key.ctrl || key.meta) return true;
    if (key.escape) {
      dispatch({ type: 'resumePickerClose' });
      return true;
    }
    if (key.mouse?.kind === 'wheel') {
      dispatch({ type: 'resumePickerMove', delta: key.mouse.wheel > 0 ? -1 : 1 });
      return true;
    }
    if (key.upArrow) {
      dispatch({ type: 'resumePickerMove', delta: -1 });
      return true;
    }
    if (key.downArrow) {
      dispatch({ type: 'resumePickerMove', delta: 1 });
      return true;
    }
    if (isEnter) {
      if (debouncedEnter(host)) return true;
      host.inputGateRef.current = true;
      try {
        if (!state.resumePicker.busy) {
          void host.onResumePickerEnter?.();
        }
      } finally {
        host.inputGateRef.current = false;
      }
      return true;
    }
    return true;
  }

  // ── Settings picker ───────────────────────────────────────
  if (state.settingsPicker.open) {
    const sp = state.settingsPicker;
    if (sp.thinkingWordEditing) {
      if (key.ctrl || key.meta) return true;
      if (key.escape) {
        dispatch({ type: 'settingsThinkingEditCancel' });
        return true;
      }
      if (isEnter) {
        if (debouncedEnter(host)) return true;
        dispatch({ type: 'settingsThinkingEditCommit' });
        return true;
      }
      if (key.backspace) {
        dispatch({
          type: 'settingsThinkingEditChange',
          draft: pickerBackspace(sp.thinkingWordDraft),
        });
        return true;
      }
      if (pickerInputText(input)) {
        dispatch({
          type: 'settingsThinkingEditChange',
          draft: sp.thinkingWordDraft + pickerInputText(input),
        });
        return true;
      }
      return true;
    }
    // WrongProxy URL (field 60) text-edit branch. Mirrors the
    // `thinkingWordEditing` block above: printable chars append to the
    // draft, Enter commits (validated by `new URL` in the reducer),
    // Escape cancels, Backspace deletes one char. The Start action
    // was already wired by `use-app-picker-keys.ts:337` on Enter at
    // the row; this branch handles the keystrokes while editing.
    if (sp.wrongProxyUrlEditing) {
      if (key.ctrl || key.meta) return true;
      if (key.escape) {
        dispatch({ type: 'settingsWrongProxyUrlEditCancel' });
        return true;
      }
      if (isEnter) {
        if (debouncedEnter(host)) return true;
        dispatch({ type: 'settingsWrongProxyUrlEditCommit' });
        return true;
      }
      if (key.backspace) {
        dispatch({
          type: 'settingsWrongProxyUrlEditChange',
          draft: pickerBackspace(sp.wrongProxyUrlDraft),
        });
        return true;
      }
      if (pickerInputText(input)) {
        dispatch({
          type: 'settingsWrongProxyUrlEditChange',
          draft: sp.wrongProxyUrlDraft + pickerInputText(input),
        });
        return true;
      }
      return true;
    }
    if (key.ctrl && input === 's') {
      dispatch({ type: 'settingsClose' });
      return true;
    }
    if (routeSettingsSearchKey(sp, input, key, isEnter, dispatch, () => debouncedEnter(host))) {
      return true;
    }
    if (key.escape) {
      dispatch({ type: 'settingsClose' });
      return true;
    }
    if (key.mouse?.kind === 'wheel') {
      dispatch({ type: 'settingsFieldMove', delta: key.mouse.wheel > 0 ? -1 : 1 });
      return true;
    }
    if (input && input.length === 1 && (key.ctrl || key.meta)) {
      const mod: 'ctrl' | 'alt' | 'alt-shift' = key.ctrl ? 'ctrl' : key.shift ? 'alt-shift' : 'alt';
      const field = settingsPickerJumpField(mod, input);
      if (field !== undefined) {
        dispatch({ type: 'settingsFieldSet', field });
        return true;
      }
    }
    if (key.ctrl || key.meta) return true;
    if (key.tab) {
      dispatch({
        type: 'settingsFieldSet',
        field: adjacentSettingsSectionField(sp.field, key.shift ? -1 : 1),
      });
      return true;
    }
    const pageField = settingsPageKeyField(sp.field, key);
    if (pageField !== undefined) {
      dispatch({ type: 'settingsFieldSet', field: pageField });
      return true;
    }
    if (key.upArrow) {
      dispatch({ type: 'settingsFieldMove', delta: -1 });
      return true;
    }
    if (key.downArrow) {
      dispatch({ type: 'settingsFieldMove', delta: 1 });
      return true;
    }
    if (key.leftArrow) {
      dispatch({ type: 'settingsValueChange', delta: -1 });
      return true;
    }
    if (key.rightArrow) {
      dispatch({ type: 'settingsValueChange', delta: 1 });
      return true;
    }
    // Mouse clicks must not change settings — only ←/→ arrows.
    if (key.mouse) return true;
    if (isEnter) {
      if (debouncedEnter(host)) return true;
      host.onSettingsPickerEnter?.();
      return true;
    }
    return true;
  }

  // ── Plugin picker ─────────────────────────────────────────
  if (state.pluginPicker.open) {
    if (key.ctrl || key.meta) return true;
    if (key.escape) {
      dispatch({ type: 'pluginPickerClose' });
      return true;
    }
    if (key.mouse?.kind === 'wheel') {
      dispatch({ type: 'pluginPickerMove', delta: key.mouse.wheel > 0 ? -1 : 1 });
      return true;
    }
    if (key.upArrow) {
      dispatch({ type: 'pluginPickerMove', delta: -1 });
      return true;
    }
    if (key.downArrow) {
      dispatch({ type: 'pluginPickerMove', delta: 1 });
      return true;
    }
    // Mouse clicks must not change selections / toggle plugins — only Enter / ← / → keys.
    if (key.mouse) return true;
    if (key.leftArrow || key.rightArrow || isEnter) {
      if (debouncedEnter(host)) return true;
      void host.onPluginPickerToggle?.();
      return true;
    }
    return true;
  }

  // ── MCP server picker ──────────────────────────────────────
  if (state.mcpPicker.open) {
    if (state.mcpPicker.busy) {
      if (key.escape) dispatch({ type: 'mcpPickerClose' });
      return true;
    }
    const editor = state.mcpPicker.editor;
    if (editor) {
      if (key.escape || (editor.mode === 'remove' && input.toLowerCase() === 'n')) {
        dispatch({ type: 'mcpPickerEditor' });
      } else if (editor.mode === 'remove') {
        if (input.toLowerCase() === 'y') void host.onMcpPickerSave?.();
      } else if (isEnter) {
        if (!debouncedEnter(host)) void host.onMcpPickerSave?.();
      } else if (key.tab || key.downArrow || key.upArrow) {
        const first = editor.mode === 'edit' ? 1 : 0;
        const count = 4 - first;
        dispatch({
          type: 'mcpPickerEditor',
          editor: {
            ...editor,
            field:
              first + ((editor.field - first + (key.upArrow || key.shift ? count - 1 : 1)) % count),
          },
        });
      } else {
        const field = (['name', 'transport', 'target', 'args'] as const)[editor.field]!;
        const value =
          key.ctrl && input.toLowerCase() === 'u'
            ? ''
            : key.backspace
              ? pickerBackspace(editor[field])
              : !key.ctrl && !key.meta
                ? editor[field] + pickerInputText(input)
                : editor[field];
        dispatch({ type: 'mcpPickerEditor', editor: { ...editor, [field]: value } });
      }
      return true;
    }
    if (key.ctrl || key.meta) return true;
    const mode =
      input.toLowerCase() === 'a'
        ? 'add'
        : input.toLowerCase() === 'e'
          ? 'edit'
          : input.toLowerCase() === 'd'
            ? 'remove'
            : undefined;
    if (mode) {
      const item = mode === 'add' ? undefined : state.mcpPicker.items[state.mcpPicker.selected];
      if (mode !== 'add' && !item) return true;
      if (item?.sessionOnly) {
        dispatch({
          type: 'mcpPickerHint',
          text: 'Session only: change the launch configuration instead.',
        });
        return true;
      }
      dispatch({
        type: 'mcpPickerEditor',
        editor: {
          mode,
          field: mode === 'edit' ? 1 : 0,
          name: item?.name ?? '',
          transport: item?.transport ?? 'stdio',
          target: item?.transport === 'stdio' ? (item.command ?? '') : (item?.url ?? ''),
          args: JSON.stringify(item?.args ?? []),
        },
      });
      return true;
    }
    if (key.escape) {
      dispatch({ type: 'mcpPickerClose' });
      return true;
    }
    if (key.mouse?.kind === 'wheel') {
      dispatch({ type: 'mcpPickerMove', delta: key.mouse.wheel > 0 ? -1 : 1 });
      return true;
    }
    if (key.upArrow) {
      dispatch({ type: 'mcpPickerMove', delta: -1 });
      return true;
    }
    if (key.downArrow) {
      dispatch({ type: 'mcpPickerMove', delta: 1 });
      return true;
    }
    if (input === 'r' || input === 'R') {
      void host.onMcpPickerRestart?.();
      return true;
    }
    if (key.leftArrow || key.rightArrow || isEnter) {
      if (debouncedEnter(host)) return true;
      void host.onMcpPickerToggle?.();
      return true;
    }
    return true;
  }

  // ── Tools picker (filter, toggle enable/disable) ──────────
  if (state.toolsPicker.open) {
    if (key.ctrl || key.meta) return true;
    if (key.escape) {
      if (state.toolsPicker.filter) {
        dispatch({ type: 'toolsPickerFilter', filter: '' });
      } else {
        dispatch({ type: 'toolsPickerClose' });
      }
      return true;
    }
    if (key.mouse?.kind === 'wheel') {
      dispatch({ type: 'toolsPickerMove', delta: key.mouse.wheel > 0 ? -1 : 1 });
      return true;
    }
    if (key.upArrow) {
      dispatch({ type: 'toolsPickerMove', delta: -1 });
      return true;
    }
    if (key.downArrow) {
      dispatch({ type: 'toolsPickerMove', delta: 1 });
      return true;
    }
    if (key.leftArrow || key.rightArrow || isEnter) {
      if (debouncedEnter(host)) return true;
      void host.onToolsPickerToggle?.();
      return true;
    }
    if (input && input.length === 1 && input.charCodeAt(0) >= 0x20 && input.charCodeAt(0) < 0x7f) {
      dispatch({ type: 'toolsPickerFilter', filter: (state.toolsPicker.filter ?? '') + input });
      return true;
    }
    if (key.backspace) {
      const cur = state.toolsPicker.filter ?? '';
      dispatch({ type: 'toolsPickerFilter', filter: cur.length > 0 ? cur.slice(0, -1) : '' });
      return true;
    }
    return true;
  }

  // ── Help panel (slash command browser) ─────────────────────
  if (state.helpPanel.open) {
    if (key.escape) {
      dispatch({ type: 'helpClose' });
      return true;
    }
    // Mouse clicks do not execute or run anything: help panel is purely informational
    if (key.mouse?.kind === 'press' || key.mouse?.kind === 'release') {
      return true;
    }
    if (key.mouse?.kind === 'wheel') {
      // If mouse wheel is positioned on the right half (detailed help column), scroll detail
      if (key.mouse.x > 30) {
        dispatch({ type: 'helpScrollDetail', delta: key.mouse.wheel > 0 ? -2 : 2 });
      } else {
        dispatch({ type: 'helpMove', delta: key.mouse.wheel > 0 ? -1 : 1 });
      }
      return true;
    }
    if (key.pageUp) {
      dispatch({ type: 'helpScrollDetail', delta: -5 });
      return true;
    }
    if (key.pageDown) {
      dispatch({ type: 'helpScrollDetail', delta: 5 });
      return true;
    }
    if (key.shift && key.upArrow) {
      dispatch({ type: 'helpScrollDetail', delta: -1 });
      return true;
    }
    if (key.shift && key.downArrow) {
      dispatch({ type: 'helpScrollDetail', delta: 1 });
      return true;
    }
    if (key.ctrl && (input === 'u' || input === 'U')) {
      dispatch({ type: 'helpScrollDetail', delta: -5 });
      return true;
    }
    if (key.ctrl && (input === 'd' || input === 'D')) {
      dispatch({ type: 'helpScrollDetail', delta: 5 });
      return true;
    }
    if (key.upArrow) {
      dispatch({ type: 'helpMove', delta: -1 });
      return true;
    }
    if (key.downArrow) {
      dispatch({ type: 'helpMove', delta: 1 });
      return true;
    }
    if (key.backspace && state.helpPanel.filter) {
      dispatch({ type: 'helpFilter', filter: state.helpPanel.filter.slice(0, -1) });
      return true;
    }
    if (input && input.length === 1 && input.charCodeAt(0) >= 0x20 && input.charCodeAt(0) < 0x7f) {
      dispatch({ type: 'helpFilter', filter: state.helpPanel.filter + input });
      return true;
    }
    if (isEnter) {
      // Enter is intentionally disabled: help is purely informational, not a launcher
      return true;
    }
    return true;
  }
  if (tryBrainStatuslinePickerKeys(host, input, key, isEnter, debouncedEnter)) return true;

  return tryNavigationPickerKeys(host, input, key, isEnter, debouncedEnter);
}
