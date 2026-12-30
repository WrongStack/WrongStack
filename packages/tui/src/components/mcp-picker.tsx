import { theme } from '../theme.js';
import {
  panelIcons,
  fitPanelId,
  panelFocus,
  panelChrome,
  PanelHint,
  PanelTitle,
} from './panel-chrome.js';
import type React from 'react';
import { useTerminalSize } from '../hooks/use-terminal-size.js';
import { useWindowedPicker } from '../hooks/use-windowed-picker.js';
import { Box, Text } from '../ink.js';
import { displayWidth, padDisplayEnd, truncateDisplayStart } from '../terminal-width.js';
import type { McpPickerEditor, McpPickerItem } from '../ui-contracts.js';

export type { McpPickerItem } from '../ui-contracts.js';

interface McpPickerProps {
  maxRows?: number | undefined;
  columns?: number | undefined;
  items: McpPickerItem[];
  selected: number;
  busy?: boolean | undefined;
  hint?: string | undefined;
  editor?: McpPickerEditor | undefined;
}

const statusIcons: Record<string, string> = {
  connected: '●',
  connecting: '◐',
  reconnecting: '◑',
  disconnected: '○',
  disabled: '○',
  failed: '✗',
};

function statusBadge(item: McpPickerItem, width: number): React.ReactElement {
  const status = item.enabled ? item.status : 'disabled';
  const icon = panelIcons && Object.hasOwn(statusIcons, status) ? statusIcons[status] + ' ' : '';
  const color =
    status === 'failed'
      ? theme.error
      : status === 'connected'
        ? theme.success
        : status === 'connecting' || status === 'reconnecting'
          ? theme.accent
          : theme.textMuted;
  return <Text color={color}>{padDisplayEnd(fitPanelId(icon + status, width), width)}</Text>;
}

function serverSummary(item: McpPickerItem, width: number, align = false) {
  const count = item.toolCount ? item.toolCount + (item.toolCount === 1 ? ' tool' : ' tools') : '';
  const transport = item.sessionOnly ? 'Session only' : item.transport;
  const summary = [align && count ? padDisplayEnd(transport, 15) : transport, count]
    .filter(Boolean)
    .join(' · ');
  return item.lazy && displayWidth(summary) + 7 <= width ? summary + ' · lazy' : summary;
}

