import type React from 'react';
import type { MutableRefObject } from 'react';
import { memo, useLayoutEffect, useMemo } from 'react';
import { useActiveTheme } from '../hooks/use-active-theme.js';
import { Box, type DOMElement, measureElement, Text, useInput } from '../ink.js';
import { displayWidth, sanitizeTerminalText } from '../terminal-width.js';
import { theme } from '../theme.js';
import { inspectTextForEntries, inspectTitleForEntries } from './history/copy-icon.js';
import { INSPECT_ICON, LIVE_TOOL_INSPECT_ID } from './history/tool-card-geometry.js';
import type { HistoryEntry } from './history/types.js';
import { SettlingAccent } from './settling-accent.js';

export const INSPECT_OVERLAY_MIN_ROWS = 15;
const INSPECT_BODY_CHAR_CAP = 200_000;
const INSPECT_COPY_LABEL = '[Copy]';
// Both labels occupy the same six cells, keeping the copy hit target fixed.
const INSPECT_COPIED_LABEL = 'Copied';
const INSPECT_CLOSE_LABEL = '[Close]';
const INSPECT_HEADER_BUTTON_GAP = 1;

export type InspectOverlayHeaderAction = 'copy' | 'close';

export function resolveInspectOverlayContent(
  overlay: { entryId: number; entryIds?: readonly number[] | undefined },
  entries: readonly HistoryEntry[],
  toolStream: { name: string; text: string } | null,
): { title: string; body: string } {
  if (overlay.entryId === LIVE_TOOL_INSPECT_ID) {
    return {
      title: toolStream ? `${toolStream.name} · live` : 'Tool output',
      body:
        toolStream?.text ||
        (toolStream ? 'Waiting for output…' : 'This tool is no longer running.'),
    };
  }
  const ids = overlay.entryIds ?? [overlay.entryId];
  const byId = new Map(entries.map((entry) => [entry.id, entry]));
  const selected = ids
    .map((id) => byId.get(id))
    .filter((entry): entry is HistoryEntry => entry !== undefined);
  if (selected.length === 0) {
    return { title: 'Tool output', body: 'This result is no longer in chat history.' };
  }
  return {
    title: inspectTitleForEntries(selected),
    body: inspectTextForEntries(selected),
  };
}

const inspectGraphemes = new Intl.Segmenter(undefined, { granularity: 'grapheme' });

export function wrapInspectLines(text: string, width: number): string[] {
  const w = Math.max(1, width);
  const capped = text.length > INSPECT_BODY_CHAR_CAP;
  // Cut at a grapheme boundary even when the display cap lands inside emoji.
  const end = capped
    ? (inspectGraphemes.segment(text).containing(INSPECT_BODY_CHAR_CAP)?.index ??
      INSPECT_BODY_CHAR_CAP)
    : text.length;
  const source = capped
    ? `${text.slice(0, end)}\n… truncated (${text.length - end} more chars)`
    : text;
  const rows: string[] = [];
  for (const line of sanitizeTerminalText(source).split('\n')) {
    let row = '';
    let used = 0;
    for (const { segment } of inspectGraphemes.segment(line)) {
      const columns = displayWidth(segment);
      if (used + columns > w && row) {
        rows.push(row);
        row = '';
        used = 0;
      }
      row += columns > w ? '…' : segment;
      used += columns > w ? 1 : columns;
    }
    rows.push(row);
  }
  return rows;
}

export function inspectOverlaySize(
  termCols: number,
  viewportRows: number,
): {
  width: number;
  height: number;
} {
  const width = Math.max(1, Math.min(termCols, Math.max(24, Math.floor(termCols * 0.9))));
  const preferred = Math.max(INSPECT_OVERLAY_MIN_ROWS, Math.floor(viewportRows * 0.85));
  const height = Math.max(0, Math.min(viewportRows, preferred));
  return { width, height };
}

