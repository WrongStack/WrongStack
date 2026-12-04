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
