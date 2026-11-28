import { SETTINGS_FIELD_LABELS } from './settings-picker-constants.js';

export type SettingsPickerJumpMod = 'ctrl' | 'alt' | 'alt-shift';

export interface SettingsPickerJumpChord {
  /** The modifier that, combined with the letter, triggers the jump. */
  mod: SettingsPickerJumpMod;
  /** The lowercase letter that triggers the jump. */
  letter: string;
  /** Target row index. Must match the picker's actual field order. */
  field: number;
  /** Short label for the help overlay and any debug surfaces. */
  label: string;
}

export const SETTINGS_PICKER_JUMP_CHORDS: ReadonlyArray<SettingsPickerJumpChord> = Object.freeze([
  // Index / multi-diff ride Alt, not Ctrl: without the kitty keyboard
  // protocol a terminal sends Ctrl+I as Tab and Ctrl+M as Return, so those
  // chords never arrived (and Ctrl+M activated the focused row instead).
  { mod: 'alt', letter: 'i', field: 20, label: 'Index on session start' },
  { mod: 'alt', letter: 'm', field: 21, label: 'Multi-diff summary' },
  { mod: 'ctrl', letter: 'w', field: 22, label: 'Thinking word' },
  { mod: 'ctrl', letter: 'r', field: 17, label: 'Refine preview countdown' },
  { mod: 'ctrl', letter: 'e', field: 18, label: 'Refine' },
  { mod: 'ctrl', letter: 'n', field: 23, label: 'Reasoning mode' },
  { mod: 'ctrl', letter: 'l', field: 30, label: 'Max concurrent' },
  { mod: 'ctrl', letter: 'd', field: 34, label: 'Statusline' },
  { mod: 'alt', letter: 'a', field: 0, label: 'Default autonomy mode' },
  { mod: 'alt', letter: 'y', field: 3, label: 'YOLO mode' },
  { mod: 'alt', letter: 'c', field: 5, label: 'Completion chime' },
  { mod: 'alt', letter: 's', field: 6, label: 'Confirm before exit' },
  { mod: 'alt', letter: 't', field: 13, label: 'Token-saving mode' },
  { mod: 'alt', letter: 'x', field: 29, label: 'Context mode' },
  { mod: 'alt-shift', letter: 'l', field: 31, label: 'Log level' },
  { mod: 'alt-shift', letter: 'a', field: 32, label: 'Audit level' },
  { mod: 'alt-shift', letter: 'b', field: 33, label: 'Stream debug logging' },
  { mod: 'alt-shift', letter: 'g', field: 35, label: 'Config scope' },
  { mod: 'alt', letter: 'n', field: 36, label: 'Animation' },
  { mod: 'alt', letter: 'p', field: 40, label: 'Agent swarm panel' },
  { mod: 'alt', letter: 'r', field: 41, label: 'Pre-refine countdown' },
  { mod: 'alt-shift', letter: 's', field: 43, label: 'Show SAGE Memory Inject' },
  { mod: 'alt-shift', letter: 't', field: 44, label: 'SAGE Memory Inject threshold' },
  // Panel placement rows are addressed by name (for example,
  // `/settings project-switcher-placement sidebar`). The chord metadata is
  // also the canonical name registry for the slash-command lookup.
  { mod: 'alt-shift', letter: '1', field: 46, label: 'Project switcher placement' },
  { mod: 'alt-shift', letter: '2', field: 47, label: 'Fleet placement' },
  { mod: 'alt-shift', letter: '3', field: 48, label: 'Agents placement' },
  { mod: 'alt-shift', letter: '4', field: 49, label: 'Worktree placement' },
  { mod: 'alt-shift', letter: '5', field: 50, label: 'Plan placement' },
  { mod: 'alt-shift', letter: '6', field: 51, label: 'Todos placement' },
  { mod: 'alt-shift', letter: '7', field: 52, label: 'Queue placement' },
  { mod: 'alt-shift', letter: '8', field: 53, label: 'Process list placement' },
  { mod: 'alt-shift', letter: '9', field: 54, label: 'Goal placement' },
  { mod: 'alt-shift', letter: '0', field: 55, label: 'Sessions placement' },
  { mod: 'alt-shift', letter: 'c', field: 56, label: 'Coordinator placement' },
  { mod: 'alt-shift', letter: 'k', field: 57, label: 'Kanban placement' },
  { mod: 'alt-shift', letter: 'n', field: 58, label: 'Connections placement' },
  { mod: 'alt-shift', letter: 'v', field: 62, label: 'Tool result view' },
]);