/**
 * Resolve a terminal click against the two fixed-width controls rendered at
 * the right edge of the centered inspect-overlay title row. Mouse coordinates
 * are the terminal protocol's one-based cells.
 */
export function inspectOverlayHeaderActionAt(
  header: DOMElement | null,
  x: number,
  y: number,
): InspectOverlayHeaderAction | null {
  if (!header) return null;
  const measured = measureElement(header);
  // Ink reports zero-based positions; SGR mouse coordinates are one-based.
  const headerRow = measured.y + 1;
  if (y !== headerRow) return null;
  const contentRight = measured.x + measured.width;
  const closeStart = contentRight - INSPECT_CLOSE_LABEL.length + 1;
  const copyEnd = closeStart - INSPECT_HEADER_BUTTON_GAP - 1;
  const copyStart = copyEnd - INSPECT_COPY_LABEL.length + 1;
  if (x >= copyStart && x <= copyEnd) return 'copy';
  if (x >= closeStart && x <= contentRight) return 'close';
  return null;
}

const SCROLLBAR_TRACK_GLYPH = '░';
const SCROLLBAR_THUMB_GLYPH = '█';

/**
 * Thumb geometry for the overlay's vertical scrollbar. The track is
 * `visibleRows` tall; when the wrapped body fits, the thumb covers the whole
 * (dim) track. Otherwise the thumb length is proportional to the visible
 * fraction and travels from the top (offset 0) to flush bottom
 * (offset = totalRows - visibleRows).
 */
export function scrollbarThumbGeometry(
  totalRows: number,
  visibleRows: number,
  offset: number,
): { thumbStart: number; thumbLength: number } {
  const track = Math.max(1, visibleRows);
  if (totalRows <= track) return { thumbStart: 0, thumbLength: track };
  const maxScroll = Math.max(1, totalRows - visibleRows);
  const thumbLength = Math.max(
    1,
    Math.min(track - 1, Math.round((visibleRows / totalRows) * track)),
  );
  const travel = track - thumbLength;
  const clamped = Math.max(0, Math.min(offset, maxScroll));
  return { thumbStart: Math.round((clamped / maxScroll) * travel), thumbLength };
}

interface InspectOverlayProps {
  title: string;
  body: string;
  scroll: number;
  termCols: number;
  viewportRows: number;
  onScroll: (delta: number | 'start' | 'end') => void;
  onScrollLimit?: (maxScroll: number) => void;
  onClose: () => void;
  copied?: boolean | undefined;
  headerRef?: MutableRefObject<DOMElement | null> | undefined;
}

