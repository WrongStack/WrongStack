import { fitPanelId, PanelHint, panelChrome, panelFocus, PanelTitle } from './panel-chrome.js';
import type React from 'react';
import { useActiveTheme } from '../hooks/use-active-theme.js';
import { useTerminalSize } from '../hooks/use-terminal-size.js';
import { useWindowedPicker } from '../hooks/use-windowed-picker.js';
import { Box, Text } from '../ink.js';
import { displayWidth, sanitizeTerminalText, truncateDisplayStart } from '../terminal-width.js';
import { theme } from '../theme.js';
import { CompactPicker } from './compact-picker.js';
import { pickerViewport } from './picker-viewport.js';

/** Resolve collisions only within the visible window, never across the whole file index. */
function fileLabels(paths: string[], width: number): string[] {
  const clean = paths.map((path) => sanitizeTerminalText(path).replace(/[\r\n\t]/gu, ' '));
  const groups = new Map<string, number[]>();
  const labels = clean.map((path, i) => {
    const label = truncateDisplayStart(path, width);
    const group = groups.get(label);
    if (group) group.push(i);
    else groups.set(label, [i]);
    return label;
  });
  for (const indices of groups.values()) {
    if (indices.length < 2) continue;
    const parts = indices.map((i) => clean[i]!.split(/[\\/]/u));
    const first = parts[0]!;
    let shared = 0;
    while (shared < first.length - 1 && parts.every((row) => row[shared] === first[shared]))
      shared++;
    // Use the shortest distinct directory prefix beside the filename.
    for (const [j, row] of parts.entries()) {
      const file = row.at(-1)!;
      const sep = clean[indices[j]!]!.includes('\\') ? '\\' : '/';
      let end = shared + 1;
      let sameDirectory = false;
      for (const other of parts) {
        if (row === other) continue;
        let index = shared;
        while (index < row.length - 1 && row[index] === other[index]) index++;
        if (index === row.length - 1 && row.length === other.length) sameDirectory = true;
        end = Math.max(end, index + 1);
      }
      const dir = row.slice(shared, Math.min(end, row.length - 1)).join(sep);
      const bridge = end < row.length - 1 ? sep + '…' + sep : sep;
      const room = width - displayWidth(bridge);
      if (room < 4) continue;
      if (!dir || sameDirectory) {
        labels[indices[j]!] = fitPanelId(file, width);
        continue;
      }
      const fileWidth = Math.min(
        displayWidth(file),
        Math.max(Math.floor(room * 0.55), room - displayWidth(dir)),
      );
      labels[indices[j]!] =
        fitPanelId(dir, room - fileWidth) + bridge + fitPanelId(file, fileWidth);
    }
  }
  return labels;
}

export interface FilePickerProps {
  query: string;
  matches: string[];
  selected: number;
  maxRows?: number | undefined;
  columns?: number | undefined;
}

export function FilePicker({
  query,
  matches,
  selected,
  maxRows,
  columns,
}: FilePickerProps): React.ReactElement {
  useActiveTheme();
  const terminal = useTerminalSize({ maxWidth: columns, allowZero: true });
  const viewport = pickerViewport(terminal, { columns, maxRows, reservedRows: 6 });
  const budget = viewport.rows;
  const focus = Math.max(0, Math.min(selected, matches.length - 1));
  const { start, end } = useWindowedPicker({
    total: matches.length,
    selected: focus,
    maxRows: budget,
    chromeRows: 4,
    minVisible: 1,
  });
  // A one-row pane still needs to distinguish adjacent results as the cursor moves.
  const labelStart = viewport.compact ? Math.max(0, focus - 3) : start;
  const visible = matches.slice(labelStart, viewport.compact ? focus + 4 : end);
  const labelWidth = Math.max(
    1,
    viewport.columns - (viewport.compact ? (budget === 1 ? 8 : 2) : 6),
  );
  const labels = fileLabels(visible, labelWidth);
  if (viewport.compact) {
    return (
      <CompactPicker
        label={labels[focus - labelStart]}
        emptyLabel="no matches"
        position={matches.length ? `${focus + 1}/${matches.length}` : 'no matches'}
        columns={viewport.columns}
        rows={budget}
        context={`@${query || '…'}`}
        action="attach"
        preserveEnd
      />
    );
  }
  const position = matches.length ? focus + 1 + '/' + matches.length : 'no matches';
  const queryWidth = Math.max(1, viewport.columns - 8 - displayWidth(position));
  return (
    <Box
      flexDirection="column"
      width={viewport.columns}
      borderStyle="round"
      borderColor={panelChrome.border}
      paddingX={1}
    >
      <PanelTitle>
        @{truncateDisplayStart(query || '…', queryWidth)} · {position}
      </PanelTitle>
      {matches.length === 0 ? (
        <Text color={theme.textSecondary} wrap="truncate-end">
          Try a different file name or path.
        </Text>
      ) : null}
      {visible.map((path, index) => {
        const active = start + index === focus;
        const label = labels[index]!;
        const match = query ? label.toLowerCase().indexOf(query.toLowerCase()) : -1;
        return (
          <Text
            key={path}
            wrap="truncate-end"
            {...panelFocus(active)}
            color={active ? theme.accent : theme.textPrimary}
          >
            {active ? '› ' : '  '}
            {match < 0 ? (
              label
            ) : (
              <>
                {label.slice(0, match)}
                <Text bold underline>
                  {label.slice(match, match + query.length)}
                </Text>
                {label.slice(match + query.length)}
              </>
            )}
          </Text>
        );
      })}
      <PanelHint width={viewport.columns - 4}>
        {matches.length ? '↑↓ · Enter attach · Esc cancel' : 'Esc cancel'}
      </PanelHint>
    </Box>
  );
}
