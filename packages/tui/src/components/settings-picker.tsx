import type React from 'react';
import { useEffect } from 'react';
import { useTerminalSize } from '../hooks/use-terminal-size.js';
import { Box, Text } from '../ink.js';
import { displayWidth } from '../terminal-width.js';
import { theme } from '../theme.js';
import { SETTINGS_PICKER_MAX_HEIGHT } from '../ui-contracts.js';
import { CompactPicker } from './compact-picker.js';
import { buildSettingsFilterState, focusedSettingsSearchField } from './settings-picker-filter.js';
import type { SettingsPickerProps } from './settings-picker-props.js';
import { SettingsPickerRowList } from './settings-picker-row-list.js';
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

export function SettingsPicker(props: SettingsPickerProps): React.ReactElement {
  const {
    field,
    filter,
    statuslineMode,
    configScope,
    profileConfigPath = '~/.wrongstack/profiles/default/config.json',
    inputHeight,
    maxRows,
    columns,
    hint,
    onLayoutComputed,
  } = props;
  const rows = buildSettingsPickerRows(props);

  // Build field → row index mapping. `rows` includes section headers
  // that are NOT counted by `field`; without this mapping the highlight
  // lands on the wrong row (or never shows on the first field).
  const fieldRowIndex: number[] = [];
  for (let i = 0; i < rows.length; i++) {
    if (!rows[i]?.section) fieldRowIndex.push(i);
  }
  useEffect(() => {
    onLayoutComputed?.({ rows, fieldRowIndex });
  });

  const { filterActive, rankedResults, filteredFieldIndices, highlightSegments } =
    buildSettingsFilterState(filter);
  const searchField = focusedSettingsSearchField(field, filteredFieldIndices);
  const displayedField = searchField ?? field;

  const { columns: termCols, rows: termRows } = useTerminalSize({
    fallbackColumns: 80,
    fallbackRows: 24,
  });

  // Content width inside the bordered, padded picker Box.
  // borderStyle="round" consumes 2 cols (left + right borders);
  // paddingX={1} consumes 2 more (1 col each side).
  const contentWidth = Math.max(10, (columns ?? termCols) - 4);
  const compact = contentWidth < 40 || (maxRows !== undefined && maxRows < 12);
  // Match renderPickerRow's exact printable width: selection prefix + padded
  // label + padded value + detail. A fixed "2 lines at 80 cols" estimate
  // over-counted short rows and still left a large blank area in the box.
  const fieldLineCount = (fieldIdx: number): number => {
    if (compact) return 1;
    const rowIdx = fieldRowIndex[fieldIdx];
    const row = rowIdx === undefined ? undefined : rows[rowIdx];
    const printableWidth =
      2 +
      Math.max(26, displayWidth(row?.label ?? '')) +
      Math.max(12, displayWidth(row?.value ?? '')) +
      (fieldIdx === displayedField && row?.detail ? displayWidth(row.detail) + 1 : 0);
    return Math.max(1, Math.ceil(printableWidth / contentWidth));
  };

  // Fixed rows consumed regardless of field count.
  // Real input height (passed from AppView) accounts for multi-line
  // buffers; default to 3 (single-line prompt + 2 chrome rows) when not
  // supplied (tests, standalone rendering).
  const INPUT_ROWS = inputHeight ?? 3;
  // StatusBar renders below the picker inside the bottom region.
  // Minimum/no-color reserves one status rail; detailed reserves its
  // four-rail worst case.
  const bottomChromeRows = statuslineMode === 'detailed' ? 4 : 1;
  const BORDER_ROWS = 2; // picker top + bottom borders
  // Title, legend/filter summary, and profile scope.
  const BASE_CHROME_ROWS = 3;

  // Picker Box height (borders included). Leaves INPUT_ROWS for the
  // Input box and bottomChromeRows for StatusBar below.
  const pickerHeight = Math.min(
    SETTINGS_PICKER_MAX_HEIGHT,
    Math.max(1, maxRows ?? termRows - INPUT_ROWS - bottomChromeRows),
  );
  const sectionIndex = settingsSectionIndex(field);
  const section = SETTINGS_SECTIONS[sectionIndex];
  const sectionStart = section?.start ?? 0;
  const sectionEnd = SETTINGS_SECTIONS[sectionIndex + 1]?.start ?? fieldRowIndex.length;
  const searching = Boolean(filter);
  const title = section && !searching ? `Settings / ${section.title}` : 'Settings';
  const searchPrompt = 'Search all settings · Esc back';
  const searchControls = 'Enter open · Esc back';
  const legends = [
    'Tab section · ↑↓ field · ←→ change · / find · Esc close',
    'Tab section · ↑↓ · ←→ · / · Esc',
    'Tab · ←→ · / · Esc',
  ];
  const legend = legends.find((line) => displayWidth(line) <= contentWidth) ?? 'Esc';
  if (pickerHeight <= 4) {
    const selected = rows[fieldRowIndex[displayedField] ?? -1];
    return (
      <CompactPicker
        label={
          selected?.label && (!filterActive || searchField !== undefined)
            ? [selected.label, selected.value].filter(Boolean).join(' · ')
            : undefined
        }
        emptyLabel="No matching settings"
        position={filter || 'Tab section'}
        columns={columns ?? termCols}
        rows={pickerHeight}
        context={
          hint ||
          (searchField !== undefined
            ? searchControls
            : searching
              ? searchPrompt
              : `${title} · ←→ change`)
        }
      />
    );
  }
  const innerHeight = pickerHeight - BORDER_ROWS;

  // Keep the list within the current section; search results have a separate window.
  const countWindowLines = (start: number, end: number): number => {
    let lines = 0;
    for (let fieldIdx = start; fieldIdx < end; fieldIdx++) {
      lines += fieldLineCount(fieldIdx);
    }
    return lines;
  };

  // Window start for a given width N, centered on `field` (clamped as
  // before). The window grows by exactly one field per step, so the exact
  // row count is monotone in N and binary search finds the maximum fit.
  const windowStartFor = (n: number): number =>
    Math.max(sectionStart, Math.min(field - Math.floor(n / 2), sectionEnd - n));

  const windowFits = (fieldCount: number): boolean => {
    const start = windowStartFor(fieldCount);
    const end = start + fieldCount;
    const scrollIndicatorRows = Number(start > sectionStart) + Number(end < sectionEnd);
    const chromeRows = BASE_CHROME_ROWS + scrollIndicatorRows + (hint && !compact ? 1 : 0);
    return countWindowLines(start, end) + chromeRows <= innerHeight;
  };

  let lo = 1;
  let hi = sectionEnd - sectionStart;
  let VISIBLE_FIELDS = Math.min(1, hi);
  while (lo <= hi) {
    const mid = Math.floor((lo + hi) / 2);
    if (windowFits(mid)) {
      VISIBLE_FIELDS = mid;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }

  const windowStart = windowStartFor(VISIBLE_FIELDS);
  const windowEnd = windowStart + VISIBLE_FIELDS;
  const fieldsAbove = windowStart - sectionStart;
  const fieldsBelow = sectionEnd - windowEnd;

  // Filter-mode window has no section headers. Use the most expensive
  // matching field as the per-result budget so broad queries cannot overflow,
  // while short rows are not all charged a stale worst-case width estimate.
  const maxFilteredFieldLines = Math.max(
    1,
    ...rankedResults.map((result) => fieldLineCount(result.field)),
  );
  const FILTER_CHROME_ROWS = BASE_CHROME_ROWS + 2; // worst-case above + below indicators
  const FILTER_VISIBLE_FIELDS = Math.max(
    1,
    Math.floor(
      (innerHeight - FILTER_CHROME_ROWS - (hint && !compact ? 1 : 0)) / maxFilteredFieldLines,
    ),
  );
  const filterMatchCount = rankedResults.length;
  const filterSelectedIdx = filteredFieldIndices.indexOf(displayedField);
  const filterWindowStart =
    !filterActive || filterMatchCount <= FILTER_VISIBLE_FIELDS || filterSelectedIdx < 0
      ? 0
      : Math.max(
          0,
          Math.min(
            filterSelectedIdx - Math.floor(FILTER_VISIBLE_FIELDS / 2),
            filterMatchCount - FILTER_VISIBLE_FIELDS,
          ),
        );
  const filterWindowEnd = Math.min(filterWindowStart + FILTER_VISIBLE_FIELDS, filterMatchCount);
  const filterHasAbove = filterActive && filterWindowStart > 0;
  const filterHasBelow = filterActive && filterWindowEnd < filterMatchCount;

  return (
    <Box
      flexDirection="column"
      borderStyle="round"
      borderColor={theme.borderActive}
      paddingX={1}
      maxHeight={pickerHeight}
      overflowY="hidden"
    >
      <Text color={theme.accent} bold wrap="truncate-end">
        {title}
      </Text>
      {filterActive ? (
        <Text
          wrap="truncate-end"
          color={theme.accent}
          bold
        >{`Filter: ${filter} (${filteredFieldIndices.length} match${filteredFieldIndices.length === 1 ? '' : 'es'})${searchField === undefined ? '' : ` · ${searchControls}`}`}</Text>
      ) : (
        <Text dimColor wrap="truncate-end">
          {searching ? searchPrompt : legend}
        </Text>
      )}
      {filterActive && filterHasAbove ? (
        <Text
          dimColor
        >{`  ↑ ${filterWindowStart} match${filterWindowStart === 1 ? '' : 'es'} above`}</Text>
      ) : null}
      {!filterActive && fieldsAbove > 0 ? (
        <Text dimColor>{`  ↑ ${fieldsAbove} field${fieldsAbove === 1 ? '' : 's'} above`}</Text>
      ) : null}
      {filterActive && filteredFieldIndices.length === 0 ? (
        <Text dimColor italic>
          No matching settings rows.
        </Text>
      ) : null}
      <SettingsPickerRowList
        rows={rows}
        field={displayedField}
        fieldRowIndex={fieldRowIndex}
        filterActive={filterActive}
        rankedResults={rankedResults}
        highlightSegments={highlightSegments}
        windowStart={windowStart}
        windowEnd={windowEnd}
        filterWindowStart={filterWindowStart}
        filterWindowEnd={filterWindowEnd}
        compactWidth={compact ? contentWidth : undefined}
      />
      {filterActive && filterHasBelow ? (
        <Text
          dimColor
        >{`  ↓ ${filterMatchCount - filterWindowEnd} match${filterMatchCount - filterWindowEnd === 1 ? '' : 'es'} below`}</Text>
      ) : null}
      {!filterActive && fieldsBelow > 0 ? (
        <Text dimColor>{`  ↓ ${fieldsBelow} field${fieldsBelow === 1 ? '' : 's'} below`}</Text>
      ) : null}
      <Text dimColor wrap="truncate-end">
        {compact && hint
          ? hint
          : configScope === 'project'
            ? 'Persisted to <project>/.wrongstack/config.json'
            : `Persisted to ${profileConfigPath}`}
      </Text>
      {hint && !compact ? (
        <Text color="yellow" wrap="truncate-end">
          {hint}
        </Text>
      ) : null}
    </Box>
  );
}
