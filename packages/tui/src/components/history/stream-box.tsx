import React from 'react';
import { useActiveTheme } from '../../hooks/use-active-theme.js';
import { Box, Text, useAnimation } from '../../ink.js';
import { useMotionStatic } from '../../motion.js';
import { useSecondTick } from '../../second-clock.js';
import { sanitizeTerminalText, truncateDisplay } from '../../terminal-width.js';
import { theme } from '../../theme.js';
import { getToolVisual } from '../../tool-glyph.js';
import { fmtDuration } from './basic-format.js';
import { HistoryRail } from './entry-helpers.js';
import { INSPECT_PREFIX, TOOL_CARD_INDENT } from './tool-card-geometry.js';

export const MAX_STREAM_DISPLAY_CHARS = 480;
const MAX_STREAM_LINES = 8;
const WRITE_CREATE_STREAM_LINES = 3;
export const TOOL_STREAM_MARGIN_Y = 1;
const TOOL_STREAM_HEADER_ROWS = 1;

const ASSISTANT_STREAM_LINES = 6;
const ASSISTANT_STREAM_MARGIN_ROWS = 2;
const ASSISTANT_STREAM_HEADER_ROWS = 0;

/** Fixed layout height of the live assistant-stream tail for scroll-range math. */
export function assistantStreamBoxHeight(): number {
  return ASSISTANT_STREAM_MARGIN_ROWS + ASSISTANT_STREAM_HEADER_ROWS + ASSISTANT_STREAM_LINES;
}

/** Fixed layout height of the live tool-stream tail for scroll-range math. */
export function toolStreamBoxHeight(name: string): number {
  const contentRows = name === 'write' ? WRITE_CREATE_STREAM_LINES : MAX_STREAM_LINES;
  return TOOL_STREAM_MARGIN_Y * 2 + TOOL_STREAM_HEADER_ROWS + contentRows;
}

/** A started tool without partial output occupies one stable live-tail row. */
export function toolPendingLineHeight(): number {
  return 1;
}

export const ToolPendingLine = React.memo(function ToolPendingLine({
  name,
  startedAt,
  termWidth,
}: {
  name: string;
  startedAt: number;
  termWidth: number;
}): React.ReactElement {
  useActiveTheme();
  const motionStatic = useMotionStatic();
  const { frame } = useAnimation({ interval: 320, isActive: !motionStatic });
  useSecondTick(motionStatic); // Elapsed time is still useful without decorative motion.
  const { glyph, color } = getToolVisual(name);
  const pulse = motionStatic ? '•' : (['·', '◦', '•', '◦'][frame % 4] ?? '•');
  return (
    <HistoryRail color={color}>
      <Text wrap="truncate-end">
        <Text color={color}>{`${pulse} ${glyph} `}</Text>
        <Text bold color={theme.textPrimary}>
          {truncateDisplay(sanitizeTerminalText(name), Math.max(1, termWidth - 27))}
        </Text>
        <Text dimColor>{` · In progress · ${fmtDuration(Date.now() - startedAt)}`}</Text>
      </Text>
    </HistoryRail>
  );
});

/**
 * Build the CONSTANT-height content block for the live tool-stream box: always
 * exactly `maxLines` rows, newest-pinned-to-bottom, every line truncated to
 * `contentWidth` so nothing wraps. Holding the row count fixed is what stops the
 * live region from growing (and thus scrolling the terminal + leaking the header
 * into scrollback) as output streams in. Pure + exported for testing.
 */
