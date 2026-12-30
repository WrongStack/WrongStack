import { PanelHint, panelChrome, panelFocus, PanelTitle } from './panel-chrome.js';
import type React from 'react';
import type { SlashCommandMatch } from '../app-state.js';
import { useActiveTheme } from '../hooks/use-active-theme.js';
import { useTerminalSize } from '../hooks/use-terminal-size.js';
import { Box, Text } from '../ink.js';
import { STARTER_COMMANDS } from '../slash-command-search.js';
import { theme } from '../theme.js';
import { commandListWindow } from './command-list-window.js';
import { CompactPicker } from './compact-picker.js';
import { pickerViewport } from './picker-viewport.js';

interface SlashMenuProps {
  query: string;
  matches: SlashCommandMatch[];
  selected: number;
  maxRows?: number | undefined;
  columns?: number | undefined;
}

export function SlashMenu({
  query,
  matches,
  selected,
  maxRows,
  columns,
}: SlashMenuProps): React.ReactElement {
  useActiveTheme();
  const terminal = useTerminalSize({ maxWidth: columns, allowZero: true });
  const viewport = pickerViewport(terminal, { columns, maxRows, reservedRows: 6 });
  const budget = viewport.rows;
  const compact = budget < 12;
  const minimal = budget < 6;
  // Borders, title, optional subtitle and keyboard hint all share the same budget.
  const showDetail = !viewport.compact && budget >= 8 && matches.length > 0;
  const chrome = 3 + (minimal ? 0 : 1) + (compact ? 0 : 1) + (showDetail ? 1 : 0);
  const listed = query
    ? matches
    : matches.map((item) => ({
        ...item,
        category: STARTER_COMMANDS.includes(item.name) ? 'Common' : item.category,
      }));
  const visible = commandListWindow(listed, selected, Math.min(8, budget - chrome));
  const focused = matches[visible.focus];
  const resultMeta = matches.length ? `${visible.focus + 1}/${matches.length}` : 'no matches';
  if (viewport.compact) {
    return (
      <CompactPicker
        label={matches[visible.focus]?.name}
        emptyLabel="No matching commands"
        position={resultMeta}
        columns={viewport.columns}
        rows={budget}
        context={matches[visible.focus]?.description}
        action="run"
      />
    );
  }
  return (
    <Box
      flexDirection="column"
      width={viewport.columns}
      borderStyle="round"
      borderColor={panelChrome.border}
      paddingX={1}
    >
      <PanelTitle>
        {minimal ? 'Commands · Esc' : 'Commands'}{' '}
        <Text color={theme.textSecondary}>
          /{query} ({resultMeta})
        </Text>
      </PanelTitle>
      {!compact ? (
        <Text color={theme.textSecondary} wrap="truncate-end">
          Type to find a command.
        </Text>
      ) : null}
      {visible.rows.map((row, index) =>
        row.type === 'header' ? (
          visible.rows[index + 1]?.type === 'item' ? (
            <Text
              key={`cat-${row.category}-${index}`}
              bold
              color={theme.brandAccent}
              wrap="truncate-end"
            >
              {' '}
              {row.category}
            </Text>
          ) : null
        ) : (
          <Text
            key={row.item.name}
            wrap="truncate-end"
            {...panelFocus(row.index === visible.focus)}
            color={row.index === visible.focus ? theme.accent : theme.textPrimary}
          >
            {row.index === visible.focus ? '› ' : '  '}
            <Text bold>{row.item.name}</Text>
            {!showDetail && query && row.index === visible.focus && row.item.argsHint ? (
              <Text> {row.item.argsHint}</Text>
            ) : null}
            {!showDetail && row.item.matchedAlias ? (
              <Text> alias /{row.item.matchedAlias}</Text>
            ) : null}
            <Text color={row.index === visible.focus ? undefined : theme.textSecondary}>
              {' '}
              {showDetail && row.index === visible.focus ? null : `— ${row.item.description}`}
            </Text>
          </Text>
        ),
      )}
      {matches.length === 0 ? (
        <Text color={theme.textSecondary} wrap="truncate-end">
          No matching commands.
        </Text>
      ) : null}
      {showDetail && focused ? (
        <Text wrap="truncate-end" color={theme.textSecondary}>
          <Text bold color={theme.accent}>
            {focused.name}
          </Text>
          {focused.argsHint ? ` ${focused.argsHint}` : ''}
          {focused.matchedAlias ? ` · alias /${focused.matchedAlias}` : ''}
          {` — ${focused.description}`}
        </Text>
      ) : null}
      {!minimal ? (
        <PanelHint width={viewport.columns - 4}>
          {viewport.columns < 50
            ? '↑↓ · Enter · Tab · Esc'
            : '↑↓ · Enter run · Tab fill · Esc close'}
        </PanelHint>
      ) : null}
    </Box>
  );
}
