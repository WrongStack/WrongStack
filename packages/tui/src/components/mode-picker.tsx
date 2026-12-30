import { theme } from '../theme.js';
import { padDisplayEnd, truncateDisplay } from '../terminal-width.js';
import { panelChrome, panelFocus, PanelHint, PanelTitle } from './panel-chrome.js';
import type { Mode } from '@wrongstack/contracts/types';
import type React from 'react';
import { useWindowedPicker } from '../hooks/use-windowed-picker.js';
import { Box, Text } from '../ink.js';

export interface ModeOption {
  id: string;
  name: string;
  description: string;
  family: 'lite' | 'deep' | 'balanced' | 'custom';
  isActive: boolean;
}

interface ModePickerProps {
  maxRows?: number | undefined;
  columns?: number | undefined;
  modes: ModeOption[];
  selected: number;
  hint?: string | undefined;
}

/** Build the display options from base modes + active id. */
function modeFamily(mode: Mode): ModeOption['family'] {
  if (mode.tags?.includes('lite')) return 'lite';
  if (mode.tags?.includes('deep')) return 'deep';
  if (mode.tags?.includes('balanced') || mode.id === 'default') return 'balanced';
  return 'custom';
}

export function toModeOptions(modes: Mode[], activeId: string | null): ModeOption[] {
  return modes.map((m) => ({
    id: m.id,
    name: m.name,
    description: m.description,
    family: modeFamily(m),
    isActive: m.id === activeId,
  }));
}

function familyLabel(family: ModeOption['family']): string {
  switch (family) {
    case 'lite':
      return 'lite';
    case 'deep':
      return 'deep';
    case 'balanced':
      return 'base';
    case 'custom':
      return 'custom';
  }
}

function familyColor(family: ModeOption['family']): 'green' | 'magenta' | 'blue' | 'yellow' {
  switch (family) {
    case 'lite':
      return 'green';
    case 'deep':
      return 'magenta';
    case 'balanced':
      return 'blue';
    case 'custom':
      return 'yellow';
  }
}

export function ModePicker({
  modes,
  selected,
  hint,
  maxRows,
  columns = 100,
}: ModePickerProps): React.ReactElement {
  const { start, end, hasAbove, hasBelow } = useWindowedPicker({
    total: modes.length,
    selected,
    maxRows,
    chromeRows: 4,
    markerRows: 2 + (hint ? 1 : 0),
  });
  const activeMode = modes.find((mode) => mode.isActive);
  const nameWidth = Math.max(6, Math.min(18, Math.floor(columns * 0.35)));
  const modeMeta = `${modes.length} mode${modes.length === 1 ? '' : 's'}`;

  return (
    <Box flexDirection="column" borderStyle="round" borderColor={panelChrome.border} paddingX={1}>
      <PanelTitle>
        Mode Selection <Text dimColor>{modeMeta}</Text>
      </PanelTitle>
      <PanelHint width={columns - 4}>
        {columns < 100
          ? '↑↓ navigate · Enter select · Esc cancel'
          : `Current: ${activeMode ? activeMode.name : 'none'} · ↑/↓ navigate · Enter select · Esc cancel`}
      </PanelHint>
      {modes.length === 0 ? (
        <Text dimColor>No modes available.</Text>
      ) : (
        modes.slice(start, end).map((opt, offset) => {
          const i = start + offset;
          return (
            <Text
              key={opt.id}
              {...panelFocus(i === selected)}
              wrap="truncate-end"
              {...(i === selected ? { color: panelChrome.focus } : {})}
            >
              {i === selected ? '› ' : '  '}
              <Text bold>{padDisplayEnd(truncateDisplay(opt.name, nameWidth - 1), nameWidth)}</Text>
              <Text color={familyColor(opt.family)}>[{familyLabel(opt.family)}]</Text>
              {opt.isActive ? <Text color={theme.success}> ● active</Text> : null}
              <Text dimColor> {opt.description}</Text>
            </Text>
          );
        })
      )}
      {hasAbove || hasBelow ? <Text dimColor>{`${start + 1}–${end}/${modes.length}`}</Text> : null}
      {hint ? (
        <Text color={theme.warn} wrap="truncate-end">
          {hint}
        </Text>
      ) : null}
    </Box>
  );
}