export function McpPicker({
  items,
  selected,
  busy = false,
  hint,
  maxRows,
  columns,
  editor,
}: McpPickerProps): React.ReactElement {
  const size = useTerminalSize();
  const budget = maxRows ?? Math.max(8, size.rows - 6);
  const compact = budget < 12;

  // Height-aware scrolling window centred on the selection.
  const total = items.length;
  const { start: windowStart, end: windowEnd } = useWindowedPicker({
    total,
    selected,
    maxRows: budget,
    chromeRows: 4 + (compact ? 0 : 1) + (hint ? (compact ? 1 : 2) : 0),
    markerRows: 2,
  });
  const above = windowStart;
  const below = total - windowEnd;
  // Round border (2) + paddingX (2). The long hint truncates away "Esc" on a
  // 40- or 52-column terminal, so step down until the exit key still fits.
  const hintColumns = Math.max(1, (columns ?? size.columns) - 4);
  const narrow = hintColumns < 61;
  const statusWidth = panelIcons ? 14 : 12;
  // Cursor, two gaps, and enough room for a session label and tool count.
  const nameColumns = Math.min(42, Math.max(12, hintColumns - statusWidth - 35));
  const summaryWidth = hintColumns - statusWidth - nameColumns - 6;
  const current = items[selected];
  const hints = items[selected]?.sessionOnly
    ? [
        '↑/↓ select · a add · Enter start/stop · r restart · Esc close',
        'Enter start/stop · r restart · Esc',
        'Enter start/stop · r · Esc',
        'Enter · r · Esc',
      ]
    : [
        '↑/↓ select · a add · e edit · d remove · Enter toggle · r restart · Esc close',
        'a add · e edit · d del · Enter on/off · r restart · Esc',
        'a add · e edit · Enter · r · Esc',
        'a/e · Enter · Esc',
        'Esc',
      ];
  const subheaderText = hints.find((text) => displayWidth(text) <= hintColumns) ?? 'Esc';

  if (editor) {
    const fields = [
      ['Name', editor.name],
      [narrow ? 'Transport' : 'Transport (stdio / streamable-http / sse)', editor.transport],
      [
        editor.transport === 'stdio' || !editor.transport
          ? narrow
            ? 'Command'
            : 'Command (empty for preset)'
          : 'URL',
        editor.target,
      ],
      [narrow ? 'Args' : 'Arguments (JSON array)', editor.args],
    ];
    return (
      <Box flexDirection="column" borderStyle="round" borderColor={panelChrome.border} paddingX={1}>
        <PanelTitle>
          {editor.mode === 'remove'
            ? 'Remove MCP server'
            : editor.mode === 'add'
              ? 'Add MCP server'
              : 'Edit MCP server'}
        </PanelTitle>
        {editor.mode === 'remove' ? (
          <Text>Remove "{editor.name}" from config? y confirm · n/Esc cancel</Text>
        ) : (
          <>
            <Text dimColor wrap="truncate-end">
              {narrow
                ? hintColumns < 29
                  ? 'Tab · Enter save · Esc'
                  : 'Tab fields · Enter save · Esc'
                : 'Tab fields · Enter save · Ctrl+U clear · Esc cancel'}
            </Text>
            {fields.map(([label, value], index) =>
              !compact || editor.field === index ? (
                <Text
                  key={label}
                  {...panelFocus(editor.field === index)}
                  color={editor.field === index ? theme.accent : undefined}
                  wrap="truncate-end"
                >
                  {editor.field === index ? '›' : ' '} {label}:{' '}
                  {editor.field === index
                    ? truncateDisplayStart(
                        value ?? '',
                        Math.max(1, hintColumns - displayWidth(label ?? '') - 5),
                      )
                    : value}
                  {editor.field === index ? '▌' : ''}
                </Text>
              ) : null,
            )}
            {!compact ? (
              <Text dimColor wrap="truncate-end">
                New servers start disabled; Enter on the server row enables them.
              </Text>
            ) : null}
          </>
        )}
        {hint ? (
          <Text color={theme.warn} wrap="truncate-end">
            {hint}
          </Text>
        ) : null}
        {busy ? <Text dimColor>Saving…</Text> : null}
      </Box>
    );
  }

  return (
    <Box flexDirection="column" borderStyle="round" borderColor={panelChrome.border} paddingX={1}>
      <PanelTitle selected={selected} total={items.length}>
        MCP Servers
      </PanelTitle>
      <PanelHint width={hintColumns}>{subheaderText}</PanelHint>
      {narrow && current && !compact ? (
        <Text color={theme.textSecondary} wrap="truncate-end">
          {serverSummary(current, hintColumns)}
        </Text>
      ) : null}
      <Box marginTop={compact || narrow ? 0 : 1} flexDirection="column">
        {items.length === 0 ? (
          <Text dimColor>{busy ? 'Loading servers…' : 'No MCP servers configured.'}</Text>
        ) : (
          <>
            {above > 0 ? <Text dimColor>{`  ↑ ${above} more`}</Text> : null}
            {items.slice(windowStart, windowEnd).map((item, i) => {
              const index = windowStart + i;
              const focused = index === selected;
              const marker = focused ? '›' : ' ';
              if (narrow) {
                const state = item.enabled ? item.status : 'disabled';
                const nameWidth = Math.max(1, hintColumns - 4 - displayWidth(state));
                return (
                  <Text key={item.name} wrap="truncate-end" {...panelFocus(focused)}>
                    {marker}{' '}
                    <Text color={focused ? theme.accent : theme.textPrimary} bold={focused}>
                      {padDisplayEnd(fitPanelId(item.name, nameWidth), nameWidth)}
                    </Text>
                    <Text
                      color={
                        state === 'failed'
                          ? theme.error
                          : state === 'connected'
                            ? theme.success
                            : theme.textSecondary
                      }
                    >
                      {'  ' + state}
                    </Text>
                  </Text>
                );
              }
              return (
                <Text
                  key={item.name}
                  {...panelFocus(focused)}
                  color={focused ? panelChrome.focus : undefined}
                  wrap="truncate-end"
                >
                  {marker} {statusBadge(item, statusWidth)}
                  {'  '}
                  <Text bold>
                    {padDisplayEnd(fitPanelId(item.name, nameColumns), nameColumns)}
                    {'  '}
                  </Text>
                  <Text dimColor>{serverSummary(item, summaryWidth, true)}</Text>
                </Text>
              );
            })}
            {below > 0 ? <Text dimColor>{`  ↓ ${below} more`}</Text> : null}
          </>
        )}
      </Box>
      {hint ? (
        <Box marginTop={compact ? 0 : 1}>
          <Text dimColor wrap="truncate-end">
            {hint}
          </Text>
        </Box>
      ) : null}
    </Box>
  );
}
