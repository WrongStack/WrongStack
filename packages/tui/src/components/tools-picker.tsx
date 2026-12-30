import { displayWidth, padDisplayEnd, truncateDisplay } from '../terminal-width.js';
import { theme } from '../theme.js';
import { panelChrome, panelFocus, PanelHint, PanelTitle } from './panel-chrome.js';
import { toolDisplayName } from '@wrongstack/tools/tool-summary';
import type React from 'react';
import { useTerminalSize } from '../hooks/use-terminal-size.js';
import { Box, Text } from '../ink.js';

export interface ToolPickerItem {
  name: string;
  owner: string;
  category: string;
  enabled: boolean;
  exposure: 'direct' | 'lazy' | 'disabled';
  mutating: boolean;
  permission: string;
  descMode: 'extend' | 'simple';
  description: string;
}

interface ToolsPickerProps {
  maxRows?: number | undefined;
  columns?: number | undefined;
  items: ToolPickerItem[];
  selected: number;
  busy?: boolean | undefined;
  hint?: string | undefined;
  filter?: string | undefined;
}

/**
 * Hard ceiling on how many tool rows are rendered at once. Smaller terminals
 * use the measured picker allocation; on tall
 * terminals this cap prevents the picker from monopolising the viewport.
 * Overflowing rows remain reachable via ↑/↓ (the window re-centres on the
 * selection) with `↑ N more` / `↓ N more` indicators.
 */
const MAX_PICKER_ITEMS = 15;

function toolActionLabel(enabled: boolean): string {
  return enabled ? 'Enter disables this tool' : 'Enter re-enables this tool';
}

/** Distinguish direct provider schemas from lazy catalog entries and disabled tools. */
function statusBadge(exposure: ToolPickerItem['exposure']): React.ReactElement {
  if (exposure === 'direct') return <Text color={theme.success}>● direct</Text>;
  if (exposure === 'lazy') return <Text color={theme.accent}>◇ lazy</Text>;
  return <Text color={theme.error}>○ disabled</Text>;
}

/** Colourise the mutating/read-only badge. */
function rwBadge(mutating: boolean): React.ReactElement {
  return mutating ? <Text color={theme.warn}>mut</Text> : <Text color={theme.accent}>ro</Text>;
}

/**
 * Normalise a category string for display. Returns "Other" for falsy/empty values.
 */
function displayCategory(cat: string | undefined | null): string {
  if (!cat || cat.trim() === '') return 'Other';
  return cat.charAt(0).toUpperCase() + cat.slice(1);
}

type Row = { item: ToolPickerItem; index: number };

type ColumnWidths = {
  name: number;
  category: number;
  owner: number;
  permission: number;
};

const DEFAULT_COLUMN_WIDTHS: ColumnWidths = {
  name: 28,
  category: 16,
  owner: 31,
  permission: 8,
};

const MIN_COLUMN_WIDTHS: ColumnWidths = {
  name: 22,
  category: 13,
  owner: 20,
  permission: 7,
};

function shrinkColumn(widths: ColumnWidths, column: keyof ColumnWidths, overflow: number): number {
  const room = widths[column] - MIN_COLUMN_WIDTHS[column];
  const shrinkBy = Math.min(room, overflow);
  widths[column] -= shrinkBy;
  return overflow - shrinkBy;
}

function columnWidthsFor(columns: number): ColumnWidths {
  const widths = { ...DEFAULT_COLUMN_WIDTHS };
  const rowChromeWidth = 30;
  const availableVariableWidth = Math.max(
    Object.values(MIN_COLUMN_WIDTHS).reduce((sum, width) => sum + width, 0),
    columns - rowChromeWidth,
  );
  const desiredVariableWidth = Object.values(widths).reduce((sum, width) => sum + width, 0);
  let overflow = desiredVariableWidth - availableVariableWidth;

  for (const column of ['owner', 'category', 'name', 'permission'] as const) {
    if (overflow <= 0) break;
    overflow = shrinkColumn(widths, column, overflow);
  }

  return widths;
}

function fitCell(value: string, width: number): string {
  if (width <= 0) return '';
  return padDisplayEnd(truncateDisplay(value, width), width);
}

