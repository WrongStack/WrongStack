import type React from 'react';
import { useCallback, useEffect, useState } from 'react';
import type { QueueItem } from '../app-state.js';
import {
  displayWidth,
  truncateDisplay,
  truncateDisplayStart,
  sanitizeTerminalText,
} from '../terminal-width.js';
import { panelFocus, PanelHint } from './panel-chrome.js';
import { Box, Text } from '../ink.js';
import { theme } from '../theme.js';
import { glyphs } from '../ui-glyphs.js';
import {
  EmptyPanelState,
  MonitorShell,
  panelWindow,
  usePanelInput as useInput,
  useMonitorSize,
  usePanelShortcutsEnabled,
} from './monitor-shell.js';

/**
 * Interactive queue panel. Shows pending messages with position numbers,
 * auto-truncated labels, selection cursor, and per-item action keys.
 */
export function QueuePanel({
  items,
  onDelete,
  onClear,
  onEdit,
  onToggleRefine,
}: {
  items: QueueItem[];
  onDelete?: ((position: number) => void) | undefined;
  onClear?: (() => void) | undefined;
  onEdit?: ((position: number) => void) | undefined;
  onToggleRefine?: ((position: number) => void) | undefined;
}): React.ReactElement {
  const size = useMonitorSize();
  const [selected, setSelected] = useState(0);
  const [confirmClear, setConfirmClear] = useState(false);
  const width = size.contentWidth;
  const shortcutsEnabled = usePanelShortcutsEnabled();
  const canAct = shortcutsEnabled && items.length > 0;
  const commands = [
    canAct && onEdit && 'e edit',
    canAct && onToggleRefine && 'r refine',
    canAct && onDelete && 'd del',
    canAct && onClear && 'c clear',
  ]
    .filter(Boolean)
    .join(' · ');
  const nav = items.length > 1 ? '↑↓ select · F7/Esc close' : 'F7/Esc close';
  const combined = commands ? commands + ' · ' + nav : nav;
  const compactKeys = commands
    .split(' · ')
    .map((action) => action.charAt(0))
    .join('/');
  const shortActions = [items.length > 1 && '↑↓', compactKeys, 'Esc'].filter(Boolean).join(' · ');
  const twoRows = Boolean(commands) && size.rows >= 9 && displayWidth(combined) > width;
  const room = size.rows - 4 - Number(size.rows >= 18) - Number(twoRows);
  // Reserve one continuation for the selection and a single overflow row.
  const listRows = room - Number(room >= 3);
  const maxVisible = Math.max(1, listRows - Number(items.length > listRows));
  const window = panelWindow(items.length, selected, maxVisible);
  const visible = items.slice(window.start, window.end);
  const overflow = window.above + window.below;

  useEffect(() => {
    setSelected((value) => Math.min(value, Math.max(0, items.length - 1)));
  }, [items.length]);

  useEffect(() => {
    if (confirmClear && (!canAct || !onClear)) setConfirmClear(false);
  }, [canAct, onClear, confirmClear]);

  const handler = useCallback(
    (
      _input: string,
      key: {
        upArrow: boolean;
        downArrow: boolean;
        return: boolean;
        ctrl?: boolean;
        meta?: boolean;
      },
    ) => {
      if (key.ctrl || key.meta) return;
      if (key.upArrow || key.downArrow) setConfirmClear(false);
      if (key.upArrow) setSelected((value) => Math.max(0, value - 1));
      else if (key.downArrow) {
        setSelected((value) => Math.min(Math.max(0, items.length - 1), value + 1));
      } else if (!shortcutsEnabled) {
        // Letter shortcuts (edit/delete/clear/refine) stay inert while the
        // composer holds a draft — the user is typing a message, not driving
        // the queue.
      } else if (_input === 'e' && items.length > 0) {
        setConfirmClear(false); // any non-cancel action disarms the confirm flow
        // 'e' for edit — restores selected item's text to the composer.
        onEdit?.(selected);
      } else if (_input === 'd' && items.length > 0) {
        setConfirmClear(false); // any non-cancel action disarms the confirm flow
        onDelete?.(selected);
      } else if (_input === 'c' && onClear) {
        if (confirmClear && items.length > 0) {
          onClear?.();
          setConfirmClear(false);
        } else if (items.length > 0) {
          setConfirmClear(true);
        }
      } else if (_input === 'r' && items.length > 0) {
        setConfirmClear(false); // any non-cancel action disarms the confirm flow
        onToggleRefine?.(selected);
      } else if (_input === 'x' && confirmClear) {
        setConfirmClear(false);
      }
    },
    [
      items.length,
      selected,
      confirmClear,
      onDelete,
      onClear,
      onEdit,
      onToggleRefine,
      shortcutsEnabled,
    ],
  );
  useInput(handler);

  return (
    <MonitorShell
      accent={theme.accent}
      icon={glyphs.queue}
      title="MESSAGE QUEUE"
      keepFooter={confirmClear}
      right={
        <Text color={items.length > 0 ? theme.accent : theme.textMuted} bold>
          {items.length} waiting
        </Text>
      }
      footer={
        confirmClear ? (
          <Text color={theme.warn} bold wrap="truncate-end">
            {width >= 29 ? 'Clear all? c yes · x cancel' : 'Clear? c yes · x no'}
          </Text>
        ) : twoRows ? (
          <Box flexDirection="column">
            <PanelHint width={width}>{commands}</PanelHint>
            <PanelHint width={width}>{nav}</PanelHint>
          </Box>
        ) : (
          <PanelHint width={width}>
            {displayWidth(combined) <= width ? combined : shortActions}
          </PanelHint>
        )
      }
    >
      {items.length === 0 ? (
        <EmptyPanelState
          icon="◇"
          title="Queue is empty"
          detail="Messages added while the agent is busy will wait here."
          accent={theme.accent}
        />
      ) : (
        <Box flexDirection="column">
          {visible.map((item, i) => {
            const idx = window.start + i;
            const isSelected = idx === selected;
            const prefix =
              (isSelected ? '› ' : '  ') +
              (idx === 0 ? 'NEXT' : String(idx + 1).padStart(4)) +
              '  ';
            const badges = [
              item.shouldRefine && 'refine',
              item.blocks.length > 1 && item.blocks.length + ' blocks',
            ]
              .filter(Boolean)
              .join(' · ');
            const message = sanitizeTerminalText(item.displayText).replace(/\s+/gu, ' ').trim();
            const canExpand = isSelected && room >= 3;
            const rowWidth = Math.max(1, width - displayWidth(prefix));
            const inline =
              !canExpand && badges && rowWidth >= displayWidth(badges) + 14 ? '  ' + badges : '';
            const available = rowWidth - displayWidth(inline);
            const first = truncateDisplay(message, available, canExpand ? '' : '…');
            const breakAt = canExpand && first !== message ? first.lastIndexOf(' ') : -1;
            const preview = breakAt > first.length * 0.65 ? first.slice(0, breakAt) : first;
            const tail = canExpand ? message.slice(preview.length).trimStart() : '';
            const remaining = width - 3 - displayWidth(badges) - (badges && tail ? 3 : 0);
            const details = [truncateDisplayStart(tail, Math.max(0, remaining)), badges]
              .filter(Boolean)
              .join(' · ');
            return (
              <Box key={item.id} flexDirection="column">
                <Text wrap="truncate-end" {...panelFocus(isSelected)}>
                  <Text color={isSelected ? theme.accent : theme.textMuted} bold={isSelected}>
                    {prefix}
                  </Text>
                  <Text color={isSelected ? theme.textPrimary : theme.textSecondary}>
                    {preview}
                  </Text>
                  {inline ? <Text color={theme.textMuted}>{inline}</Text> : null}
                </Text>
                {isSelected && room >= 3 && details ? (
                  <Text color={theme.textSecondary} wrap="truncate-end">
                    {'   ' + truncateDisplay(details, width - 3)}
                  </Text>
                ) : null}
              </Box>
            );
          })}
          {overflow > 0 && room > 1 ? (
            <Text color={theme.textMuted}>
              {' '}
              {window.above > 0 ? `↑ ${window.above} earlier` : ''}
              {window.above > 0 && window.below > 0 ? ' · ' : ''}
              {window.below > 0 ? `↓ ${window.below} later` : ''}
            </Text>
          ) : null}
        </Box>
      )}
    </MonitorShell>
  );
}
