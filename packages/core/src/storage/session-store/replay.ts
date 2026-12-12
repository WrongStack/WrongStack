import type { Message } from '@wrongstack/contracts/types/messages';
import type { SessionEvent } from '@wrongstack/contracts/types/session';

/**
 * A persisted journal is external input: a line can hold `null`, a primitive,
 * or a block without a kind (torn write, hand edit, older shape). Replay must
 * report and skip that one event, so the guard below is what rejects it —
 * `trackMessageToolState` dereferences `block.type` and would otherwise throw
 * out of the whole session load.
 */
function isContentBlock(value: unknown): boolean {
  return (
    typeof value === 'object' &&
    value !== null &&
    typeof (value as { type?: unknown }).type === 'string'
  );
}

export function isReplayableMessage(value: unknown): value is Message {
  if (!value || typeof value !== 'object') return false;
  const candidate = value as Partial<Message>;
  return (
    (candidate.role === 'user' || candidate.role === 'assistant' || candidate.role === 'system') &&
    (typeof candidate.content === 'string' ||
      (Array.isArray(candidate.content) && candidate.content.every(isContentBlock)))
  );
}

export function trackMessageToolState(message: Message, openToolUses: Set<string>): void {
  if (!Array.isArray(message.content)) return;
  for (const block of message.content) {
    if (block.type === 'tool_use') openToolUses.add(block.id);
    else if (block.type === 'tool_result') openToolUses.delete(block.tool_use_id);
  }
}

export function replayableMessage(value: unknown, fallbackTs?: string): Message | null {
  if (!isReplayableMessage(value)) return null;
  const { _estTokens: _ignored, ...message } = value;
  return message.ts === undefined && fallbackTs ? { ...message, ts: fallbackTs } : message;
}

export function applyContextSnapshot(
  target: Message[],
  openToolUses: Set<string>,
  snapshot: unknown,
): boolean {
  if (!Array.isArray(snapshot) || !snapshot.every(isReplayableMessage)) return false;
  target.length = 0;
  openToolUses.clear();
  for (const raw of snapshot) {
    const message = replayableMessage(raw);
    if (!message) return false;
    target.push(message);
    trackMessageToolState(message, openToolUses);
  }
  return true;
}

/** Interleaved worker events are audit records, not mutations of the owning conversation. */
export function isOwnerEvent(event: SessionEvent): boolean {
  return !event.agentId || event.agentId === 'leader';
}

// This exact message also identifies recovery records written by older versions.
export const INTERRUPTED_RESULT =
  '[interrupted] No result was recorded — the previous process stopped before this call completed. Re-run it if still needed.';

/** Ordinary tool results echo exact message events. Recovery writes only the result. */
export function replayToolResult(
  event: Extract<SessionEvent, { type: 'tool_result' }>,
  exact: boolean,
): boolean {
  return !exact || (event.isError === true && event.content === INTERRUPTED_RESULT);
}

export function inheritsIntoFork(event: SessionEvent): boolean {
  switch (event.type) {
    case 'session_start':
    case 'session_resumed':
    case 'session_forked':
    case 'session_moved':
    case 'session_end':
    // `/permissions allow|deny` holds for the session that set it.
    case 'permission_overrides':
    case 'in_flight_start':
    case 'in_flight_end':
    case 'rewound':
    case 'agent_spawned':
    case 'agent_session_linked':
    case 'acp_companion_link':
    case 'agent_stopped':
    case 'agent_error':
    case 'delegate_started':
    case 'delegate_completed':
    case 'delegation_delivered':
      return false;
    // Parent snapshots describe mutations owned by the parent journal. A
    // child that shares the current workspace must not inherit authority to
    // rewind those historical side effects.
    case 'file_snapshot':
      return false;
    default:
      return true;
  }
}
