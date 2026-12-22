import type { KeyEvent } from './input.js';
import { SETTINGS_FIELD_COUNT } from './settings-picker-constants.js';

/** First field in each section, in the order of the settings reducer. */
export const SETTINGS_SECTIONS: readonly { start: number; title: string }[] = [
  { start: 0, title: 'Autonomy' },
  { start: 2, title: 'UX' },
  { start: 8, title: 'Features' },
  { start: 15, title: 'Tools' },
  { start: 22, title: 'Reasoning' },
  { start: 27, title: 'Context' },
  { start: 30, title: 'Fleet' },
  { start: 31, title: 'Logging' },
  { start: 33, title: 'Debug' },
  { start: 37, title: 'Safety' },
  { start: 39, title: 'Display' },
  { start: 46, title: 'Panels' },
  { start: 59, title: 'Integrations' },
  { start: 61, title: 'Layout' },
  { start: 63, title: 'Agent guidance' },
  { start: 65, title: 'Startup' },
  { start: 67, title: 'Selection' },
  { start: 68, title: 'Prompt files' },
];

export function settingsSectionIndex(field: number): number {
  return Math.max(
    0,
    SETTINGS_SECTIONS.findLastIndex((section) => section.start <= field),
  );
}

export function adjacentSettingsSectionField(field: number, delta: -1 | 1): number {
  const count = SETTINGS_SECTIONS.length;
  const index = (settingsSectionIndex(field) + delta + count) % count;
  return SETTINGS_SECTIONS[index]!.start;
}

/** Rows moved by one PgUp/PgDn. */
const SETTINGS_PAGE = 10;

/** Field reached by PgUp/PgDn/Home/End, or undefined for any other key. Stops at both ends. */
export function settingsPageKeyField(
  field: number,
  key: Pick<KeyEvent, 'pageUp' | 'pageDown' | 'home' | 'end'>,
): number | undefined {
  const last = SETTINGS_FIELD_COUNT - 1;
  if (key.pageUp) return Math.max(0, field - SETTINGS_PAGE);
  if (key.pageDown) return Math.min(last, field + SETTINGS_PAGE);
  if (key.home) return 0;
  if (key.end) return last;
  return undefined;
}
