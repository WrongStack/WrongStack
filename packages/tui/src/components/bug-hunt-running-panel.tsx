import { PanelTitle, panelChrome } from './panel-chrome.js';
import type React from 'react';
import { Box, Text } from '../ink.js';

interface BugHuntRunningPanelProps {
  currentRound: number;
  totalRounds?: number | undefined;
  commandName?: string | undefined;
  label?: string | undefined;
}

/** A compact, non-blocking marker for the bug-hunt round currently in flight. */
export function BugHuntRunningPanel({
  currentRound,
  totalRounds,
  commandName,
  label,
}: BugHuntRunningPanelProps): React.ReactElement {
  const roundLabel = totalRounds ? `Round ${currentRound}/${totalRounds}` : `Round ${currentRound}`;
  const isCustomHunt = commandName && commandName !== 'bughunt' && label;
  const title = isCustomHunt ? label : 'Bug hunting';
  const stopCmd = isCustomHunt ? `/${commandName} stop` : '/bughunt stop';

  // Only the title can shrink. The optional timing hint wraps out of view as a unit.
  return (
    <Box height={1} flexWrap="wrap" overflow="hidden">
      <Box>
        <PanelTitle icon="◇">{title}</PanelTitle>
        <Box flexShrink={0}>
          <Text dimColor>{' · '}</Text>
          <Text bold color={panelChrome.focus}>
            {roundLabel}
          </Text>
          <Text dimColor>{` · ${stopCmd}`}</Text>
        </Box>
      </Box>
      <Text dimColor>{' (after this round)'}</Text>
    </Box>
  );
}