export function streamBoxRows(
  text: string,
  maxLines: number,
  contentWidth: number,
): Array<{ text: string; italic?: boolean | undefined }> {
  const trunc = (line: string) => truncateDisplay(line, contentWidth);
  const lines = sanitizeTerminalText(text).split('\n');
  const totalLines = lines.length;
  const hidden = Math.max(0, totalLines - maxLines);
  const rows: Array<{ text: string; italic?: boolean | undefined }> = [];
  if (hidden > 0) {
    rows.push({ text: `  … ${hidden} more line${hidden === 1 ? '' : 's'} above`, italic: true });
    for (const line of lines.slice(totalLines - (maxLines - 1))) rows.push({ text: trunc(line) });
  } else {
    for (let i = 0; i < maxLines - totalLines; i++) rows.push({ text: '' });
    for (const line of lines) rows.push({ text: trunc(line) });
  }
  return rows;
}

export const ToolStreamBox = React.memo(function ToolStreamBox({
  name,
  text,
  startedAt,
  termWidth,
  inspectable = false,
}: {
  name: string;
  text: string;
  startedAt: number;
  termWidth: number;
  inspectable?: boolean | undefined;
}): React.ReactElement {
  useActiveTheme();
  const { glyph, color } = getToolVisual(name);
  // This box only exists for an active tool; share its elapsed-time clock with
  // every other Ink animation instead of owning another interval.
  useAnimation({ interval: 1_000 });

  const elapsedMs = Date.now() - startedAt;
  const safeName = sanitizeTerminalText(name);
  const streamLines = name === 'write' ? WRITE_CREATE_STREAM_LINES : MAX_STREAM_LINES;
  const totalLines = text.split('\n').length;
  const hidden = Math.max(0, totalLines - streamLines);
  const contentWidth = Math.max(1, Math.min(termWidth - 4, 100));
  // Constant-height content block (see streamBoxRows): the live region must not
  // grow row-by-row as output streams, or it scrolls the terminal and leaks the
  // "◆ <tool> ⏱ …" header into scrollback on every update in inline mode.
  const rows = streamBoxRows(text, streamLines, contentWidth);
  const isWritePreview = name === 'write';

  return (
    <Box flexDirection="column" marginY={TOOL_STREAM_MARGIN_Y}>
      <Text wrap="truncate-end">
        <Text color={theme.accent}>{inspectable ? INSPECT_PREFIX : TOOL_CARD_INDENT}</Text>
        <Text color={color}>{glyph} </Text>
        <Text bold color={theme.textPrimary}>
          {isWritePreview ? 'write · Creating file' : safeName}
        </Text>
        <Text dimColor>{`  · ${fmtDuration(elapsedMs)}`}</Text>
        {hidden > 0 ? <Text dimColor>{`  (${totalLines} lines, last ${streamLines})`}</Text> : null}
      </Text>
      <Box flexDirection="column" paddingLeft={2}>
        {rows.map((r, i) => (
          <Text
            key={i}
            color={isWritePreview ? theme.textMuted : theme.textSecondary}
            italic={Boolean(r.italic)}
            dimColor={Boolean(r.italic)}
          >
            {r.text || ' '}
          </Text>
        ))}
      </Box>
    </Box>
  );
});

export const AssistantStreamBox = React.memo(function AssistantStreamBox({
  text,
  termWidth,
}: {
  text: string;
  termWidth: number;
}): React.ReactElement {
  useActiveTheme();
  const contentWidth = Math.max(1, Math.min(termWidth - 4, 100));
  const rows = streamBoxRows(text, ASSISTANT_STREAM_LINES, contentWidth);
  const color = theme.assistant ?? 'cyan';

  return (
    <HistoryRail color={color} marginY={1}>
      {rows.map((r, i) => (
        <Text
          key={i}
          color={theme.textPrimary}
          italic={Boolean(r.italic)}
          dimColor={Boolean(r.italic)}
        >
          {r.text || ' '}
        </Text>
      ))}
    </HistoryRail>
  );
});

export function tailForDisplay(text: string, maxChars: number): string {
  if (text.length <= maxChars) return text;
  const cut = text.length - maxChars;
  const nl = text.indexOf('\n', cut);
  if (nl !== -1 && nl < cut + 80) {
    return `… ${text.slice(nl + 1)}`;
  }
  return `… ${text.slice(cut)}`;
}
