import { panelFocus } from './panel-chrome.js';
import type React from 'react';
import { Box, Text } from '../ink.js';
import { panelLauncherEntries } from '../panel-launcher.js';
import { displayWidth } from '../terminal-width.js';
import { theme } from '../theme.js';
import { glyphs } from '../ui-glyphs.js';
import { commandListWindow } from './command-list-window.js';
import { CompactPicker } from './compact-picker.js';
import { MonitorShell, useMonitorSize } from './monitor-shell.js';

export { F_KEY_PANEL_ENTRIES as F_KEY_ENTRIES } from '../f-key-panels.js';

interface FKeyPickerProps {
  selected: number;
  query?: string | undefined;
}

/**
 * Searchable launcher for the same panels available through function keys.
 */
export function FKeyPicker({ selected, query = '' }: FKeyPickerProps): React.ReactElement {
  const size = useMonitorSize();
  const entries = panelLauncherEntries(query);
  const window = commandListWindow(entries, selected, Math.min(9, size.rows - 5));
  const selectedEntry = entries[window.focus];
  const position = selectedEntry ? `${window.focus + 1}/${entries.length}` : '';
  const discoveryHint = 'Type to find a panel · Esc, then ? shortcuts or /help';
  const search = query
    ? `Search: ${query}`
    : displayWidth(discoveryHint) <= size.contentWidth
      ? discoveryHint
      : 'Type a panel name or shortcut';
  if (size.rows < 7 || size.columns < 26) {
    return (
      <CompactPicker
        label={selectedEntry?.name}
        emptyLabel="No matching panels"
        position={position}
        columns={size.columns}
        rows={size.rows}
        context={query ? `Panels · ${query}` : 'Panels · Type to search'}
        action="open"
      />
    );
  }

  return (
    <MonitorShell
      accent={theme.accent}
      icon={glyphs.tools}
      title="Panels"
      right={query && position ? <Text color={theme.textMuted}>{position}</Text> : undefined}
      footer={
        <Text color={theme.textMuted} wrap="truncate-end">
          ↑↓ select · Enter open · Esc {query ? 'clear' : 'close'}
        </Text>
      }
      wheelScroll={false}
    >
      <Text color={theme.textSecondary} wrap="truncate-end">
        {search}
      </Text>
      {entries.length === 0 ? <Text color={theme.textSecondary}>No matching panels</Text> : null}
      {window.rows.map((row, index) => {
        if (row.type === 'header') {
          return window.rows[index + 1]?.type === 'item' ? (
            <Text key={row.category} color={theme.accent} bold>
              {row.category}
            </Text>
          ) : null;
        }
        const active = row.index === window.focus;
        return (
          <Box key={row.item.action} justifyContent="space-between">
            <Text
              color={active ? theme.accent : theme.textPrimary}
              {...panelFocus(active)}
              wrap="truncate-end"
            >
              {active ? '› ' : '  '}
              {row.item.name}
            </Text>
            <Text color={theme.textMuted}>{row.item.key ? `F${row.item.key}` : 'Ctrl+N'}</Text>
          </Box>
        );
      })}
    </MonitorShell>
  );
}
