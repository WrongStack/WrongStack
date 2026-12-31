import type React from 'react';
import {
  displayWidth,
  padDisplayEnd,
  sanitizeTerminalText,
  truncateDisplayStart,
} from '../terminal-width.js';
import { fitPanelId, panelFocus, PanelHint } from './panel-chrome.js';
import { Text } from '../ink.js';
import { theme } from '../theme.js';
import { glyphs } from '../ui-glyphs.js';
import {
  EmptyPanelState,
  MonitorShell,
  panelWindow,
  truncatePanelText,
  useMonitorSize,
} from './monitor-shell.js';

/** A single row in the project picker. Matches the CLI's PickerItem shape. */
export interface ProjectPickerItem {
  key: string;
  label: string;
  subtitle?: string | undefined;
  meta?: string | undefined;
  kind: 'project' | 'action';
}

interface ProjectPickerProps {
  /** Already-filtered items. Navigation indices target this list directly. */
  items: ProjectPickerItem[];
  /** Index into `items`. Guaranteed to never point at a divider. */
  selected: number;
  /** Current filter text. */
  filter: string;
  /** Optional status/error hint shown below the list. */
  hint?: string | undefined;
}

function projectName(item: ProjectPickerItem) {
  // The host prefixes the active project and action labels with decorative glyphs.
  return sanitizeTerminalText(item.label)
    .replace(/^[●+⏱]\s+/u, '')
    .replace(/\s+/gu, ' ')
    .trim();
}

function pathParts(item: ProjectPickerItem): string[] {
  return (item.subtitle ?? '').split(/[\\/]+/u).filter(Boolean);
}

// Use the closest distinguishing folder even when siblings share a parent.
function folderHint(item: ProjectPickerItem, peers: ProjectPickerItem[]): string {
  const parts = pathParts(item);
  for (let offset = 1; offset <= parts.length; offset++) {
    const folder = parts.at(-offset);
    if (folder && peers.every((other) => other === item || pathParts(other).at(-offset) !== folder))
      return folder;
  }
  return item.key;
}

function displayPath(value: string, width: number) {
  const path = sanitizeTerminalText(value).replace(/[\r\n\t]/gu, ' ');
  if (displayWidth(path) <= width) return path;
  const sep = path.includes('\\') ? '\\' : '/';
  const parts = path.split(sep);
  const base = parts.shift() ?? '';
  let suffix = parts.pop();
  if (!suffix || !parts.length) return fitPanelId(path, width);
  const prefix = base + sep + '…' + sep;
  if (displayWidth(prefix + suffix) > width) return fitPanelId(path, width);
  while (parts.length && displayWidth(prefix + parts.at(-1) + sep + suffix) <= width)
    suffix = parts.pop() + sep + suffix;
  return prefix + suffix;
}

