import { useActiveTheme } from '../../hooks/use-active-theme.js';

import { toolDisplayName } from '@wrongstack/tools/tool-summary';
import type React from 'react';
import { memo, useMemo } from 'react';
import { Box, Text } from '../../ink.js';
import {
  displayWidth,
  sanitizeTerminalText,
  truncateDisplay,
  truncateDisplayStart,
} from '../../terminal-width.js';
import { theme } from '../../theme.js';
import { getToolVisual } from '../../tool-glyph.js';
import type { ToolResultViewMode } from '../../tool-result-view-mode.js';
import { glyphs } from '../../ui-glyphs.js';
import { DIFF_MAX_LINES, MULTI_DIFF_MAX_ROWS } from './code-block.js';
import { fitToolPath, toolErrorMessage } from './basic-format.js';
import { compactReadResult } from './visual-tool-output.js';
import { ToolHeader, toolGroupHeaderRoom } from './tool-card.js';
import { hasBatchFailure } from './tool-visual-domain.js';
import { isVerifier, visualVerifier } from './tool-visual-verifier.js';
import type { HistoryEntry } from './types.js';
import {
  formatToolArgs,
  formatToolVisualOutput,
  parseSageMemoryLine,
  resolveEntrySage,
  tryParseJson,
} from './utils.js';

// ── Types ──

export interface ToolGroupData {
  /** Shared tool name (e.g. "read", "bash", "grep"). */
  name: string;
  /** Consecutive tool entries with the same name. */
  entries: HistoryEntry[];
  /** Aggregate duration across the group. */
  totalDurationMs: number;
  /** Count of successful calls. */
  okCount: number;
  /** Count of failed calls. */
  failCount: number;
}

export type RenderGroup =
  | { type: 'single'; entry: HistoryEntry }
  | { type: 'tool-group'; data: ToolGroupData };

// ── Grouping utility ──

/**
 * Hard ceiling for one rendered tool group. A group is a virtualization unit,
 * so allowing an arbitrarily long same-tool run (for example 400 consecutive
 * reads) would mount the whole run on every streaming redraw and defeat the
 * bounded history window.
 */
const MAX_TOOL_GROUP_ENTRIES = 12;

// Keep the first and two latest successful targets in context. Never fold a failure into the summary.
function foldedSuccessCount(data: ToolGroupData): number {
  return data.okCount > 4 ? data.okCount - 3 : 0;
}

/**
 * These tools render structured, potentially multi-row diff output through
 * `Entry` (e.g. `● Update(path)` / `● Write(path)` + stats + diff body).
 * Compacting them would discard that output and its configured multi-file
 * summary threshold — keep each call as its own history entry.
 */
const STRUCTURED_DIFF_TOOLS = new Set([
  'edit',
  'replace_file_content',
  'write',
  'write_to_file',
  'replace',
  'diff',
  'patch',
]);

// Entries are immutable. Reuse the decision while streaming appends to history.
const foldableChecks = new WeakMap<HistoryEntry, boolean>();
function canFoldCheck(entry: Extract<HistoryEntry, { kind: 'tool' }>) {
  if (!isVerifier(entry.name) || !entry.output) return true;
  const cached = foldableChecks.get(entry);
  if (cached !== undefined) return cached;
  const rows = visualVerifier(entry.name, entry.output, entry.ok);
  const foldable = rows.length === 1 && rows[0]?.kind === 'ok';
  foldableChecks.set(entry, foldable);
  return foldable;
}

function hasInjectedMemory(entry: HistoryEntry & { kind: 'tool' }): boolean {
  return resolveEntrySage(entry.output, entry.sageLines).sageLines.length > 0;
}

/** Stable id used by the height cache and React keys for a render group. */
export function renderGroupId(group: RenderGroup): number {
  return group.type === 'tool-group' ? (group.data.entries[0]?.id ?? 0) : group.entry.id;
}

const MAX_TEXT_ESTIMATE_ROWS = 200;

/**
 * Estimate wrapped terminal rows without allocating `text.split('\n')` for a
 * potentially large retained entry. Scanning stops once the caller's cap is
 * reached, so estimation work and the resulting virtual extent stay bounded.
 */