export const InspectOverlay = memo(function InspectOverlay({
  title,
  body,
  scroll,
  termCols,
  viewportRows,
  onScroll,
  onScrollLimit,
  onClose,
  copied = false,
  headerRef,
}: InspectOverlayProps): React.ReactElement {
  useActiveTheme();
  const { width, height } = inspectOverlaySize(termCols, viewportRows);
  const framed = width >= 24 && height >= 5;
  const padding = framed ? 1 : 0;
  const innerWidth = width - (framed ? 4 : 0);
  const showControls = innerWidth >= INSPECT_COPY_LABEL.length + 1 + INSPECT_CLOSE_LABEL.length;
  const showDetails = height >= (framed ? 6 : 3);
  const showScrollbar = innerWidth >= 8;
  const contentWidth = innerWidth - Number(showScrollbar);
  const bodyRows = Math.max(0, height - 1 - (framed ? 2 : 0) - Number(showDetails));
  const lines = useMemo(() => wrapInspectLines(body, contentWidth), [body, contentWidth]);
  const maxScroll = Math.max(0, lines.length - bodyRows);
  const offset = Math.max(0, Math.min(scroll, maxScroll));
  const visible = lines.slice(offset, offset + bodyRows);
  const page = Math.max(1, bodyRows - 1);
  const scrollable = maxScroll > 0;
  const { thumbStart, thumbLength } = scrollbarThumbGeometry(lines.length, bodyRows, offset);

  // Share the measured bound with the reducer so routed wheel events and
  // keyboard events both clamp against the same viewport.
  useLayoutEffect(() => {
    onScrollLimit?.(maxScroll);
  }, [maxScroll, onScrollLimit]);

  useInput((input, key) => {
    if (key.escape || input === 'q') {
      onClose();
      return;
    }
    if (key.upArrow) onScroll(-1);
    else if (key.downArrow) onScroll(1);
    else if (key.pageUp) onScroll(-page);
    else if (key.pageDown) onScroll(page);
    else if (key.home) onScroll('start');
    else if (key.end) onScroll('end');
  });

  const moreAbove = offset;
  const moreBelow = Math.max(0, lines.length - offset - visible.length);

  return (
    <Box
      width={termCols}
      height={viewportRows}
      alignItems="center"
      justifyContent="center"
      flexShrink={0}
    >
      <Box
        flexDirection="column"
        width={width}
        height={height}
        borderStyle={framed ? 'round' : undefined}
        borderColor={theme.accent}
        paddingX={padding}
        overflowY="hidden"
      >
        {height > 0 ? (
          <Box
            ref={showControls ? headerRef : undefined}
            flexDirection="row"
            height={1}
            flexShrink={0}
          >
            <Box flexGrow={1} overflowX="hidden">
              <Text bold color={theme.accent} wrap="truncate-end">
                {`${INSPECT_ICON} ${title}`}
              </Text>
            </Box>
            {width >= 48 ? (
              <Text dimColor>{`${lines.length} line${lines.length === 1 ? '' : 's'} · `}</Text>
            ) : null}
            {showControls ? (
              <>
                {copied ? (
                  <SettlingAccent color={theme.success}>{INSPECT_COPIED_LABEL}</SettlingAccent>
                ) : (
                  <Text bold color={theme.accent}>
                    {INSPECT_COPY_LABEL}
                  </Text>
                )}
                <Text> </Text>
                <Text bold color={theme.accent}>
                  {INSPECT_CLOSE_LABEL}
                </Text>
              </>
            ) : (
              <Text wrap="truncate-end" color={theme.accent}>
                {copied ? '✓ · Esc' : 'c · Esc'}
              </Text>
            )}
          </Box>
        ) : null}
        {showDetails ? (
          <Text dimColor wrap="truncate-end">
            {moreAbove > 0 ? `↑ ${moreAbove} more` : ''}
            {moreAbove > 0 && moreBelow > 0 ? '  ' : ''}
            {moreBelow > 0 ? `↓ ${moreBelow} more` : ''}
            {moreAbove > 0 || moreBelow > 0 ? ' · ' : ''}c copy · Esc close
          </Text>
        ) : null}
        {bodyRows > 0 ? (
          <Box flexDirection="row" height={bodyRows} overflowY="hidden">
            <Box flexDirection="column" width={contentWidth} overflowY="hidden">
              {visible.map((line, i) => (
                <Text key={`${offset}-${i}`} wrap="truncate">
                  {line.length > 0 ? line : ' '}
                </Text>
              ))}
            </Box>
            {showScrollbar ? (
              <Box flexDirection="column" width={1} flexShrink={0}>
                {Array.from({ length: bodyRows }, (_, row) => {
                  const inThumb = row >= thumbStart && row < thumbStart + thumbLength;
                  return (
                    <Text
                      key={row}
                      color={inThumb && scrollable ? theme.accent : undefined}
                      dimColor={!inThumb || !scrollable}
                    >
                      {inThumb ? SCROLLBAR_THUMB_GLYPH : SCROLLBAR_TRACK_GLYPH}
                    </Text>
                  );
                })}
              </Box>
            ) : null}
          </Box>
        ) : null}
      </Box>
    </Box>
  );
});
