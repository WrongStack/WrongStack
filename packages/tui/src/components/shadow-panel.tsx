import { theme } from '../theme.js';
import { panelChrome, PanelHint, PanelTitle } from './panel-chrome.js';
import type React from 'react';
import { Box, Text } from '../ink.js';

export interface ShadowState {
  activeId: string | null;
  running: boolean;
  model: string;
  intervalMs: number;
}

interface ShadowPanelProps {
  maxRows?: number | undefined;
  shadow: ShadowState;
  hint?: string | undefined;
}

export function ShadowPanel({ shadow, hint, maxRows }: ShadowPanelProps): React.ReactElement {
  const compact = maxRows !== undefined && maxRows < 14;
  return (
    <Box flexDirection="column" borderStyle="round" borderColor={panelChrome.border} paddingX={1}>
      <PanelTitle>Shadow Agent</PanelTitle>
      <PanelHint>s start · t stop · Esc close</PanelHint>

      <Box marginTop={compact ? 0 : 1} flexDirection="column">
        {/* Status */}
        <Box>
          <Text bold>Status: </Text>
          {shadow.running ? (
            <Text color={theme.success}>● running</Text>
          ) : (
            <Text color={theme.textMuted}>○ stopped</Text>
          )}
          {shadow.activeId ? <Text dimColor>{`  ${shadow.activeId.slice(0, 12)}…`}</Text> : null}
        </Box>

        {/* Model */}
        <Box marginTop={compact ? 0 : 1}>
          <Text bold>Model: </Text>
          <Text color={theme.accent} wrap="truncate-end">
            {shadow.model}
          </Text>
        </Box>

        {/* Interval */}
        <Box marginTop={compact ? 0 : 1}>
          <Text bold>Interval: </Text>
          <Text color={theme.warn}>
            {shadow.intervalMs >= 1000 ? `${shadow.intervalMs / 1000}s` : `${shadow.intervalMs}ms`}
          </Text>
          <Text dimColor> (min 5s)</Text>
        </Box>

        {/* Actions legend */}
        {!compact ? (
          <Box marginTop={1}>
            <Text dimColor>
              {shadow.running
                ? 'Press t to stop the Shadow Agent'
                : 'Press s to start the Shadow Agent'}
            </Text>
          </Box>
        ) : null}
      </Box>

      {hint ? (
        <Box marginTop={compact ? 0 : 1}>
          <Text dimColor wrap="truncate-end">
            {hint}
          </Text>
        </Box>
      ) : null}
    </Box>
  );
}
