import type React from 'react';
import { Text } from '../ink.js';
import { displayWidth, padDisplayEnd, truncateDisplay } from '../terminal-width.js';
import { theme } from '../theme.js';
import type { SettingsFilterResult, SettingsHighlightSegment } from './settings-picker-filter.js';

export interface SettingsPickerRowData {
  section?: string | undefined;
  label?: string | undefined;
  value?: string | undefined;
  detail?: string | undefined;
}

interface SettingsPickerRowListProps {
  compactWidth?: number | undefined;
  rows: readonly SettingsPickerRowData[];
  field: number;
  fieldRowIndex: readonly number[];
  filterActive: boolean;
  rankedResults: readonly SettingsFilterResult[];
  highlightSegments: (label: string) => readonly SettingsHighlightSegment[];
  windowStart: number;
  windowEnd: number;
  filterWindowStart: number;
  filterWindowEnd: number;
}

function renderPickerRow(
  row: SettingsPickerRowData,
  fieldIdx: number,
  selected: boolean,
  filterActive: boolean,
  highlightSegments: (label: string) => readonly SettingsHighlightSegment[],
  compactWidth?: number,
): React.ReactElement {
  if (compactWidth !== undefined) {
    const value = truncateDisplay(String(row.value ?? ''), 12);
    const labelWidth = Math.max(1, compactWidth - displayWidth(value) - 4);
    return (
      <Text
        key={`row-${fieldIdx}`}
        inverse={selected}
        color={selected ? theme.accent : undefined}
        wrap="truncate-end"
      >
        {selected ? '› ' : '  '}
        {padDisplayEnd(truncateDisplay(row.label ?? '', labelWidth), labelWidth)}{' '}
        <Text color={selected ? undefined : theme.textSecondary}>{value}</Text>
      </Text>
    );
  }
  const labelStr = row.label ?? '';
  const segments = highlightSegments(labelStr);
  const padNeeded = Math.max(0, 26 - labelStr.length);
  return (
    <Text
      key={`row-${fieldIdx}`}
      inverse={selected}
      color={selected ? theme.accent : theme.textPrimary}
    >
      {selected ? '› ' : '  '}
      {filterActive ? (
        <>
          {segments.map((seg, j) => (
            <Text key={j} bold color={seg.match ? theme.accent : theme.textSecondary}>
              {seg.text}
            </Text>
          ))}
          <Text bold dimColor>
            {' '.repeat(padNeeded)}
          </Text>
        </>
      ) : (
        <Text bold={selected}>{labelStr.padEnd(26)}</Text>
      )}
      <Text color={selected ? undefined : theme.textSecondary}>
        {String(row.value ?? '').padEnd(12)}
      </Text>
      {selected && row.detail ? <Text> {row.detail}</Text> : null}
    </Text>
  );
}

export function SettingsPickerRowList({
  compactWidth,
  rows,
  field,
  fieldRowIndex,
  filterActive,
  rankedResults,
  highlightSegments,
  windowStart,
  windowEnd,
  filterWindowStart,
  filterWindowEnd,
}: SettingsPickerRowListProps): React.ReactElement {
  if (filterActive) {
    return (
      <>
        {rankedResults.slice(filterWindowStart, filterWindowEnd).map((result) => {
          const fieldIdx = result.field;
          const rowIdx = fieldRowIndex[fieldIdx] ?? -1;
          const row = rows[rowIdx];
          if (!row?.label) return null;
          return renderPickerRow(
            row,
            fieldIdx,
            fieldIdx === field,
            true,
            highlightSegments,
            compactWidth,
          );
        })}
      </>
    );
  }

  return (
    <>
      {fieldRowIndex.slice(windowStart, windowEnd).map((rowIndex, index) => {
        const row = rows[rowIndex];
        if (!row) return null;
        const fieldAtRow = windowStart + index;
        return renderPickerRow(
          row,
          fieldAtRow,
          fieldAtRow === field,
          false,
          highlightSegments,
          compactWidth,
        );
      })}
    </>
  );
}