/** Responsive project command center opened by F1. */
export function ProjectPicker({
  items,
  selected,
  filter,
  hint,
}: ProjectPickerProps): React.ReactElement {
  const size = useMonitorSize();
  const width = size.contentWidth;
  const rows = Math.max(1, size.rows - 4 - Number(size.rows >= 18));
  // Keep the host's raw index for navigation but never spend a slot on a divider.
  const choices = items.filter((item) => item.key !== '__divider__');
  const focus = Math.max(0, choices.indexOf(items[selected]!));
  const projectCount = choices.filter((item) => item.kind === 'project').length;
  const selectedItem = choices[focus];
  const showHint = Boolean(hint && rows >= 2);
  const showPath = Boolean(selectedItem?.subtitle && rows - Number(showHint) >= 2);
  const showFilter = rows - Number(showHint) - Number(showPath) >= 2;
  const slots = rows - Number(showHint) - Number(showPath) - Number(showFilter);
  const limit = Math.max(1, Math.min(14, slots - Number(slots >= 3 && choices.length > slots)));
  const window = panelWindow(choices.length, focus, limit);
  const visible = choices.slice(window.start, window.end);
  const groups = new Map<string, ProjectPickerItem[]>();
  for (const item of visible) {
    const name = projectName(item);
    const peers = groups.get(name) ?? [];
    peers.push(item);
    groups.set(name, peers);
  }
  const hidden = window.above + window.below;
  const close = filter ? 'Esc clear' : 'F1/Esc close';
  const actions = selectedItem
    ? selectedItem.key === 'quit'
      ? 'Enter quit'
      : selectedItem.key === 'new-session'
        ? 'Enter new session'
        : 'Enter open'
    : '';
  const keys = [choices.length > 1 && '↑↓', actions, close].filter(Boolean).join(' · ');
  const path = selectedItem?.subtitle;
  const position =
    filter && !projectCount
      ? '0 projects'
      : hidden
        ? focus + 1 + '/' + choices.length
        : projectCount + ' project' + (projectCount === 1 ? '' : 's');
  return (
    <MonitorShell
      wheelScroll={false}
      accent={theme.accent}
      icon={glyphs.folder}
      title="PROJECTS"
      kicker="workspace switcher"
      right={<Text color={theme.textMuted}>{position}</Text>}
      footer={
        <PanelHint width={width}>
          {displayWidth(keys) <= width ? keys : [actions, close].filter(Boolean).join(' · ')}
        </PanelHint>
      }
    >
      {showFilter ? (
        <Text color={filter ? theme.textPrimary : theme.textMuted} wrap="truncate-end">
          {filter
            ? 'Filter · ' +
              truncateDisplayStart(
                sanitizeTerminalText(filter).replace(/[\r\n\t]/gu, ' '),
                Math.max(1, width - 10),
              ) +
              '▏'
            : 'Type to filter'}
        </Text>
      ) : null}
      {!choices.length ? (
        <EmptyPanelState
          icon={glyphs.folder}
          title="No matching projects"
          detail="Clear the filter or use /project add."
        />
      ) : null}
      {visible.map((item, offset) => {
        const active = window.start + offset === focus;
        const label = projectName(item);
        const current = item.kind === 'project' && item.label.startsWith('● ');
        const peers = groups.get(label)!;
        const duplicate = peers.length > 1;
        const secondary = duplicate ? folderHint(item, peers) : current ? 'current' : item.meta;
        const name = duplicate && current ? '● ' + label : label;
        const meta =
          secondary &&
          (duplicate ||
            current ||
            displayWidth(name) + displayWidth(secondary) + 4 <= width ||
            width >= 52)
            ? '  ' + fitPanelId(secondary, Math.min(20, Math.floor(width / 3)))
            : '';
        const room = Math.max(1, width - 2 - displayWidth(meta));
        return (
          <Text key={item.key} wrap="truncate-end" {...panelFocus(active)}>
            <Text
              bold={active}
              color={
                active ? theme.accent : item.kind === 'action' ? theme.warn : theme.textPrimary
              }
            >
              {active ? '▎ ' : '  '}
              {padDisplayEnd(fitPanelId(name, room), room)}
            </Text>
            <Text color={current ? theme.success : theme.textMuted}>{meta}</Text>
          </Text>
        );
      })}
      {hidden > 0 && slots >= 3 ? (
        <Text color={theme.textMuted} wrap="truncate-end">
          {[window.above && '↑ ' + window.above, window.below && '↓ ' + window.below]
            .filter(Boolean)
            .join(' · ')}{' '}
          hidden
        </Text>
      ) : null}
      {showPath && path ? (
        <Text color={theme.textSecondary} wrap="truncate-end">
          {displayPath(path, width)}
        </Text>
      ) : null}
      {showHint && hint ? (
        <Text color={theme.warn} wrap="truncate-end">
          {truncatePanelText(hint, width)}
        </Text>
      ) : null}
    </MonitorShell>
  );
}
