import { fitToolPath } from './basic-format.js';
import type React from 'react';
import { Box, Text } from '../../ink.js';
import { displayWidth, sanitizeTerminalText, truncateDisplay } from '../../terminal-width.js';
import { theme } from '../../theme.js';
import { mixHexColors } from '../../theme-utils.js';
import type { ToolResultViewMode } from '../../tool-result-view-mode.js';
import { glyphs } from '../../ui-glyphs.js';
import {
  INSPECT_PREFIX,
  TOOL_CARD_INDENT,
  VIEW_CONTROL_LESS,
  VIEW_CONTROL_MORE,
  VIEW_CONTROL_PREFIX,
} from './tool-card-geometry.js';

/**
 * Cells kept free at the right edge of a header. The meta is right-aligned, so
 * the row runs close to the edge; a terminal that draws a nerd-font or
 * ambiguous-width glyph one cell wider than `displayWidth` measures it must
 * still not wrap the header onto a second row (every row estimate assumes one).
 */
const HEADER_EDGE_SLACK = 2;
/** Text cells left after the interactive controls and status mark. */
export function toolGroupHeaderRoom(width: number, ok: boolean): number {
  return Math.max(
    1,
    width -
      HEADER_EDGE_SLACK -
      displayWidth(
        INSPECT_PREFIX + VIEW_CONTROL_PREFIX + (ok ? glyphs.success : glyphs.failure) + ' ',
      ),
  );
}

/** Minimum blank cells between the left run (title/detail) and the meta. */
const META_GAP = 2;
/** Title cells always allowed, however narrow the row. */
const MIN_TITLE_CAP = 12;
/** Detail cells a long title must leave free (a call count, a path head). */
const MIN_DETAIL_RESERVE = 12;
/** Share of the tool colour mixed into the raised surface behind the chip. */
const CHIP_TINT = 0.22;
/** Separator between meta parts, shared by every tool header. */
const META_SEPARATOR = ' · ';

/**
 * Longest leading run of ` · `-separated meta parts that fits `budget` cells.
 * Parts drop whole from the right (size before duration) instead of being cut
 * mid-number, so a narrow header shows `412ms` rather than `412ms · 2 L · 1.8…`.
 */
function fitMetaParts(meta: string | undefined, budget: number): string | undefined {
  if (!meta || budget <= 0) return undefined;
  const parts = meta.split(META_SEPARATOR);
  for (let count = parts.length; count > 0; count--) {
    const candidate = parts.slice(0, count).join(META_SEPARATOR);
    if (displayWidth(candidate) <= budget) return candidate;
  }
  return undefined;
}

export interface ToolHeaderProps {
  glyph: string;
  color: string;
  title: string;
  /** Secondary text after the title chip (arguments, call count). */
  detail?: string | undefined;
  /** A file argument keeps its tail. Mutations fold it into Verb(path). */
  pathStyle?: 'argument' | 'mutation' | undefined;
  /** Right-aligned, muted facts (duration, size). */
  meta?: string | undefined;
  /** Right-aligned fact painted in the error colour after `meta`. */
  alert?: string | undefined;
  ok: boolean;
  warning?: boolean | undefined;
  termWidth: number;
  viewMode?: ToolResultViewMode | undefined;
}

/**
 * The one-row header shared by tool cards and tool groups.
 *
 *  ⌕  ▲  ▼  ✓ read   src/a.ts                       12ms · 40 L · 2.1 KB
 *
 * Without a frame the header has to carry the structure on its own: the tool
 * name sits in a raised chip (foreground-only when the theme has no
 * background support), a failure paints the title in the error colour, the
 * detail stays secondary and the meta is right-aligned so durations line up
 * down the transcript. Everything left of the status mark is pinned by the
 * view-control hit columns in `tool-card-geometry.ts`.
 */
