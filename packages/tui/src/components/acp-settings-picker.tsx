import { theme } from '../theme.js';
import { panelChrome, PanelHint, PanelTitle } from './panel-chrome.js';
import { acpAgentName } from '@wrongstack/contracts/types/agent-identity';
import type React from 'react';
import {
  type AcpPickerRow,
  type AcpPickerState,
  buildAcpPickerRows,
  filterAcpChoices,
} from '../acp-settings-picker-model.js';
import { useWindowedPicker } from '../hooks/use-windowed-picker.js';
import { Box, Text } from '../ink.js';
import { truncateDisplay } from '../terminal-width.js';

export interface AcpSettingsPickerProps {
  picker: AcpPickerState;
  columns?: number | undefined;
  maxRows?: number | undefined;
}

function riskColor(risk: 'danger' | 'caution' | undefined): string | undefined {
  if (risk === 'danger') return 'red';
  if (risk === 'caution') return 'yellow';
  return undefined;
}

function ChoicesSubView({
  agentName,
  row,
  selected,
  searchQuery,
  saving,
  hint,
  width,
  maxRows,
}: {
  agentName: string;
  row: AcpPickerRow;
  selected: number;
  searchQuery: string;
  saving: boolean;
  hint?: string | undefined;
  width: number;
  maxRows?: number | undefined;
}) {
  const filtered = filterAcpChoices(row.choices, searchQuery);
  const clamped = Math.max(0, Math.min(selected, Math.max(0, filtered.length - 1)));
  const { start, end, hasAbove, hasBelow } = useWindowedPicker({
    total: filtered.length,
    selected: clamped,
    chromeRows: 5,
    markerRows: 3,
    maxRows,
  });
  const visible = filtered.slice(start, end);

  return (
    <Box flexDirection="column" borderStyle="round" borderColor={panelChrome.border} paddingX={1}>
      <PanelTitle>
        {agentName} · {row.name} ({filtered.length}/{row.choices.length})
      </PanelTitle>
      <PanelHint>
        {saving ? 'Applying selection…' : 'Type to filter · ↑↓ move · Enter apply · Esc back'}
      </PanelHint>
      <Text color={searchQuery ? 'yellow' : 'gray'} wrap="truncate-end">
        Search: {searchQuery || '(type to filter)'}
      </Text>
      {hasAbove ? <Text dimColor> … {start} more above</Text> : null}
      {visible.length === 0 ? (
        <Text dimColor> No matching choices.</Text>
      ) : (
        visible.map((choice, j) => {
          const i = start + j;
          const active = i === clamped;
          const isCurrent = choice.value === row.currentValue;
          const marker = active ? '▸ ' : '  ';
          const badge = isCurrent ? ' ✓' : '';
          const riskTag =
            choice.risk === 'danger' ? ' [YOLO]' : choice.risk === 'caution' ? ' [auto]' : '';
          const lockTag = !choice.selectable ? ' (managed)' : '';
          const line = truncateDisplay(
            `${marker}${choice.name}${badge}${riskTag}${lockTag}`,
            Math.max(20, width - 4),
          );
          const color = active
            ? 'cyan'
            : !choice.selectable
              ? 'gray'
              : (riskColor(choice.risk) ?? (isCurrent ? 'green' : undefined));
          return (
            <Text
              key={choice.value}
              color={color}
              bold={active}
              dimColor={!choice.selectable}
              wrap="truncate-end"
            >
              {line}
            </Text>
          );
        })
      )}
      {hasBelow ? <Text dimColor> … {filtered.length - end} more below</Text> : null}
      {hint ? (
        <Text color={theme.warn} wrap="truncate-end">
          {hint}
        </Text>
      ) : null}
    </Box>
  );
}

/**
 * Interactive Ink overlay for configuring an ACP coding agent's model, effort,
 * extra options, and native YOLO/permission modes — with inline `←/→` cycling
 * for small selectors and type-to-filter search for large catalogs (OpenCode / Command Code).
 */
export function AcpSettingsPicker({
  picker,
  columns = 80,
  maxRows,
}: AcpSettingsPickerProps): React.ReactElement {
  const rows = buildAcpPickerRows(picker.agentId, picker.options, picker.modes);
  const agentName = acpAgentName(picker.agentId);
  const clampedRow = Math.max(0, Math.min(picker.rowSelected, Math.max(0, rows.length - 1)));
  const activeRow = rows[clampedRow];

  if (picker.view === 'choices' && activeRow) {
    return (
      <ChoicesSubView
        agentName={agentName}
        row={activeRow}
        selected={picker.choiceSelected}
        searchQuery={picker.searchQuery}
        saving={picker.saving}
        hint={picker.hint}
        width={columns}
        maxRows={maxRows}
      />
    );
  }

  const { start, end, hasAbove, hasBelow } = useWindowedPicker({
    total: rows.length,
    selected: clampedRow,
    chromeRows: 4,
    markerRows: 3,
    maxRows,
  });
  const visible = rows.slice(start, end);

  return (
    <Box flexDirection="column" borderStyle="round" borderColor={panelChrome.border} paddingX={1}>
      <PanelTitle>ACP · {agentName}</PanelTitle>
      <PanelHint>
        {picker.loading
          ? 'Reading agent settings…'
          : picker.saving
            ? 'Applying…'
            : '↑↓ field · ←→ cycle · Enter search/pick · r refresh · R reset · Esc close'}
      </PanelHint>
      {hasAbove ? <Text dimColor> … {start} more above</Text> : null}
      {!picker.loading && rows.length === 0 ? (
        <Text dimColor> This ACP agent does not advertise model, effort, or mode options.</Text>
      ) : (
        visible.map((row, j) => {
          const i = start + j;
          const active = i === clampedRow;
          const kindTag = row.kind === 'mode' ? '[mode] ' : '';
          const countTag = row.choices.length > 1 ? ` (${row.choices.length})` : '';
          const riskTag =
            row.currentRisk === 'danger'
              ? ' [YOLO]'
              : row.currentRisk === 'caution'
                ? ' [auto]'
                : '';
          const prefix = `${active ? '▸ ' : '  '}${kindTag}${row.name}: `;
          const valueText = `${row.currentLabel}${riskTag}${countTag}`;
          const line = truncateDisplay(`${prefix}${valueText}`, Math.max(20, columns - 4));
          const color = active ? 'cyan' : riskColor(row.currentRisk);
          return (
            <Text key={`${row.kind}:${row.id}`} color={color} bold={active} wrap="truncate-end">
              {line}
            </Text>
          );
        })
      )}
      {hasBelow ? <Text dimColor> … {rows.length - end} more below</Text> : null}
      {picker.hint ? (
        <Text color={theme.warn} wrap="truncate-end">
          {picker.hint}
        </Text>
      ) : null}
    </Box>
  );
}
