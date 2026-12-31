import { fitPanelId, PanelHint, panelChrome, panelFocus, PanelTitle } from './panel-chrome.js';
import type React from 'react';
import type { SlashCommandMatch } from '../app-state.js';
import { useActiveTheme } from '../hooks/use-active-theme.js';
import { useTerminalSize } from '../hooks/use-terminal-size.js';
import { Box, Text } from '../ink.js';
import { STARTER_COMMANDS } from '../slash-command-search.js';
import { displayWidth, sanitizeTerminalText, truncateDisplayStart } from '../terminal-width.js';
import { theme } from '../theme.js';
import { commandArgsPreview, commandListWindow } from './command-list-window.js';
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
  const showGuide = budget >= 12 && !query && matches.length > 0;
  // Borders, title, optional subtitle and keyboard hint all share the same budget.
  const showDetail = !viewport.compact && budget >= 8 && matches.length > 0;
  const chrome = 4 + (showGuide ? 1 : 0) + (showDetail ? 1 : 0);
  const listed = query
    ? matches
    : matches.map((item) => ({
        ...item,
        category: STARTER_COMMANDS.includes(item.name) ? 'Common' : item.category,
      }));
  const visible = commandListWindow(listed, selected, Math.min(8, budget - chrome));
  const focused = matches[visible.focus];
  const rowWidth = Math.max(1, viewport.columns - 6);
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
        Commands{' '}
        <Text color={theme.textSecondary}>
          /
          {truncateDisplayStart(
            sanitizeTerminalText(query).replace(/[\r\n\t]/gu, ' '),
            Math.max(1, rowWidth - 11 - displayWidth(resultMeta)),
          )}{' '}
          ({resultMeta})
        </Text>
      </PanelTitle>
      {showGuide ? (
        <Text color={theme.textSecondary} wrap="truncate-end">
          Type to find a command.
        </Text>
      ) : null}
      {visible.rows.map((row, index) =>
        row.type === 'header' ? (
          <Text
            key={`cat-${row.category}-${index}`}
            bold
            color={theme.brandAccent}
            wrap="truncate-end"
          >
            {' '}
            {row.category}
          </Text>
        ) : (
          <Text
            key={row.item.name}
            wrap="truncate-end"
            {...panelFocus(row.index === visible.focus)}
            color={row.index === visible.focus ? theme.accent : theme.textPrimary}
          >
            {row.index === visible.focus ? '› ' : '  '}
            <Text bold>{fitPanelId(row.item.name, rowWidth)}</Text>
            {showDetail &&
            row.index === visible.focus &&
            row.item.argsHint &&
            displayWidth(row.item.name) + 5 < rowWidth ? (
              <Text>
                {' '}
                {commandArgsPreview(row.item.argsHint, rowWidth - 1 - displayWidth(row.item.name))}
              </Text>
            ) : null}
            {!showDetail && row.item.matchedAlias ? (
              <Text> alias /{row.item.matchedAlias}</Text>
            ) : null}
            {!showDetail || row.index !== visible.focus ? (
              <Text color={theme.textSecondary}>{` — ${row.item.description}`}</Text>
            ) : null}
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
          {focused.matchedAlias ? (
            <Text color={theme.accent}>alias /{focused.matchedAlias} · </Text>
          ) : null}
          {focused.description}
        </Text>
      ) : null}
      <PanelHint width={viewport.columns - 4}>
        {!focused
          ? 'Esc close'
          : viewport.columns < 41
            ? 'Enter run · Tab fill · Esc'
            : '↑↓ · Enter run · Tab fill · Esc close'}
      </PanelHint>
    </Box>
  );
}
