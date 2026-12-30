import { panelChrome, PanelHint, PanelTitle } from './panel-chrome.js';
import type React from 'react';
import { useEffect } from 'react';
import { useTerminalSize } from '../hooks/use-terminal-size.js';
import { Box, Text } from '../ink.js';
import { displayWidth, padDisplayEnd, truncateDisplay } from '../terminal-width.js';
import { theme } from '../theme.js';
import { SETTINGS_PICKER_MAX_HEIGHT } from '../ui-contracts.js';
import { CompactPicker } from './compact-picker.js';
import { pickerViewport } from './picker-viewport.js';
import { buildSettingsFilterState, focusedSettingsSearchField } from './settings-picker-filter.js';
import type { SettingsPickerProps } from './settings-picker-props.js';
import {
  type SettingsPickerListEntry,
  type SettingsPickerRowData,
  SettingsPickerRowList,
} from './settings-picker-row-list.js';
import { buildSettingsPickerRows } from './settings-picker-rows.js';
import { SETTINGS_SECTIONS, settingsSectionIndex } from './settings-picker-sections.js';

export {
  SETTINGS_PICKER_JUMP_CHORDS,
  settingsPickerJumpByName,
  settingsPickerJumpField,
  settingsPickerJumpNames,
} from './settings-picker-jumps.js';
export * from './settings-picker-model.js';
export type { SettingsPickerProps } from './settings-picker-props.js';

const LEGENDS = [
  'Tab section · ↑↓ field · PgUp/PgDn page · ←→ change · / find · Esc close',
  'Tab section · ↑↓ field · ←→ change · / find · Esc close',
  'Tab section · ↑↓ · ←→ · / · Esc',
  'Tab · ←→ · / · Esc',
];
const SEARCH_PROMPT = 'Search all settings · Esc back';
const SEARCH_CONTROLS = 'Enter open · Esc back';

export function SettingsPicker(props: SettingsPickerProps): React.ReactElement {
  const {
    field,
    filter,
    statuslineMode,
    configScope,
    profileConfigPath = '~/.wrongstack/profiles/default/config.json',
    inputHeight = 3,
    maxRows,
    columns,
    hint,
    onLayoutComputed,
  } = props;
  const rows = buildSettingsPickerRows(props);
  const fieldRowIndex = rows.flatMap((row, i) => (row.section ? [] : [i]));
  useEffect(() => {
    onLayoutComputed?.({ rows, fieldRowIndex });
  });

  const terminal = useTerminalSize({ fallbackColumns: 80, fallbackRows: 24, allowZero: true });
  const viewport = pickerViewport(terminal, {
    columns,
    maxRows,
    reservedRows: inputHeight + (statuslineMode === 'minimum' ? 1 : 4),
    rowCap: SETTINGS_PICKER_MAX_HEIGHT,
  });
  const { filterActive, filteredFieldIndices, highlightSegments } =
    buildSettingsFilterState(filter);
  const searchField = filterActive
    ? focusedSettingsSearchField(field, filteredFieldIndices)
    : undefined;
  const displayedField = searchField ?? field;
  const selected = rows[fieldRowIndex[displayedField] ?? -1];
  const sectionIndex = settingsSectionIndex(field);
  const section = SETTINGS_SECTIONS[sectionIndex];
  const searching = Boolean(filter);
  const title = section && !searching ? `Settings / ${section.title}` : 'Settings';

  if (viewport.compact) {
    return (
      <CompactPicker
        label={
          selected?.label && (!filterActive || searchField !== undefined)
            ? [selected.label, selected.value].filter(Boolean).join(' · ')
            : undefined
        }
        emptyLabel="No matching settings"
        position={filter || 'Tab section'}
        columns={viewport.columns}
        rows={Math.min(3, viewport.rows)}
        context={
          hint ||
          (filterActive ? SEARCH_CONTROLS : searching ? SEARCH_PROMPT : `${title} · ←→ change`)
        }
      />
    );
  }

  const contentWidth = viewport.columns - 4; // borders and horizontal padding
  const legend = LEGENDS.find((line) => displayWidth(line) <= contentWidth) ?? 'Esc';
  const detail = !filterActive || searchField !== undefined ? selected?.detail : undefined;
  // The box keeps one height for every section and search: a two-field
  // section used to render a tiny box and Panels a tall one. Detail and the
  // footer keep their rows even when empty; a hint replaces the scope line.
  const showDetail = viewport.rows >= 8;
  const showFooter = viewport.rows >= 7 || Boolean(hint);
  const listRows = Math.max(1, viewport.rows - 4 - Number(showDetail) - Number(showFooter));
  const { entries, position } = filterActive
    ? searchEntries(filteredFieldIndices, displayedField, listRows)
    : browseEntries(rows, fieldRowIndex, displayedField, listRows, section?.title);
  const titleWidth = contentWidth - (position ? displayWidth(position) + 2 : 0);
  const matchCount = filteredFieldIndices.length;
  const filterMeta = ` (${matchCount} match${matchCount === 1 ? '' : 'es'})`;
  const filterHint = contentWidth >= 48 ? ` · ${SEARCH_CONTROLS}` : ' · Esc';
  const controls = filterActive
    ? `${truncateDisplay(`Filter: ${filter}`, contentWidth - displayWidth(filterMeta + filterHint))}${filterMeta}${filterHint}`
    : searching
      ? SEARCH_PROMPT
      : legend;
  const scopePath =
    configScope === 'project' ? '<project>/.wrongstack/config.json' : profileConfigPath;
  const titleText =
    filterActive && searchField !== undefined
      ? `Settings / ${SETTINGS_SECTIONS[settingsSectionIndex(searchField)]?.title ?? ''}`
      : title;

  return (
    <Box
      flexDirection="column"
      width={viewport.columns}
      height={viewport.rows}
      borderStyle="round"
      borderColor={panelChrome.border}
      paddingX={1}
      overflowY="hidden"
    >
      <PanelTitle>
        {position ? padDisplayEnd(truncateDisplay(titleText, titleWidth), titleWidth) : titleText}
        {position ? <Text color={theme.textSecondary} bold={false}>{`  ${position}`}</Text> : null}
      </PanelTitle>
      <PanelHint width={contentWidth}>{controls}</PanelHint>
      <Box flexDirection="column" height={listRows} flexShrink={0} overflowY="hidden">
        {filterActive && matchCount === 0 ? (
          <Text dimColor italic wrap="truncate-end">
            No matching settings rows.
          </Text>
        ) : (
          <SettingsPickerRowList
            width={contentWidth}
            rows={rows}
            field={displayedField}
            fieldRowIndex={fieldRowIndex}
            entries={entries}
            highlightSegments={highlightSegments}
          />
        )}
      </Box>
      {showDetail ? (
        <Text color={theme.textSecondary} italic wrap="truncate-end">
          {detail ? `  ↳ ${detail}` : ' '}
        </Text>
      ) : null}
      {showFooter ? (
        hint ? (
          <Text color={theme.warn} wrap="truncate-end">
            {hint}
          </Text>
        ) : (
          <Text dimColor wrap="truncate-end">{`Persisted to ${scopePath}`}</Text>
        )
      ) : null}
    </Box>
  );
}

