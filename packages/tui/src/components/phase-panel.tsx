import { padDisplayEnd, truncateDisplay } from '../terminal-width.js';
import { theme } from '../theme.js';
import { PanelTitle, panelIcons } from './panel-chrome.js';
import type React from 'react';
import { Box, Text } from '../ink.js';

const fmtElapsed = (ms: number): string => {
  const s = Math.floor(ms / 1000);
  const m = Math.floor(s / 60);
  const h = Math.floor(m / 60);
  if (h > 0) return `${h}:${String(m % 60).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
  if (m > 0) return `${m}:${String(s % 60).padStart(2, '0')}`;
  return `${s}s`;
};

export interface PhasePanelProps {
  /** Per-phase state from the App reducer. */
  phases: Record<
    string,
    {
      name: string;
      status: string;
      completedTasks: number;
      totalTasks: number;
      startedAt?: number | undefined;
    }
  >;
  /** Active running phase IDs. */
  runningPhaseIds: string[];
  /** nowTick for elapsed time display. */
  nowTick: number;
}

const STATUS: Record<string, { icon: string; color: string }> = {
  pending: { icon: '○', color: 'gray' },
  ready: { icon: '◐', color: 'cyan' },
  running: { icon: '●', color: 'yellow' },
  paused: { icon: '⏸', color: 'magenta' },
  completed: { icon: '✓', color: 'green' },
  failed: { icon: '✗', color: 'red' },
  skipped: { icon: '⊘', color: 'gray' },
};

function s(entry: string) {
  return STATUS[entry] ?? { icon: '?', color: 'white' };
}

/**
 * Goal sidebar panel — shown below fleet panel when Goal is active.
 * Compact 2-line-per-phase view optimized for the TUI layout.
 * Unlike PhaseMonitor (an overlay), PhasePanel is always visible while active.
 */
export function PhasePanel({ phases, nowTick }: PhasePanelProps): React.ReactElement | null {
  const list = Object.values(phases);
  if (list.length === 0) return null;

  const done = list.filter((p) => p.status === 'completed' || p.status === 'skipped').length;
  const running = list.filter((p) => p.status === 'running').length;
  const failed = list.filter((p) => p.status === 'failed').length;

  return (
    <Box flexDirection="column" paddingX={1}>
      {/* Header */}
      <Box flexDirection="row" gap={1}>
        <PanelTitle>Phases</PanelTitle>
        <Text color={theme.warn}>▶{running}</Text>
        <Text dimColor>✓{done}</Text>
        {failed > 0 ? <Text color={theme.error}>✗{failed}</Text> : null}
        <Text dimColor>· {list.length} total</Text>
        <Text dimColor>· Ctrl+P for details</Text>
      </Box>

      {/* Per-phase compact rows */}
      {list.map((phase, i) => {
        const phaseKey = Object.keys(phases).find((k) => phases[k] === phase) ?? String(i);
        const st = s(phase.status);
        const progress = phase.totalTasks > 0 ? `${phase.completedTasks}/${phase.totalTasks}` : '';
        const elapsed = phase.startedAt ? fmtElapsed(nowTick - phase.startedAt) : '';
        const isRunning = phase.status === 'running';
        const name = typeof phase.name === 'string' && phase.name ? phase.name : phaseKey;
        const label = padDisplayEnd(truncateDisplay(name, 14, ''), 14);

        return (
          <Box key={phaseKey} flexDirection="row" gap={1}>
            {panelIcons ? <Text color={st.color}>{st.icon}</Text> : null}
            <Text bold={isRunning} color={isRunning ? theme.accent : theme.textPrimary}>
              {label}
            </Text>
            {isRunning || !panelIcons ? <Text color={st.color}>{phase.status}</Text> : null}
            {progress ? <Text dimColor> {progress}</Text> : null}
            {elapsed && isRunning ? <Text dimColor> {elapsed}</Text> : null}
          </Box>
        );
      })}
    </Box>
  );
}
