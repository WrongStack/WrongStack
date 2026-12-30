import { panelFocus } from './panel-chrome.js';
import type React from 'react';
import { Text } from '../ink.js';
import {
  displayWidth,
  padDisplayEnd,
  sanitizeTerminalText,
  truncateDisplay,
  truncateDisplayStart,
} from '../terminal-width.js';
import { theme } from '../theme.js';
import type { SettingsHighlightSegment } from './settings-picker-filter.js';

export interface SettingsPickerRowData {
  section?: string | undefined;
  label?: string | undefined;
  value?: string | undefined;
  detail?: string | undefined;
}

/**
 * One visual line of the picker list. Section headers sit inline with their
 * fields so the list reads as one grouped document at a fixed height; `blank`
 * pads a short search result so the box keeps its size.
 */
export type SettingsPickerListEntry =
  | { kind: 'header'; title: string; current: boolean }
  | { kind: 'field'; field: number; tag?: string | undefined }
  | { kind: 'blank' };

/** Smallest value slot that still earns a section tag beside it. */
const MIN_VALUE_BESIDE_TAG = 8;

interface SettingsPickerRowListProps {
  width: number;
  rows: readonly SettingsPickerRowData[];
  field: number;
  fieldRowIndex: readonly number[];
  entries: readonly SettingsPickerListEntry[];
  highlightSegments: (label: string) => readonly SettingsHighlightSegment[];
}

const EDITING_CARET = '▏';

function valueColor(value: string): string {
  if (value === 'on') return theme.success;
  if (value === 'off') return theme.textMuted;
  return theme.textSecondary;
}

function SectionHeader({
  title,
  current,
  width,
}: {
  title: string;
  current: boolean;
  width: number;
}): React.ReactElement {
  const name = truncateDisplay(title, Math.max(1, width - 4));
  const rule = '─'.repeat(Math.max(0, width - displayWidth(name) - 4));
  return (
    <Text wrap="truncate-end" color={current ? theme.accent : theme.textMuted} bold={current}>
      {`── ${name} `}
      <Text color={current ? theme.borderActive : theme.borderSubtle} bold={false}>
        {rule}
      </Text>
    </Text>
  );
}

export function SettingsPickerRowList({
  width,
  rows,
  field,
  fieldRowIndex,
  entries,
  highlightSegments,
}: SettingsPickerRowListProps): React.ReactElement {
  // Two cells for focus, two for the gutter. Keep the value column fixed as
  // focus moves; long text must yield horizontally, never add a visual row.
  const labelWidth = Math.min(42, Math.floor((width - 4) * 0.62));
  const valueWidth = width - 4 - labelWidth;
  return (
    <>
      {entries.map((entry, index) => {
        if (entry.kind === 'blank') return <Text key={`blank-${index}`}> </Text>;
        if (entry.kind === 'header') {
          return (
            <SectionHeader
              key={`header-${entry.title}`}
              title={entry.title}
              current={entry.current}
              width={width}
            />
          );
        }
        const fieldIdx = entry.field;
        const row = rows[fieldRowIndex[fieldIdx] ?? -1];
        if (!row?.label) return null;
        const selected = fieldIdx === field;
        const label = row.label;
        const fittedLabel = truncateDisplay(label, labelWidth);
        const visibleLabelChars =
          fittedLabel === label ? label.length : fittedLabel.slice(0, -1).length;
        let remainingLabelChars = visibleLabelChars;
        const rawValue = sanitizeTerminalText(row.value ?? '').replace(/\n/g, ' ');
        const editing = rawValue.endsWith(EDITING_CARET);
        // Flat search results name their section at the right edge; the value
        // keeps priority, so a narrow pane drops the tag first.
        const tag = entry.tag ? truncateDisplay(entry.tag, 16) : '';
        const tagWidth = tag ? displayWidth(tag) + 1 : 0;
        const showTag = tagWidth > 0 && valueWidth - tagWidth >= MIN_VALUE_BESIDE_TAG;
        const valueSlot = showTag ? valueWidth - tagWidth : valueWidth;
        // The focused, cyclable value is framed by ‹ › so ←→ reads as "change
        // this"; an inline editor keeps its caret end visible instead.
        const framed = selected && !editing && rawValue.length > 0 && valueSlot >= 6;
        const innerWidth = framed ? valueSlot - 4 : valueSlot;
        const fittedValue = editing
          ? truncateDisplayStart(rawValue, innerWidth)
          : truncateDisplay(rawValue, innerWidth);
        const value = framed ? `‹ ${fittedValue} ›` : fittedValue;
        return (
          <Text
            key={fieldIdx}
            {...panelFocus(selected)}
            color={selected ? theme.accent : theme.textPrimary}
            wrap="truncate-end"
          >
            {selected ? '› ' : '  '}
            {highlightSegments(label).map((segment, i) => {
              const text = segment.text.slice(0, remainingLabelChars);
              remainingLabelChars -= text.length;
              return text ? (
                <Text
                  key={i}
                  bold={selected || segment.match}
                  color={segment.match ? theme.accent : undefined}
                >
                  {text}
                </Text>
              ) : null;
            })}
            {fittedLabel !== label ? '…' : ''}
            {' '.repeat(labelWidth - displayWidth(fittedLabel) + 2)}
            <Text color={selected ? undefined : valueColor(rawValue)} bold={selected}>
              {padDisplayEnd(value, valueSlot)}
            </Text>
            {showTag ? (
              <Text color={selected ? undefined : theme.textMuted} bold={false}>
                {` ${tag}`}
              </Text>
            ) : null}
          </Text>
        );
      })}
    </>
  );
}