function estimateTextRows(text: string, contentWidth: number, maxRows: number): number {
  if (!text) return 1;
  const safeText = sanitizeTerminalText(text);
  const width = Math.max(1, contentWidth);
  let rows = 0;
  let lineStart = 0;
  for (let index = 0; index < safeText.length; index++) {
    if (safeText[index] === '\n') {
      rows += Math.max(1, Math.ceil(displayWidth(safeText.slice(lineStart, index)) / width));
      if (rows >= maxRows) return maxRows;
      lineStart = index + 1;
    }
  }
  rows += Math.max(1, Math.ceil(displayWidth(safeText.slice(lineStart)) / width));
  return Math.min(maxRows, Math.max(1, rows));
}

/** Conservative, bounded row estimate used before a group is measured. */
export function estimateRenderGroupRows(
  group: RenderGroup,
  contentWidth: number,
  showSageMemoryInject?: boolean,
  viewMode: ToolResultViewMode = 'normal',
): number {
  if (group.type === 'tool-group')
    return viewMode === 'minimal'
      ? 1
      : group.data.entries.length + 1 - Math.max(0, foldedSuccessCount(group.data) - 1);

  const { entry } = group;
  if (entry.kind === 'tool') {
    if (viewMode === 'minimal') return 1;
    if (viewMode === 'full') return 42;
    const { cleanOutput, sageLines } = resolveEntrySage(entry.output, entry.sageLines);
    const memoryLines = sageLines.slice(1);
    // When sage inject is hidden, skip the panel entirely in height estimation.
    // The bordered panel renders one header row plus one row per memory with
    // the body wrapped to `panelContentWidth`. The compact chip path only
    // accounts for the single header row; we don't enter it from here.
    const panelContentWidth = Math.max(1, contentWidth - 4);
    // Bordered panel shape: top border (1) + header (1) + per-memory rows
    // [label (1) + body wrapped + kv wrapped (≥1)] + bottom border (1).
    // For a single memory at narrow widths this lands well above the
    // previous chip-only estimate; the actual Ink frame can additionally
    // inherit +1 row when a flex-wrap KV cell is the only one on its line,
    // which the height-cache absorbs within the test tolerance.
    const headerWidth = displayWidth(
      `🧠 SAGE MEMORY INJECTED · ${entry.name}  ${memoryLines.length} ${memoryLines.length === 1 ? 'memory' : 'memories'}`,
    );
    const headerRows = Math.max(1, Math.ceil(headerWidth / panelContentWidth));
    const sagePanelRows =
      showSageMemoryInject === false || memoryLines.length === 0
        ? 0
        : 2 +
          headerRows +
          memoryLines.reduce((sum, line, index) => {
            const parsed = parseSageMemoryLine(line);
            // `parseSageMemoryLine` returns null on malformed lines; the
            // renderer falls back to a single literal line in that case.
            // Here we wrap the raw line so the estimator matches.
            const bodySource = parsed ? parsed.text : line;
            const bodyWidth = displayWidth(sanitizeTerminalText(bodySource));
            const bodyRows = Math.max(1, Math.ceil(bodyWidth / panelContentWidth));
            const badgeCount =
              (parsed?.id ? 1 : 0) +
              (parsed?.anchor ? 1 : 0) +
              (parsed?.relation ? 1 : 0) +
              (parsed?.tags && parsed.tags.length > 0 ? 1 : 0);
            const kvRows =
              panelContentWidth < 50
                ? badgeCount
                : panelContentWidth < 70
                  ? Math.max(1, Math.ceil(badgeCount / 2))
                  : 1;
            const sep = index > 0 ? 1 : 0;
            return sum + 1 + bodyRows + kvRows + sep;
          }, 0);
    if (entry.name === 'batch_tool_use' || isVerifier(entry.name)) {
      const preview = formatToolVisualOutput(entry.name, cleanOutput, entry.ok, entry.input);
      return 1 + (preview?.length ?? 0) + sagePanelRows;
    }
    if (entry.resultRenderMode === 'simple') return 3 + sagePanelRows;
    if (STRUCTURED_DIFF_TOOLS.has(entry.name)) {
      const previewCap =
        entry.name === 'replace' || entry.name === 'diff' || entry.name === 'patch'
          ? MULTI_DIFF_MAX_ROWS
          : DIFF_MAX_LINES;
      const previewRows = estimateTextRows(cleanOutput, contentWidth - 8, previewCap);
      // Tool header + stats/path chrome + a possible hidden-lines footer.
      return Math.min(previewCap + 3, previewRows + 3) + sagePanelRows;
    }
    return 3 + sagePanelRows;
  }

  let text = '';
  switch (entry.kind) {
    case 'user':
      text = `${entry.text}${entry.pasteContent ? `\n${entry.pasteContent}` : ''}`;
      break;
    case 'assistant':
    case 'thinking':
    case 'info':
    case 'warn':
    case 'error':
    case 'turn-summary':
    case 'subagent':
      text = entry.text;
      break;
    default:
      return entry.kind === 'banner' ? 12 : 4;
  }
  // marginBottom on the wrapper Box in scrollable-history.tsx adds 1 row
  // for turn-summary entries, so the estimate must match.
  const marginAdjustment = entry.kind === 'turn-summary' ? 1 : 0;
  return Math.min(
    MAX_TEXT_ESTIMATE_ROWS + 2 + marginAdjustment,
    estimateTextRows(text, contentWidth - 4, MAX_TEXT_ESTIMATE_ROWS) + 2 + marginAdjustment,
  );
}

