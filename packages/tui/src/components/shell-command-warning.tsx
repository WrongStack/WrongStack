import { theme } from '../theme.js';
import { writeOut } from '@wrongstack/core/utils';
import { truncate as truncateSafe } from '@wrongstack/primitives';
import React from 'react';
import { Box, Text, useInput } from '../ink.js';

export type ShellCommandWarningDecision = 'yes' | 'no' | 'dont-show-again';

interface ShellCommandWarningProps {
  command: string;
  onDecision: (decision: ShellCommandWarningDecision) => void;
}

export function truncateShellCommandWarningCommand(text: string, max = 80): string {
  return truncateSafe(text, max);
}

export function ShellCommandWarning({
  command,
  onDecision,
}: ShellCommandWarningProps): React.ReactElement {
  React.useEffect(() => {
    writeOut('\x07');
  }, []);

  useInput((input, _key) => {
    if (!input || input === '\r' || input === '\n') return;
    const ch = input.toLowerCase();
    if (ch === 'y') onDecision('yes');
    if (ch === 'n') onDecision('no');
    if (ch === 'd') onDecision('dont-show-again');
  });

  return (
    <Box flexDirection="column" borderStyle="round" borderColor={theme.warn} paddingX={1}>
      <Box flexDirection="row">
        <Text bold color={theme.warn}>
          ⚠ SHELL COMMAND
        </Text>
        <Text> </Text>
        <Text bold color={theme.textPrimary}>
          !{truncateShellCommandWarningCommand(command)}
        </Text>
      </Box>
      <Text dimColor>This will execute in your shell via /dev. Only run commands you trust.</Text>
      <Text dimColor>─────────────────</Text>
      <Box flexDirection="row">
        <Text>
          <Text bold color={theme.success}>
            [y]
          </Text>
          <Text dimColor>es </Text>
          <Text bold color={theme.error}>
            [n]
          </Text>
          <Text dimColor>o </Text>
          <Text bold color={theme.accent}>
            [d]
          </Text>
          <Text dimColor>ont show again</Text>
        </Text>
      </Box>
    </Box>
  );
}
