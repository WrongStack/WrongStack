import type React from 'react';
import { Text } from '../../ink.js';
import {
  displayWidth,
  sanitizeTerminalText,
  truncateDisplay,
  truncateDisplayStart,
} from '../../terminal-width.js';
import { theme } from '../../theme.js';
import { fitToolPath } from './basic-format.js';
import type { ToolVisualLine, ToolVisualLineKind } from './tool-visual-types.js';

function singleLine(value = ''): string {
  return sanitizeTerminalText(value).replace(/[\r\n\t]/g, ' ');
}

/** Locate literal hits without evaluating user-supplied regular expressions. */
function matchSnippet(value: string, term: string, budget: number): string {
  const text = value.trimStart();
  if (!term || displayWidth(text) <= budget) return truncateDisplay(text, budget);
  const start = text.indexOf(term);
  if (start <= 0) return truncateDisplay(text, budget);
  const tail = text.slice(start);
  const spare = budget - displayWidth(term);
  if (spare < 2) return truncateDisplay(tail, budget, spare >= 0 ? '' : '…');
  const left = Math.max(Math.floor(spare / 2), budget - displayWidth(tail));
  const prefix = truncateDisplayStart(text.slice(0, start), left);
  return truncateDisplay(prefix + tail, budget);
}

export function ToolOutputLines({
  headerShowsStatus,
  searchTerm,
  lines,
  contentWidth = 94,
}: {
  lines: ToolVisualLine[];
  headerShowsStatus?: boolean | undefined;
  searchTerm?: string | undefined;
  contentWidth?: number;
  hasFollowingBlock?: boolean | undefined;
}): React.ReactElement {
  // The card already supplies its outer padding. Share the remaining cells
  // between the location and the snippet rather than clipping each separately.
  const width = Math.max(1, contentWidth - 2);
  const numbers = lines.map((row) => singleLine(row.lineNo));
  const numberWidth = Math.max(0, ...numbers.map((n) => displayWidth(n)));
  const paths = lines.map((row) => singleLine(row.path));
  const term = singleLine(searchTerm).trim();
  const pathWidth = Math.min(
    Math.max(
      0,
      width - numberWidth - 5 - Math.min(Math.floor(width * 0.45), displayWidth(term) + 2),
    ),
    Math.floor(width * 0.45),
    Math.max(0, ...paths.map((path, i) => (numbers[i] ? displayWidth(path) : 0))),
  );

  return (
    <>
      {lines.map((line, i) => {
        const color = colorForVisualKind(line.kind);
        const marker =
          (headerShowsStatus && i === 0) || (line.kind === 'ok' && line.marker === 'ok ')
            ? ''
            : truncateDisplay(singleLine(line.marker), width);
        const number = numbers[i];
        const location = number ? `${number.padStart(numberWidth)} · ` : '';
        const room = Math.max(0, width - displayWidth(marker) - displayWidth(location));
        const path = paths[i] ?? '';
        const text = singleLine(line.text);
        const gap = path && (number || text) ? 2 : 0;
        let pathBudget = number ? pathWidth : text ? Math.ceil(room * 0.65) : room;
        if (path && !number && line.kind === 'error') {
          const basename = path.split(/[\\/]/u).pop() ?? '';
          pathBudget = Math.max(
            Math.min(displayWidth(basename), Math.floor(room * 0.45)),
            room - displayWidth(text) - gap,
          );
        }
        const visiblePath = path
          ? fitToolPath(path, Math.max(0, Math.min(room - gap, pathBudget)))
          : '';
        const repeated = number && numbers[i - 1] && path === paths[i - 1];
        const label = repeated ? '' : visiblePath;
        const column = number && path ? pathWidth : displayWidth(label);
        const padding = ' '.repeat(column - displayWidth(label) + gap);
        const budget = Math.max(0, room - column - gap);
        const snippet =
          line.marker && line.compactText && displayWidth(text) > budget
            ? truncateDisplay(singleLine(line.compactText), budget)
            : line.kind === 'match'
              ? matchSnippet(text, term, budget)
              : truncateDisplay(text, budget);
        return (
          <Text key={`${line.kind}-${i}`}>
            {'  '}
            {marker ? (
              <Text color={color} bold>
                {marker}
              </Text>
            ) : null}
            {label ? <Text color={theme.accent}>{label}</Text> : null}
            {padding}
            {location ? <Text color={theme.textMuted}>{location}</Text> : null}
            <Text color={color}>{snippet}</Text>
          </Text>
        );
      })}
    </>
  );
}

function colorForVisualKind(kind: ToolVisualLineKind): string {
  switch (kind) {
    case 'ok':
      return theme.textSecondary;
    case 'warn':
      return theme.warn;
    case 'error':
    case 'stderr':
      return theme.error;
    case 'context':
    case 'meta':
    case 'path':
      return theme.textMuted;
    case 'stdout':
      return theme.textSecondary;
    case 'match':
    case 'code':
      return theme.textPrimary;
  }
}
