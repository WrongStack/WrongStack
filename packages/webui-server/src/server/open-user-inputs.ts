import type { PendingConfirm } from './pending-confirms.js';

export type OpenUserInputs = Map<string, Record<string, unknown>>;

const byHost = new WeakMap<Map<string, PendingConfirm>, OpenUserInputs>();

/**
 * The questions of a host that nobody has answered yet, by request id, beside
 * its open confirmations. A question waits for as long as it takes, so a page
 * that is reloaded or opened later has to be shown it again.
 */
export function openUserInputs(pendingConfirms: Map<string, PendingConfirm>): OpenUserInputs {
  let open = byHost.get(pendingConfirms);
  if (!open) {
    open = new Map();
    byHost.set(pendingConfirms, open);
  }
  return open;
}

/**
 * Everything of one session, or of all of them, that still waits for an
 * answer, as the frames that show it. Send them after `session.start`: that
 * frame makes VibeUI clear its confirmations and questions.
 */
export function openPromptFrames(
  pendingConfirms: Map<string, PendingConfirm>,
  sessionId?: string,
): { type: string; payload: Record<string, unknown> }[] {
  const wanted = (owner: unknown) => sessionId === undefined || owner === sessionId;
  const frames: { type: string; payload: Record<string, unknown> }[] = [];
  for (const confirm of pendingConfirms.values()) {
    if (confirm.payload && wanted(confirm.sessionId ?? confirm.payload['sessionId']))
      frames.push({ type: 'tool.confirm_needed', payload: confirm.payload });
  }
  for (const payload of openUserInputs(pendingConfirms).values()) {
    if (wanted(payload['sessionId'])) frames.push({ type: 'user.input_requested', payload });
  }
  return frames;
}
