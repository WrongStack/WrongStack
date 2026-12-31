import { enqueueRuntimeNotice } from '@wrongstack/coordination';
import type { TechStackStore } from '@wrongstack/techstack';

/** The conversation named by a request (the desktop bridge adds the selected one to every call). */
export function chatSessionOf(url: string | undefined): string | undefined {
  const id = new URL(url ?? '/', 'http://localhost').searchParams.get('sessionId')?.trim();
  return id && id.length <= 512 && !/[\u0000-\u001f]/.test(id) ? id : undefined;
}

/**
 * Hand the stored reports of a conversation to its leader's delivery queue. It shows them in the
 * chat at once, never starts a turn, and gives them to the agent only between two model calls.
 */
export async function deliverReportToChat(
  store: TechStackStore,
  sessionId: string,
): Promise<number> {
  const { drainPendingDeliveries } = await import('@wrongstack/techstack');
  return drainPendingDeliveries(sessionId, {
    store,
    isRunInProgress: () => false,
    deliverToSession: async (session, reportId, summary) => {
      // A repeated report is refused by the queue: the chat already has it.
      enqueueRuntimeNotice(session, {
        source: 'process',
        handle: 'techstack',
        title: 'TechStack report ready',
        // The chat row shows a notice as typed.
        body: summary.replace(/^📊 \*\*TechStack Report Ready\*\*\s*/, '').replaceAll('**', ''),
        // The hub deduplicates globally, across all conversations.
        seq: JSON.stringify([session.trim().replaceAll('\\', '/'), reportId]),
        wake: false,
        informational: true,
      });
      return true;
    },
  });
}