/**
 * Walk entries and merge consecutive eligible tool entries into bounded
 * groups. In `minimal` mode, any run of eligible tools groups together
 * regardless of tool name (mixed groups); in `normal` mode only consecutive
 * same-tool entries group. `full` mode, structured-diff tools, entries with
 * injected SAGE memory, non-tool entries, and isolated tool entries remain
 * as individual items.
 */
export function groupEntries(
  entries: readonly HistoryEntry[],
  viewModeForEntry?: (entryId: number) => ToolResultViewMode,
): RenderGroup[] {
  const result: RenderGroup[] = [];
  let buffer: Extract<HistoryEntry, { kind: 'tool' }>[] = [];
  /** View mode the buffered entries were grouped under; null when empty. */
  let currentMode: ToolResultViewMode | null = null;

  const flush = () => {
    const first = buffer[0];
    if (!first) return;
    if (buffer.length === 1) {
      result.push({ type: 'single', entry: first });
    } else {
      let totalDurationMs = 0;
      let okCount = 0;
      let failCount = 0;
      for (const e of buffer) {
        if (e.kind === 'tool') {
          totalDurationMs += e.durationMs ?? 0;
          if (e.ok) okCount++;
          else failCount++;
        }
      }
      const name = buffer.every((e) => e.name === first.name) ? first.name : 'tools';
      result.push({
        type: 'tool-group',
        data: { name, entries: buffer, totalDurationMs, okCount, failCount },
      });
    }
    buffer = [];
    currentMode = null;
  };

  for (const entry of entries) {
    const containsInjectedMemory = entry.kind === 'tool' && hasInjectedMemory(entry);
    const mode: ToolResultViewMode =
      entry.kind === 'tool' ? (viewModeForEntry?.(entry.id) ?? 'normal') : 'normal';
    const expanded = mode === 'full';
    const eligible =
      entry.kind === 'tool' &&
      !STRUCTURED_DIFF_TOOLS.has(entry.name) &&
      !containsInjectedMemory &&
      // Keep diagnostics, changed files and empty test runs out of folded successes.
      canFoldCheck(entry) &&
      (entry.name !== 'batch_tool_use' ||
        (mode === 'minimal' && entry.ok && !hasBatchFailure(entry.output))) &&
      !expanded;
    if (eligible) {
      // Mode boundaries split runs: a normal-mode entry between two minimal
      // entries starts its own same-name group, and vice versa. Normal mode
      // additionally keeps groups same-tool, so a name change flushes.
      const firstBuffered = buffer[0];
      const nameChanged =
        mode === 'normal' && firstBuffered !== undefined && firstBuffered.name !== entry.name;
      if (currentMode !== mode || nameChanged) {
        flush();
        currentMode = mode;
      }
      buffer.push(entry);
      if (buffer.length === MAX_TOOL_GROUP_ENTRIES) flush();
    } else {
      flush();
      result.push({ type: 'single', entry });
    }
  }
  flush();
  return result;
}

// ── Group renderer ──