/**
 * Build one render row per tool. Category is displayed as row metadata,
 * not as an inserted heading, so selection and scroll math stay aligned
 * with the actual tool list.
 */
function buildRows(items: ToolPickerItem[]): Row[] {
  return items.map((item, index) => ({ item, index }));
}

/** Window rows around the selected item without inserting non-tool rows. */
function windowRows(
  rows: Row[],
  focus: number,
  max: number,
): { rows: Row[]; start: number; end: number } {
  if (rows.length <= max) {
    return { rows, start: 0, end: rows.length };
  }
  let start = focus - Math.floor(max / 2);
  if (start < 0) start = 0;
  let end = start + max;
  if (end > rows.length) {
    end = rows.length;
    start = end - max;
  }
  return { rows: rows.slice(start, end), start, end };
}

export function ToolsPicker({
  items,
  selected,
  busy = false,
  hint,
  filter,
  maxRows,
  columns,
}: ToolsPickerProps): React.ReactElement {
  const { columns: termColumns, rows: termRows } = useTerminalSize({
    fallbackColumns: 100,
    fallbackRows: 24,
  });
  const width = Math.max(1, (columns ?? termColumns) - 4);
  const narrow = width < 90;
  const ownerWidth = width >= 56 && narrow ? Math.min(20, width - 48) : 0;

  const columnWidths = columnWidthsFor(columns ?? termColumns);
  const budget = maxRows ?? Math.max(8, termRows - 6);
  const compact = budget < 12;

  const maxVisible = Math.min(
    MAX_PICKER_ITEMS,
    Math.max(1, budget - (compact ? 6 + (hint ? 1 : 0) : 11 + (hint ? 2 : 0))),
  );
  const total = items.length;

  let visibleItems: ToolPickerItem[];
  let visibleSelected: number;

  const filterActive = Boolean(filter && filter.length > 0);
  if (filterActive) {
    const q = filter!.toLowerCase();
    visibleItems = items.filter(
      (it) =>
        it.name.toLowerCase().includes(q) ||
        it.owner.toLowerCase().includes(q) ||
        it.description.toLowerCase().includes(q),
    );
    // Map the selected index into the filtered list
    const rawSelected = items[selected];
    visibleSelected = rawSelected ? visibleItems.indexOf(rawSelected) : 0;
    if (visibleSelected < 0) visibleSelected = 0;
  } else {
    visibleItems = items;
    visibleSelected = selected;
  }

  const rows = buildRows(visibleItems);
  const directCount = items.filter((item) => item.exposure === 'direct').length;
  const lazyCount = items.filter((item) => item.exposure === 'lazy').length;
  const disabledCount = items.filter((item) => item.exposure === 'disabled').length;
  const selectedItem = visibleItems[visibleSelected];
  const action = selectedItem?.enabled ? 'Enter disable' : 'Enter enable';
  const showOwner =
    selectedItem &&
    !ownerWidth &&
    displayWidth([action, selectedItem.permission, selectedItem.owner].join(' · ')) <= width;

  // Apply the visible-window cap regardless of filter state. The original
  // implementation skipped windowing when a filter was active, which let a
  // single matching prefix paint the entire catalogue on tall terminals.
  // Filtering still keeps the focused row in view because windowRows()
  // re-centres on `visibleSelected`.
  const win = windowRows(rows, visibleSelected, maxVisible);
  const displayRows = win.rows;
  const hiddenAbove = win.start;
  const hiddenBelow = rows.length - win.end;

  const hasFilter = filterActive;

  return (
    <Box flexDirection="column" borderStyle="round" borderColor={panelChrome.border} paddingX={1}>
      <PanelTitle selected={visibleSelected} total={visibleItems.length}>
        Tools
      </PanelTitle>
      <PanelHint width={(columns ?? termColumns) - 4}>
        {(columns ?? termColumns) < 100
          ? hasFilter
            ? `Esc clear · Filter: ${filter}`
            : width < 30
              ? '↑↓ · Enter · Esc'
              : '↑↓ · type filter · Enter · Esc'
          : hasFilter
            ? `Filter: ${filter} (${visibleItems.length} match${visibleItems.length === 1 ? '' : 'es'}) · Backspace edit · Esc clear`
            : `↑/↓ select · type to filter · Enter toggles · Esc close · ${directCount} direct / ${lazyCount} lazy / ${disabledCount} disabled`}
      </PanelHint>
      {!compact && !narrow && lazyCount > 0 ? (
        <Text dimColor wrap="truncate-end">
          Lazy tools stay executable through discovery gateways without sending every schema to the
          provider.
        </Text>
      ) : null}
      <Box marginTop={compact || narrow ? 0 : 1} flexDirection="column">
        {total === 0 ? (
          <Text dimColor>{busy ? 'Loading tools…' : 'No tools registered.'}</Text>
        ) : visibleItems.length === 0 ? (
          <Text dimColor>No tools match "{filter}".</Text>
        ) : (
          <>
            {hiddenAbove > 0 ? <Text dimColor>{`  ↑ ${hiddenAbove} more`}</Text> : null}
            {displayRows.map(({ item, index }) => {
              const focused = index === visibleSelected;
              if (narrow) {
                const access =
                  width < 32
                    ? item.mutating
                      ? 'mut'
                      : 'ro'
                    : item.mutating
                      ? 'mutating'
                      : 'read-only';
                const exposure = item.exposure;
                const nameWidth = Math.max(
                  1,
                  width - 14 - (width < 32 ? 3 : 9) - (ownerWidth ? ownerWidth + 2 : 0),
                );
                return (
                  <Text key={item.name} wrap="truncate-end" {...panelFocus(focused)}>
                    {focused ? '› ' : '  '}
                    <Text color={focused ? theme.accent : theme.textPrimary} bold={focused}>
                      {fitCell(toolDisplayName(item.name), nameWidth)}
                    </Text>
                    {ownerWidth ? (
                      <Text color={theme.textMuted}>{'  ' + fitCell(item.owner, ownerWidth)}</Text>
                    ) : null}
                    <Text color={exposure === 'disabled' ? theme.error : theme.textSecondary}>
                      {'  ' + exposure.padEnd(8)}
                    </Text>
                    <Text color={item.mutating ? theme.warn : theme.textSecondary}>
                      {'  ' + access}
                    </Text>
                  </Text>
                );
              }
              return (
                <Text
                  key={item.name}
                  {...panelFocus(focused)}
                  {...(focused ? { color: panelChrome.focus } : {})}
                  wrap="truncate-end"
                >
                  {focused ? '› ' : '  '}
                  {statusBadge(item.exposure)}{' '}
                  <Text bold>{fitCell(toolDisplayName(item.name), columnWidths.name)}</Text>{' '}
                  <Text dimColor>
                    {fitCell(displayCategory(item.category), columnWidths.category)}{' '}
                    {fitCell(`[${item.owner}]`, columnWidths.owner)} {rwBadge(item.mutating)}{' '}
                    {fitCell(item.permission, columnWidths.permission)}{' '}
                    <Text color={item.descMode === 'simple' ? 'yellow' : undefined}>
                      desc:{item.descMode}
                    </Text>
                  </Text>
                </Text>
              );
            })}
            {hiddenBelow > 0 ? <Text dimColor>{`  ↓ ${hiddenBelow} more`}</Text> : null}
          </>
        )}
      </Box>
      {selectedItem && !compact && narrow ? (
        <Box flexDirection="column" marginTop={1}>
          <Text wrap="truncate-end">
            <Text color={theme.accent}>{action}</Text> · {selectedItem.permission}
            {showOwner ? ' · ' + selectedItem.owner : ''}
          </Text>
          <Text color={theme.textSecondary} wrap="truncate-end">
            {selectedItem.description}
          </Text>
        </Box>
      ) : selectedItem && !compact ? (
        <Box marginTop={1} flexDirection="column">
          <Text wrap="truncate-end">
            <Text color={selectedItem.enabled ? 'green' : 'red'}>
              {toolActionLabel(selectedItem.enabled)}
            </Text>
            <Text
              dimColor
            >{` · ${selectedItem.mutating ? 'Mutating' : 'Read-only'} · permission: ${selectedItem.permission} · descriptions: ${selectedItem.descMode}`}</Text>
          </Text>
          <Text dimColor wrap="truncate-end">
            {selectedItem.description || 'No description provided.'}
          </Text>
        </Box>
      ) : null}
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