/**
 * Picker row labels that differ from {@link SETTINGS_FIELD_LABELS}. The
 * canonical labels stay the `/settings <name>` slugs users already type;
 * these make the names shown on screen resolve too.
 */
const SETTINGS_FIELD_ROW_LABELS: ReadonlyArray<readonly [number, string]> = [
  [7, 'Next-step prediction'],
  [8, 'MCP servers'],
  [9, 'Plugins'],
  [10, 'Memory'],
  [11, 'Skills'],
  [14, 'Allow outside project'],
  [25, 'Preserve thinking'],
  [27, 'Auto-compact'],
];

/** Every settings field is searchable, including fields without a jump chord. */
export const SETTINGS_SEARCH_FIELDS = SETTINGS_FIELD_LABELS.map((label, field) => ({
  field,
  label:
    SETTINGS_PICKER_JUMP_CHORDS.find((chord) => chord.field === field)?.label ??
    SETTINGS_FIELD_ROW_LABELS.find(([index]) => index === field)?.[1] ??
    label,
}));

export function settingsPickerJumpField(
  mod: SettingsPickerJumpMod,
  letter: string,
): number | undefined {
  const lower = letter.toLowerCase();
  const chord = SETTINGS_PICKER_JUMP_CHORDS.find((c) => c.mod === mod && c.letter === lower);
  return chord?.field;
}

function settingsPickerSlug(label: string): string {
  return label.toLowerCase().replace(/\s+/g, '-');
}

export function settingsPickerJumpByName(name: string): number | undefined {
  const query = settingsPickerSlug(name);
  if (!query) return undefined;

  const exact = SETTINGS_PICKER_JUMP_CHORDS.find((c) => settingsPickerSlug(c.label) === query);
  if (exact) return exact.field;
  const canonical = SETTINGS_FIELD_LABELS.findIndex((label) => settingsPickerSlug(label) === query);
  if (canonical >= 0) return canonical;
  // The label a row shows in the picker, when it differs from the canonical
  // one — checked before the fuzzy passes so `/settings memory off` reaches
  // the "Memory" row rather than the first chord label containing "memory".
  for (const [field, label] of SETTINGS_FIELD_ROW_LABELS) {
    if (settingsPickerSlug(label) === query) return field;
  }

  const queryTokens = query.split('-');
  for (const c of SETTINGS_PICKER_JUMP_CHORDS) {
    const labelTokens = settingsPickerSlug(c.label).split('-');
    if (queryTokens.every((t, i) => labelTokens[i] === t)) {
      return c.field;
    }
  }

  for (const c of SETTINGS_PICKER_JUMP_CHORDS) {
    const labelTokens = settingsPickerSlug(c.label).split('-');
    if (labelTokens.some((t) => t === query || t.startsWith(`${query}-`))) {
      return c.field;
    }
  }

  const fallback = SETTINGS_FIELD_LABELS.findIndex((label) => {
    const tokens = settingsPickerSlug(label).split('-');
    return queryTokens.every((token, index) => tokens[index] === token) || tokens.includes(query);
  });
  return fallback >= 0 ? fallback : undefined;
}

export function settingsPickerJumpNames(): string[] {
  return [
    ...new Set([
      ...SETTINGS_PICKER_JUMP_CHORDS.map((c) => settingsPickerSlug(c.label)),
      ...SETTINGS_FIELD_LABELS.map(settingsPickerSlug),
    ]),
  ];
}