/**
 * Browse mode windows the whole grouped list (headers inline), so every
 * section shows at the same height and neighbouring groups fill the rest.
 * The focused section's header is pinned to the top while its fields fit.
 */
function browseEntries(
  rows: readonly SettingsPickerRowData[],
  fieldRowIndex: readonly number[],
  field: number,
  listRows: number,
  currentSection: string | undefined,
): { entries: SettingsPickerListEntry[]; position: string } {
  const total = rows.length;
  const focusRow = Math.max(0, fieldRowIndex[field] ?? 0);
  let headerRow = focusRow;
  while (headerRow > 0 && !rows[headerRow]?.section) headerRow--;
  let start = headerRow;
  if (focusRow - start + 1 > listRows) {
    // Keep one row of lookahead below the focus once there is room for it.
    start = focusRow - listRows + 1 + (listRows >= 4 && focusRow + 1 < total ? 1 : 0);
  }
  start = Math.max(0, Math.min(start, total - listRows));
  const entries: SettingsPickerListEntry[] = [];
  let fieldIdx = fieldRowIndex.findIndex((rowIdx) => rowIdx >= start);
  for (let rowIdx = start; rowIdx < Math.min(total, start + listRows); rowIdx++) {
    const row = rows[rowIdx];
    if (row?.section) {
      entries.push({ kind: 'header', title: row.section, current: row.section === currentSection });
    } else {
      entries.push({ kind: 'field', field: fieldIdx++ });
    }
  }
  return { entries, position: `${field + 1}/${fieldRowIndex.length}` };
}

/**
 * Search mode lists matches only, each tagged with its section, and pads
 * short results to the fixed height.
 */
function searchEntries(
  matches: readonly number[],
  field: number,
  listRows: number,
): { entries: SettingsPickerListEntry[]; position: string } {
  const selectedIndex = Math.max(0, matches.indexOf(field));
  const start = Math.max(
    0,
    Math.min(selectedIndex - Math.floor(listRows / 2), matches.length - listRows),
  );
  const entries: SettingsPickerListEntry[] = matches
    .slice(start, start + listRows)
    .map((match) => ({
      kind: 'field',
      field: match,
      tag: SETTINGS_SECTIONS[settingsSectionIndex(match)]?.title,
    }));
  while (entries.length < listRows) entries.push({ kind: 'blank' });
  const position = matches.length > listRows ? `${selectedIndex + 1}/${matches.length}` : '';
  return { entries, position };
}