export function ToolHeader({
  glyph,
  color,
  title,
  detail,
  pathStyle,
  meta,
  alert,
  ok,
  warning,
  termWidth,
  viewMode,
}: ToolHeaderProps): React.ReactElement {
  let safeTitle = sanitizeTerminalText(title);
  let safeDetail = detail ? sanitizeTerminalText(detail).replace(/[\r\n\t]+/gu, ' ') : undefined;
  let safeMeta = meta ? sanitizeTerminalText(meta) : undefined;
  const safeAlert = alert ? sanitizeTerminalText(alert) : undefined;
  const status = !ok ? glyphs.failure : warning ? '!' : glyphs.success;
  const statusColor = !ok ? theme.error : warning ? theme.warn : theme.success;
  const cardLead = viewMode ? INSPECT_PREFIX : TOOL_CARD_INDENT;
  const controlPrefix = viewMode ? VIEW_CONTROL_PREFIX : '';
  // Interactive headers already have the inspect, view and status marks.
  const icon = viewMode ? '' : glyph + ' ';
  const useChip = !viewMode && theme.supportsBackground;
  const chipPad = useChip ? ' ' : '';
  // A plain raised surface can equal the terminal's own background (the
  // default preset's is the common #1e1e2e), so tint it toward the tool
  // colour; named (non-hex) tool colours fall back to the plain surface.
  const chipBackground = /^#[0-9a-f]{6}$/iu.test(color)
    ? mixHexColors(color, theme.surfaceRaised, CHIP_TINT)
    : theme.surfaceRaised;

  const avail = Math.max(1, termWidth - HEADER_EDGE_SLACK);
  const prefixWidth = displayWidth(`${cardLead}${controlPrefix}${status} `);
  const chipFixedWidth = displayWidth(`${chipPad}${icon}${chipPad}`);
  // A long title (a namespaced MCP tool, say) may not starve what follows it:
  // it leaves room for the first meta part, the alert and the head of the
  // detail. With nothing to share the row, it keeps the whole width.
  const titleRoom = Math.max(1, avail - prefixWidth - chipFixedWidth);
  if (pathStyle && safeDetail) {
    let pathRoom = titleRoom - displayWidth(safeTitle) - 2;
    const base = safeDetail.split(/[\\/]/u).pop() || safeDetail;
    const minimum = displayWidth(base);
    if (pathStyle === 'mutation' && safeTitle === 'Update' && minimum > pathRoom) {
      safeTitle = 'Edit';
      pathRoom = titleRoom - displayWidth(safeTitle) - 2;
    }
    // Keep an inline read range. Timing and byte counts can yield to the filename.
    if (
      safeMeta &&
      /^\d+ms\b/u.test(safeMeta) &&
      displayWidth(safeMeta) + META_GAP + minimum > pathRoom
    ) {
      safeMeta = undefined;
    }
    if (pathStyle === 'mutation') {
      const budget = pathRoom - (safeMeta ? displayWidth(safeMeta) + META_GAP : 0);
      if (budget > 0) safeTitle += '(' + fitToolPath(safeDetail, budget) + ')';
      safeDetail = undefined;
    }
  }
  // A duration alone is optional when it would leave only a fragment of the argument.
  if (!pathStyle && safeDetail && !safeAlert && safeMeta && /^\d+ms$/u.test(safeMeta)) {
    const argumentRoom =
      titleRoom -
      Math.min(MIN_TITLE_CAP, displayWidth(safeTitle)) -
      2 -
      displayWidth(safeMeta) -
      META_GAP;
    if (argumentRoom < Math.min(MIN_DETAIL_RESERVE, displayWidth(safeDetail))) safeMeta = undefined;
  }
  const firstMeta = safeMeta?.split(META_SEPARATOR)[0];
  const reservedTail =
    firstMeta || safeAlert
      ? META_GAP +
        (firstMeta ? displayWidth(firstMeta) : 0) +
        (firstMeta && safeAlert ? META_SEPARATOR.length : 0) +
        (safeAlert ? displayWidth(safeAlert) : 0)
      : 0;
  const reservedDetail = safeDetail
    ? 2 + Math.min(displayWidth(safeDetail), MIN_DETAIL_RESERVE)
    : 0;
  const visibleTitle = truncateDisplay(
    safeTitle,
    Math.min(titleRoom, Math.max(MIN_TITLE_CAP, titleRoom - reservedTail - reservedDetail)),
  );
  const chipWidth = chipFixedWidth + displayWidth(visibleTitle);
  let room = Math.max(0, avail - prefixWidth - chipWidth);

  // The meta may take half of what is left, or at least the share the title
  // reserved for it; the alert (a failure tally) is kept whole ahead of it.
  const metaRoom = Math.min(
    Math.max(0, room - META_GAP),
    Math.max(Math.floor(room / 2), reservedTail) - META_GAP,
  );
  const alertWidth = safeAlert ? displayWidth(safeAlert) : 0;
  const visibleAlert = safeAlert && alertWidth <= metaRoom ? safeAlert : undefined;
  const visibleMeta = fitMetaParts(
    safeMeta,
    metaRoom - (visibleAlert ? alertWidth + META_SEPARATOR.length : 0),
  );
  const tailWidth =
    visibleMeta || visibleAlert
      ? META_GAP +
        (visibleMeta ? displayWidth(visibleMeta) : 0) +
        (visibleMeta && visibleAlert ? META_SEPARATOR.length : 0) +
        (visibleAlert ? alertWidth : 0)
      : 0;
  room -= tailWidth;

  const detailBudget = room - 2;
  const visibleDetail =
    safeDetail && detailBudget >= 4
      ? (pathStyle ? fitToolPath : truncateDisplay)(safeDetail, detailBudget)
      : undefined;
  if (visibleDetail) room -= 2 + displayWidth(visibleDetail);
  // Pad only in front of a tail: a header without meta never ends in blanks.
  const pad = tailWidth > 0 ? ' '.repeat(Math.max(0, room) + META_GAP) : '';

  return (
    <Text>
      <Text color={viewMode ? theme.textMuted : undefined}>{cardLead}</Text>
      {viewMode ? (
        <>
          <Text color={viewMode === 'minimal' ? theme.borderSubtle : theme.textMuted}>
            {VIEW_CONTROL_LESS}
          </Text>
          <Text color={viewMode === 'full' ? theme.borderSubtle : theme.textMuted}>
            {VIEW_CONTROL_MORE}
          </Text>
        </>
      ) : null}
      <Text bold color={statusColor}>
        {status}
      </Text>
      <Text> </Text>
      <Text {...(useChip ? { backgroundColor: chipBackground } : {})}>
        {chipPad}
        {icon ? <Text color={color}>{icon}</Text> : null}
        <Text bold color={ok ? theme.textPrimary : theme.error}>
          {visibleTitle}
        </Text>
        {chipPad}
      </Text>
      {visibleDetail ? <Text color={theme.textSecondary}>{`  ${visibleDetail}`}</Text> : null}
      {pad ? <Text>{pad}</Text> : null}
      {visibleMeta ? <Text color={theme.textMuted}>{visibleMeta}</Text> : null}
      {visibleMeta && visibleAlert ? <Text color={theme.textMuted}>{META_SEPARATOR}</Text> : null}
      {visibleAlert ? (
        <Text bold color={theme.error}>
          {visibleAlert}
        </Text>
      ) : null}
    </Text>
  );
}

interface ToolCardProps extends Omit<ToolHeaderProps, 'alert'> {
  hasBody: boolean;
  children?: React.ReactNode;
}

/** Compact tool header with optional output indented below it, without a frame. */
export function ToolCard({ hasBody, children, ...header }: ToolCardProps): React.ReactElement {
  return (
    <Box flexDirection="column" marginY={0}>
      <ToolHeader {...header} />
      {hasBody ? (
        <Box flexDirection="column" paddingLeft={2}>
          {children}
        </Box>
      ) : null}
    </Box>
  );
}
