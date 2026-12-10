import type { ApprovalRequest, LoomEvent, RunMeta } from '../journal/events.js';
import type { RunStore } from '../journal/run-store.js';

/**
 * The conversation scope of Loom runs, shared by every chat surface.
 *
 * A run belongs to a conversation through its trigger detail: chat starts
 * stamp `chat:<session-id>` (the terminal's `/loom run` and the WebUI chat
 * route alike). Runs recorded before the WebUI route stamped it carry the
 * plain `webui-chat` detail instead; they stay in scope only when the
 * conversation's own chat record names them (`legacyRunIds`).
 */

export const CHAT_DETAIL_PREFIX = 'chat:';

/** Hosts without a conversation identity share this scope. */
export const CHAT_UNKNOWN_SESSION = 'unknown';

/** The legacy detail of browser-chat runs started before `chat:<id>`. */
export const LEGACY_WEBUI_CHAT_DETAIL = 'webui-chat';

/** The `chat:<session-id>` trigger detail a conversation's runs carry. */
export function chatScope(sessionId: string | undefined): string {
  return `${CHAT_DETAIL_PREFIX}${sessionId ?? CHAT_UNKNOWN_SESSION}`;
}

/** Whether `meta` was started by this conversation. */
export function inChatScope(
  meta: RunMeta,
  scope: string,
  legacyRunIds?: ReadonlySet<string>,
): boolean {
  const detail = meta.trigger.detail;
  if (detail === scope) return true;
  return detail === LEGACY_WEBUI_CHAT_DETAIL && (legacyRunIds?.has(meta.runId) ?? false);
}

/**
 * The approval a run is parked on, plus the journal seq the approval fence
 * checks: the last `approval.requested` that no later `approval.resolved`
 * answered. The run's `waiting` status gates the read, matching what
 * `wstack loom pending` shows.
 */
export async function pendingChatApproval(
  store: RunStore,
  meta: RunMeta,
): Promise<{ request: ApprovalRequest; seq: number } | null> {
  if (meta.status !== 'waiting') return null;
  const events: LoomEvent[] = await store.events(meta.runId);
  let pending: { request: ApprovalRequest; seq: number } | null = null;
  for (const event of events) {
    if (event.type === 'approval.requested') pending = { request: event.request, seq: event.seq };
    else if (event.type === 'approval.resolved') pending = null;
  }
  return pending;
}