/**
 * Group header rendered once for N consecutive calls, in the same one-row
 * grammar as a single tool card: status mark (× when any call failed), the
 * tool chip, the call count as detail, and right-aligned total duration plus
 * the failure tally. Per-call ok/fail lives on each sub-entry row.
 */
function ToolGroupHeader({
  name,
  totalDurationMs,
  failCount,
  entries,
  termWidth,
  viewMode,
}: {
  name: string;
  totalDurationMs: number;
  failCount: number;
  entries: HistoryEntry[];
  termWidth: number;
  viewMode: ToolResultViewMode;
}): React.ReactElement {
  const { glyph, color } = getToolVisual(name);

  const room = toolGroupHeaderRoom(termWidth, failCount === 0);
  let title = toolDisplayName(name);
  const calls = entries.length + ' calls';
  let detail = calls;
  let meta: string | undefined = totalDurationMs + 'ms';
  let alert = failCount ? failCount + ' failed' : undefined;
  let failedTools = '';
  let mix = '';
  if (name === 'tools' && viewMode === 'minimal') {
    const counts = new Map<string, number>();
    const failures = new Set<string>();
    for (const e of entries) {
      if (e.kind !== 'tool') continue;
      const label = toolDisplayName(e.name);
      counts.set(label, (counts.get(label) ?? 0) + 1);
      if (!e.ok) failures.add(label);
    }
    mix = Array.from(counts, ([label, n]) => (n > 1 ? label + ' ×' + n : label)).join(' · ');
    failedTools = Array.from(failures).join(' · ');
    if (failedTools && alert) alert = failedTools + ' · ' + alert;
  }
  // Keep the count and failed tools ahead of timing. Never cut the inventory mid-name.
  const tail = alert ? ' · ' + alert : '';
  const titleWidth = displayWidth(title);
  const needed = titleWidth + displayWidth('  ' + calls + '  ' + meta + tail);
  if (needed > room && (alert || room < displayWidth('  ' + calls + '  ' + meta) + 12)) {
    meta = undefined;
    if (alert) {
      alert = failCount + '/' + entries.length + ' failed';
      detail = '';
      title = failedTools || title;
      if (displayWidth(alert) + 3 > room) alert = failCount + '/' + entries.length;
    }
    const reserved = 2 + displayWidth(alert ?? calls);
    title = truncateDisplay(title, Math.max(1, room - reserved));
  } else if (mix && needed + displayWidth(' · ' + mix) <= room) {
    detail += ' · ' + mix;
  }
  return (
    <ToolHeader
      glyph={glyph}
      color={color}
      title={title}
      detail={detail}
      meta={meta}
      alert={alert}
      ok={failCount === 0}
      termWidth={termWidth}
      viewMode={viewMode}
    />
  );
}

/**
 * Render a group of consecutive same-tool entries.
 *
 * The header keeps the view controls at their shared hit columns, and the
 * body uses indentation rather than a border to group the numbered calls.
 */
function ToolGroupImpl({
  data,
  termWidth,
  viewMode = 'normal',
}: {
  data: ToolGroupData;
  termWidth: number;
  viewMode?: ToolResultViewMode | undefined;
}): React.ReactElement {
  useActiveTheme();
  const { name, entries, totalDurationMs, failCount } = data;
  const toolContentWidth = Math.max(1, termWidth - 4);
  const folded = foldedSuccessCount(data);
  let successIndex = 0;

  return (
    <Box flexDirection="column" marginY={0}>
      <ToolGroupHeader
        name={name}
        totalDurationMs={totalDurationMs}
        failCount={failCount}
        entries={entries}
        termWidth={termWidth}
        viewMode={viewMode}
      />
      {viewMode === 'minimal' ? null : (
        <Box flexDirection="column" paddingLeft={2}>
          {entries.map((entry, idx) => {
            if (entry.kind !== 'tool') return null;
            if (entry.ok) successIndex++;
            if (entry.ok && successIndex > 1 && successIndex <= folded + 1) {
              if (successIndex !== 2) return null;
              return (
                <Text key={entry.id} dimColor>
                  {truncateDisplay('   +' + folded + ' more', toolContentWidth)}
                </Text>
              );
            }
            return (
              <ToolGroupItem
                key={entry.id}
                entry={entry}
                index={failCount ? idx + 1 : undefined}
                contentWidth={toolContentWidth}
              />
            );
          })}
        </Box>
      )}
    </Box>
  );
}

