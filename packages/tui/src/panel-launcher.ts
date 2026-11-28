import type { Action } from './app-action-type.js';
import type { KeyEvent } from './components/input.js';
import { F_KEY_PANEL_ENTRIES, type FKeyPanelEntry } from './f-key-panels.js';

const categories = ['Workspace', 'Work', 'Agents', 'System'] as const;
type Category = (typeof categories)[number];
const launcherLabels: Partial<Record<number, readonly [name: string, category: Category]>> = {
  0: ['Connections', 'System'],
  1: ['Projects', 'Workspace'],
  2: ['Fleet', 'Agents'],
  3: ['Agents', 'Agents'],
  4: ['Worktrees', 'Workspace'],
  5: ['Plan', 'Work'],
  6: ['Tasks', 'Work'],
  7: ['Queue', 'Work'],
  8: ['Processes', 'System'],
  9: ['Goal', 'Work'],
  10: ['Sessions', 'Workspace'],
  11: ['Coordinator', 'Agents'],
  12: ['Kanban board', 'Work'],
};

type LauncherEntry = FKeyPanelEntry & { name: string; category: Category };
const entries: LauncherEntry[] = F_KEY_PANEL_ENTRIES.map((entry) => {
  const [name, category] = launcherLabels[entry.key] ?? [entry.label, 'System'];
  return { ...entry, name, category };
}).sort((a, b) => categories.indexOf(a.category) - categories.indexOf(b.category));

export function panelLauncherEntries(query = ''): readonly LauncherEntry[] {
  const terms = query.trim().toLowerCase().split(/\s+/u);
  if (!terms[0]) return entries;
  return entries.filter((entry) => {
    const text =
      `${entry.name} ${entry.label} ${entry.category} ${entry.helpKeys} ${entry.helpDescription}`.toLowerCase();
    return terms.every((term) => text.includes(term));
  });
}

export interface PanelLauncherState {
  open: boolean;
  selected: number;
  query?: string | undefined;
}

export type PanelLauncherAction = Extract<
  Action,
  {
    type: 'fKeyPickerOpen' | 'fKeyPickerClose' | 'fKeyPickerMove' | 'fKeyPickerSearch';
  }
>;

export function updatePanelLauncher(
  picker: PanelLauncherState,
  action: PanelLauncherAction,
): PanelLauncherState {
  switch (action.type) {
    case 'fKeyPickerOpen':
      return { open: true, selected: 0 };
    case 'fKeyPickerClose':
      return { open: false, selected: 0 };
    case 'fKeyPickerSearch':
      return { ...picker, query: action.query.slice(0, 120), selected: 0 };
    case 'fKeyPickerMove': {
      const count = panelLauncherEntries(picker.query).length;
      return { ...picker, selected: count ? (picker.selected + action.delta + count) % count : 0 };
    }
  }
}

export function isPanelLauncherShortcut(input: string, key: KeyEvent): boolean {
  return key.meta && !key.ctrl && input.toLowerCase() === 'p';
}
