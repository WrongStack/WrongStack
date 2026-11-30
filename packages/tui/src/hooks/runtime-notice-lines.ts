import type { LeaderDeliveryHub, RuntimeNoticePayload } from '@wrongstack/coordination';
import { truncate } from '@wrongstack/primitives';
import type { Action } from '../app-reducer.js';

/** Output lines printed under a notice; the agent receives all of them. */
const NOTICE_PREVIEW_LINES = 3;
const NOTICE_LINE_CHARS = 200;

function normalizeSessionId(sessionId: string | undefined): string {
  return (sessionId ?? '').trim().replace(/\\/g, '/');
}

function noticeText(p: RuntimeNoticePayload): string {
  const lines = (p.body ?? '').split('\n').filter((line) => line.trim() !== '');
  const shown = lines
    .slice(0, NOTICE_PREVIEW_LINES)
    .map((line) => `    ${truncate(line, NOTICE_LINE_CHARS)}`);
  const more = lines.length - shown.length;
  return [
    `◉ ${p.source} ${p.handle} · ${p.title}`,
    ...shown,
    ...(more > 0 ? [`    … ${more} more line${more === 1 ? '' : 's'}`] : []),
  ].join('\n');
}

/**
 * Print each runtime notice the foreground session's agent receives (watch
 * output, a timer firing, a watch or background process ending) as a history
 * line, the moment it is queued. Notices for other sessions are not shown.
 * Returns the unsubscribe.
 */
export function attachRuntimeNoticeLines(
  hub: LeaderDeliveryHub,
  getSessionId: () => string | undefined,
  dispatch: (action: Action) => void,
): () => void {
  return hub.on((event) => {
    if (normalizeSessionId(event.sessionId) !== normalizeSessionId(getSessionId())) return;
    const wanted = new Set(event.deliveryIds);
    for (const item of hub.peek(event.sessionId)) {
      if (!wanted.has(item.deliveryId) || item.kind !== 'runtime_notice') continue;
      try {
        dispatch({ type: 'addEntry', entry: { kind: 'info', text: noticeText(item.payload) } });
      } catch {
        // A history line must never break delivery.
      }
    }
  });
}
