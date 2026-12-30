import type React from 'react';
import { useRef, useState } from 'react';
import type { RestoreMode } from '../hooks/use-session-rewind.js';
import { useWindowedPicker } from '../hooks/use-windowed-picker.js';
import { Box, Text, useInput } from '../ink.js';
import { useMonitorSize } from './monitor-shell.js';
import { PanelHint, PanelTitle, panelChrome } from './panel-chrome.js';

export interface CheckpointTimelineProps {
  checkpoints: Array<{
    promptIndex: number;
    promptPreview: string;
    ts: string;
    fileCount: number;
  }>;
  selected: number;
  onSelect: (index: number) => void;
  onConfirm: (index: number, mode: RestoreMode) => void | Promise<void>;
  /** Branch a new session at the checkpoint; absent when the host cannot fork. */
  onFork?: ((index: number) => void) | undefined;
  onClose: () => void;
}

/**
 * Full-screen checkpoint timeline overlay for the /rewind command.
 * Preview is local: no session producer is stopped until a mode is confirmed.
 */
export function CheckpointTimeline({
  checkpoints,
  selected,
  onSelect,
  onConfirm,
  onFork,
  onClose,
}: CheckpointTimelineProps): React.ReactElement {
  const size = useMonitorSize();
  const pending = useRef(false);
  const [choice, setChoice] = useState<'preview' | RestoreMode | null>(null);
  const checkpoint = checkpoints[selected];
  const { start, end } = useWindowedPicker({
    total: checkpoints.length,
    selected,
    maxRows: size.rows,
    chromeRows: 4,
    markerRows: 1,
  });
  useInput((input, key) => {
    if (key.ctrl || key.meta || pending.current) return;
    if (choice && checkpoint) {
      if (key.escape) setChoice(null);
      else if (input === 'p') setChoice('preview');
      else if (input === 'w') setChoice('files');
      else if (input === 'c') setChoice('conversation');
      else if (input === 'b') setChoice('both');
      else if (key.return && choice !== 'preview') {
        pending.current = true;
        void Promise.resolve()
          .then(() => onConfirm(selected, choice))
          .finally(() => {
            pending.current = false;
          })
          .catch(() => {});
      }
      return;
    }
    if (key.escape) {
      onClose();
    } else if (onFork && input === 'f' && checkpoints[selected] && !pending.current) {
      onFork(selected);
    } else if (key.upArrow) {
      onSelect(Math.max(0, selected - 1));
    } else if (key.downArrow && checkpoints.length > 0) {
      onSelect(Math.min(checkpoints.length - 1, selected + 1));
    } else if ((key.return || input === 'p') && checkpoint) {
      setChoice('preview');
    }
  });

  if (choice && checkpoint) {
    const affected = checkpoints.slice(selected);
    const snapshots = affected.reduce((sum, cp) => sum + cp.fileCount, 0);
    const effects = {
      preview: 'Preview only. Nothing changed.',
      files: 'Files only: overwrite tracked edits. Keep conversation.',
      conversation: 'Conversation only: truncate history. Keep files.',
      both: 'Both: overwrite tracked edits and truncate history.',
    };
    return (
      <Box flexDirection="column" borderStyle="round" borderColor={panelChrome.border} paddingX={1}>
        <PanelTitle>Recovery preview</PanelTitle>
        <Text wrap="truncate-end">
          [{checkpoint.promptIndex}] {checkpoint.promptPreview}
        </Text>
        <Text wrap="truncate-end">
          {size.columns < 64
            ? `${affected.length} listed · ${snapshots} snapshots`
            : `Selected and later: ${affected.length} listed checkpoints · ${snapshots} file snapshots`}
        </Text>
        <Text>
          {size.columns < 48
            ? 'w Files · c Conversation · b Both'
            : 'w Files only · c Conversation only · b Both'}
        </Text>
        <Text bold>
          {size.columns < 60
            ? {
                preview: 'Preview only. Nothing changed.',
                files: 'Overwrite edits; keep history.',
                conversation: 'Cut history; keep files.',
                both: 'Overwrite edits and cut history.',
              }[choice]
            : effects[choice]}
        </Text>
        <PanelHint width={size.columns - 4}>
          {choice === 'preview' ? 'Esc back · Choose a mode' : 'Enter confirm · p reset · Esc back'}
        </PanelHint>
      </Box>
    );
  }

  return (
    <Box flexDirection="column" borderStyle="round" borderColor={panelChrome.border} paddingX={1}>
      <PanelTitle>Session Rewind</PanelTitle>
      <PanelHint width={size.columns - 4}>
        {size.columns < 60
          ? `Esc cancel · ↑↓ · p preview${onFork ? ' · f fork' : ''}`
          : `Esc cancel · ↑/↓ navigate · Enter/p preview${onFork ? ' · f fork a new session from here' : ''}`}
      </PanelHint>
      {checkpoints.length === 0 ? (
        <Text dimColor>No checkpoints in this session.</Text>
      ) : (
        checkpoints.slice(start, end).map((cp, offset) => {
          const i = start + offset;
          const isSelected = i === selected;
          const label = `[${cp.promptIndex}] ${cp.promptPreview}`;
          return (
            <Text key={cp.promptIndex} wrap="truncate-end">
              <Text bold={isSelected} {...(isSelected ? { color: panelChrome.focus } : {})}>
                {isSelected ? '▸ ' : '  '}
              </Text>
              <Text bold={isSelected} {...(isSelected ? { color: panelChrome.focus } : {})}>
                {label}
              </Text>
              <Text dimColor> {new Date(cp.ts).toLocaleTimeString()}</Text>
              {cp.fileCount > 0 && (
                <Text dimColor>
                  {' '}
                  · {cp.fileCount} file{cp.fileCount !== 1 ? 's' : ''}
                </Text>
              )}
            </Text>
          );
        })
      )}
      {checkpoints.length > end || start > 0 ? (
        <Text dimColor>
          {start + 1}–{end}/{checkpoints.length}
        </Text>
      ) : null}
    </Box>
  );
}
