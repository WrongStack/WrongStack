import type React from 'react';
import { Box, Text } from '../ink.js';
import { inputGraphemes } from '../input-graphemes.js';
import { isLeakedMouseInput } from '../mouse.js';
import { pickerBackspace } from '../picker-text-input.js';
import { SlashModalFrame } from './slash-modal-frame.js';

interface ClearConfirmPanelProps {
  leaderActive: boolean;
  subagentCount: number;
  value: string;
}

interface ClearConfirmationKey {
  escape?: boolean | undefined;
  return?: boolean | undefined;
  backspace?: boolean | undefined;
  delete?: boolean | undefined;
  ctrl?: boolean | undefined;
  meta?: boolean | undefined;
}

type ClearConfirmationKeyResult =
  | { decision: true | false; value: string }
  | { decision: null; value: string };

/** Exact token accepted by the destructive clear confirmation. */
export function isClearConfirmation(value: string): boolean {
  return value === 'YES';
}

/**
 * Deterministic keyboard state machine shared by the App input router and
 * regression tests. An invalid Enter is deliberately a no-op: the panel stays
 * open and keeps the typed value visible.
 */
export function clearConfirmationKeyResult(
  value: string,
  input: string,
  key: ClearConfirmationKey,
): ClearConfirmationKeyResult {
  // A leaked SGR mouse report is not typed text (see `isLeakedMouseInput`): a
  // stray click must not append `[<0;12;4M` to the confirmation token, which
  // would make the exact `YES` match unreachable. Checked before every branch
  // so a pointer report can neither type nor resolve/abort the confirmation.
  if (input && isLeakedMouseInput(input)) return { decision: null, value };
  if (key.escape) return { decision: false, value };
  if (key.ctrl || key.meta) return { decision: null, value };
  if (key.return) {
    return { decision: isClearConfirmation(value) ? true : null, value };
  }
  if (key.backspace || key.delete) {
    return { decision: null, value: pickerBackspace(value) };
  }
  if (input) {
    const draft = value + input;
    // Preserve the existing UTF-16 limit without cutting through a character.
    const end = inputGraphemes(draft).containing(16)?.index ?? draft.length;
    return { decision: null, value: draft.slice(0, end) };
  }
  return { decision: null, value };
}

/**
 * Modal confirmation for `/clear` while work is active. The typed value is
 * rendered inside the panel so keystrokes can never appear to disappear.
 */
export function ClearConfirmPanel({
  leaderActive,
  subagentCount,
  value,
}: ClearConfirmPanelProps): React.ReactElement {
  const activeParts = [
    leaderActive ? 'leader run' : null,
    subagentCount > 0 ? `${subagentCount} sub-agent${subagentCount === 1 ? '' : 's'}` : null,
  ].filter((part): part is string => part !== null);

  return (
    <SlashModalFrame
      title="⚠ CLEAR BLOCKED — ACTIVE WORK"
      accent="red"
      footer={
        <Box flexDirection="column">
          <Text wrap="truncate-end">Esc cancel · Type YES · Enter clear</Text>
          <Text>
            Confirmation:{' '}
            <Text bold color={isClearConfirmation(value) ? 'green' : 'yellow'}>
              {value}
            </Text>
            <Text color="cyan">█</Text>
          </Text>
        </Box>
      }
    >
      <Box flexDirection="column" marginTop={1}>
        <Text>
          Still running:{' '}
          <Text bold color="yellow">
            {activeParts.join(' + ')}
          </Text>
        </Text>
        <Text dimColor>
          Clearing will stop this work and permanently reset the current session.
        </Text>
      </Box>
    </SlashModalFrame>
  );
}
