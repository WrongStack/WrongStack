import { useTerminalSize } from '../hooks/use-terminal-size.js';
import { displayWidth, truncateDisplay, sanitizeTerminalText } from '../terminal-width.js';
import { theme } from '../theme.js';
import { panelChrome, panelFocus, PanelHint, PanelTitle } from './panel-chrome.js';
import type React from 'react';
import type { ResumeSessionEntry } from '../app-state.js';
import { useWindowedPicker } from '../hooks/use-windowed-picker.js';
import { Box, Text } from '../ink.js';

function oneLine(text: string): string {
  return sanitizeTerminalText(text).replace(/\s+/gu, ' ').trim();
}

interface ResumePickerProps {
  sessions: ResumeSessionEntry[];
  selected: number;
  busy: boolean;
  error?: string | undefined;
  hint?: string | undefined;
  /**
   * Measured vertical budget for the whole picker box (terminal rows minus
   * status bar, input, and margins — see `pickerMaxRows` in app-view.tsx).
   * When provided the window math uses it instead of the legacy
   * `rows - shellReservedRows` guess, which reserved less than the real
   * status bar + input bar chrome — the resume panel could then grow past
   * the terminal on ordinary session counts.
   */
  columns?: number | undefined;
  maxRows?: number | undefined;
}

/**
 * Interactive session-resume picker. Renders a scrollable list of recent
 * sessions with metadata (id, date, tokens, tools, outcome badge) so the user
 * can pick one to resume. The current session is grayed out and non-selectable.
 *
 * Windowed with a single optional preview for the focused session.
 */