const commands = new Set(['bash', 'shell', 'pwsh', 'run_command', 'exec', 'git', 'install']);

function groupResult(entry: Extract<HistoryEntry, { kind: 'tool' }>): string {
  const { name, output, ok } = entry;
  if (!output || entry.resultRenderMode === 'simple') return '';
  if (isVerifier(name)) return visualVerifier(name, output, ok)[0]?.text ?? '';
  const command = commands.has(name);
  if (!ok && !command) return failureReason(output);
  if (!command && !['read', 'view_file', 'grep', 'grep_search', 'search'].includes(name)) return '';
  const rows = formatToolVisualOutput(name, output, ok, entry.input);
  if (command) {
    if (rows?.[0]?.kind === 'warn') return rows[0].text;
    const line =
      rows?.find((row) => row.kind === 'stderr') ?? rows?.find((row) => row.kind === 'stdout');
    return line?.text ?? rows?.[0]?.text ?? failureReason(output);
  }
  if (name === 'read' || name === 'view_file') {
    return compactReadResult(rows?.[0]?.text) ?? '';
  }
  const match = rows?.find((row) => row.kind === 'match');
  const path =
    match?.path ??
    (match?.lineNo
      ? rows?.slice(0, rows.indexOf(match)).findLast((row) => row.kind === 'path')?.path
      : undefined);
  if (path) return path + (match?.lineNo ? ':' + match.lineNo : '');
  return match?.text || rows?.[0]?.text || '';
}

function failureReason(output: string): string {
  const json = tryParseJson(output);
  const fields = json && typeof json === 'object' ? (json as Record<string, unknown>) : undefined;
  const message = (fields ? toolErrorMessage(fields) : undefined) ?? output;
  return (
    sanitizeTerminalText(message.slice(0, 512)).trim().split(/\r?\n/u)[0]?.replace(/\s+/gu, ' ') ??
    ''
  );
}

function ToolGroupItem({
  entry,
  index,
  contentWidth,
}: {
  entry: HistoryEntry & { kind: 'tool' };
  index: number | undefined;
  contentWidth: number;
}): React.ReactElement {
  const prefix = index ? (entry.ok ? ' ' : glyphs.failure) + ' #' + index + ' ' : '   ';
  const room = Math.max(0, contentWidth - displayWidth(prefix));
  const arg = sanitizeTerminalText(formatToolArgs(entry.name, entry.input))
    .replace(/\s+/gu, ' ')
    .trim();
  const result = useMemo(
    () => sanitizeTerminalText(groupResult(entry)).replace(/\s+/gu, ' ').trim(),
    [entry],
  );
  const target = arg || (!result ? toolDisplayName(entry.name) : '');
  // A short argument leaves its unused cells to the result.
  const resultBudget = target
    ? Math.max(Math.floor(room * 0.48), room - displayWidth(target) - 2)
    : room;
  const location =
    entry.ok && ['grep', 'grep_search', 'search'].includes(entry.name) && /:\d+$/u.test(result);
  const right = location
    ? fitToolPath(result, resultBudget)
    : truncateDisplay(result, resultBudget);
  const budget = right ? room - displayWidth(right) - 2 : room;
  const preview =
    entry.name === 'read' || entry.name === 'view_file'
      ? truncateDisplayStart(target, budget)
      : truncateDisplay(target, budget);
  const gap = Math.max(0, room - displayWidth(preview) - displayWidth(right));

  return (
    <Text>
      <Text color={entry.ok ? theme.textMuted : theme.error}>
        {truncateDisplay(prefix, contentWidth)}
      </Text>
      <Text color={entry.ok ? theme.textSecondary : theme.textPrimary}>{preview}</Text>
      {right ? (
        <Text color={entry.ok ? theme.textMuted : theme.error}>
          {' '.repeat(gap)}
          {right}
        </Text>
      ) : null}
    </Text>
  );
}

/**
 * One render group of compacted tool calls.
 *
 * Memoized: `data` comes from the `useMemo`d `groupEntries` result in
 * ScrollableHistory and `termWidth` is memoized beside it, so every group
 * except the one actually changing bails out of each streaming frame.
 */
export const ToolGroup = memo(ToolGroupImpl);