export function ResumePicker({
  sessions,
  selected,
  busy,
  error,
  hint,
  maxRows,
  columns,
}: ResumePickerProps): React.ReactElement {
  const compact = maxRows !== undefined && maxRows < 12;
  const terminal = useTerminalSize();
  const width = Math.max(1, (columns ?? terminal.columns) - 4);
  const narrow = width < 65;
  const { start, end, hasAbove, hasBelow } = useWindowedPicker({
    total: sessions.length,
    selected,
    rowSpan: compact ? 1 : 2,
    chromeRows: 4,
    markerRows: (compact ? 2 : 3) + Number(Boolean(error)) + Number(Boolean(hint)),
    maxRows,
  });
  const visibleSessions = sessions.slice(start, end);
  return (
    <Box flexDirection="column" borderStyle="round" borderColor={panelChrome.border} paddingX={1}>
      <PanelTitle selected={selected} total={sessions.length}>
        Resume Session
      </PanelTitle>
      <PanelHint width={width}>
        {busy
          ? 'Resuming selected session…'
          : compact || narrow
            ? '↑↓ · Enter select · Esc cancel'
            : '↑/↓ navigate · Enter select · Esc cancel'}
      </PanelHint>
      {error ? (
        <Text color={theme.error} wrap="truncate-end">
          {error}
        </Text>
      ) : null}
      {sessions.length === 0 && !busy ? (
        <Text dimColor>No sessions found.</Text>
      ) : (
        <>
          {hasAbove ? <Text dimColor> … {start} more above</Text> : null}
          {visibleSessions.map((s, j) => {
            const i = start + j;
            const isCurrent = s.isCurrent;
            // Owned by another process right now. Rendered like `isCurrent` —
            // dimmed and labelled — because it is unselectable for the same
            // reason: you cannot resume a journal something else is writing.
            const live = s.live;
            const isSelected = i === selected;
            const date = (s.lastActivityAt ?? s.startedAt).slice(0, 16).replace('T', ' ');
            const displayName = oneLine(s.name?.trim() || s.title || s.id);
            const contentPreview = oneLine(s.lastUserMessage?.trim() || s.title);
            const availability = isCurrent
              ? '(current)'
              : live
                ? width < 30
                  ? 'open'
                  : 'open in ' + (live.clientType ?? 'another wstack')
                : '';
            const preview =
              isSelected && contentPreview && contentPreview !== displayName ? contentPreview : '';
            const outcomeBadge =
              s.outcome === 'completed'
                ? '✓ '
                : s.outcome === 'aborted'
                  ? '⚠ '
                  : s.outcome === 'error'
                    ? '✗ '
                    : s.outcome === 'timeout'
                      ? '⏱ '
                      : '  ';
            const toolStr =
              s.toolCallCount > 0
                ? `${s.toolCallCount} tool${s.toolCallCount === 1 ? '' : 's'}`
                : '';
            const iterStr =
              s.iterationCount > 0
                ? `${s.iterationCount} iter${s.iterationCount === 1 ? '' : 's'}`
                : '';

            const stats = [
              s.toolErrorCount && s.toolErrorCount + ' err',
              live && 'pid ' + live.pid,
              s.worktree &&
                '[' + truncateDisplay(s.worktree.name, Math.max(4, Math.floor(width / 3))) + ']',
              date.slice(5, 10),
              s.tokenTotal.toLocaleString() + ' tok',
              toolStr,
              iterStr,
            ].filter(Boolean);
            let shortStats = '';
            for (const stat of stats) {
              const next = shortStats ? shortStats + ' · ' + stat : String(stat);
              if (displayWidth(next) <= width - displayWidth(outcomeBadge) - 3) shortStats = next;
            }

            return (
              <Box key={s.id} flexDirection="column">
                <Text
                  wrap="truncate-end"
                  {...panelFocus(isSelected)}
                  dimColor={(isCurrent ?? false) || live !== undefined}
                  {...(isSelected
                    ? { color: isCurrent || live ? theme.textMuted : theme.accent }
                    : {})}
                >
                  {isSelected ? '› ' : '  '}
                  {availability ? (
                    <Text color={live ? theme.warn : theme.textMuted}>{availability} · </Text>
                  ) : null}
                  {!isCurrent && live && !narrow ? (
                    <Text color={theme.warn}>(pid {live.pid}) </Text>
                  ) : null}
                  {s.treePrefix ? <Text dimColor>{s.treePrefix}</Text> : null}
                  {s.worktree && narrow && compact ? (
                    <Text color={theme.brand}>[{truncateDisplay(s.worktree.name, 9)}] </Text>
                  ) : null}
                  {s.worktree && !narrow ? (
                    <Text color={theme.brand}>
                      [{s.worktree.name}
                      {s.worktree.branch && s.worktree.branch !== s.worktree.name
                        ? ` · ${s.worktree.branch}`
                        : ''}
                      ]{' '}
                    </Text>
                  ) : null}
                  <Text bold dimColor={(isCurrent ?? false) || live !== undefined}>
                    {displayName}
                  </Text>
                  {!narrow && s.id !== displayName ? (
                    <Text dimColor>
                      {' '}
                      · {s.id} · {date}
                    </Text>
                  ) : null}
                </Text>
                {!compact ? (
                  <Text dimColor wrap="truncate-end">
                    {'   '}
                    {outcomeBadge}
                    {narrow ? (
                      shortStats
                    ) : (
                      <>
                        {s.toolErrorCount > 0 ? (
                          <Text color={theme.warn}>{s.toolErrorCount} err · </Text>
                        ) : null}
                        {s.tokenTotal.toLocaleString()} tok
                        {(s.messageCount ?? 0) > 0 ? ` · ${s.messageCount} msg` : ''}
                        {(s.branchCount ?? 0) > 1
                          ? ` · ⎇ ${s.branchCount} branches${s.activeBranchName ? ` (${s.activeBranchName})` : ''}`
                          : ''}
                        {toolStr ? ` · ${toolStr}` : ''}
                        {iterStr ? ` · ${iterStr}` : ''}
                      </>
                    )}
                  </Text>
                ) : null}
                {!compact && preview ? (
                  <Text color={theme.textSecondary} wrap="truncate-end">
                    {'   '}
                    {truncateDisplay(preview, Math.min(72, width - 3))}
                  </Text>
                ) : null}
              </Box>
            );
          })}
          {hasBelow ? <Text dimColor> … {sessions.length - end} more below</Text> : null}
        </>
      )}
      {hint ? (
        <Text color={theme.warn} wrap="truncate-end">
          {hint}
        </Text>
      ) : null}
    </Box>
  );
}
