import { parseAgentWatchNotice, parseAgentWatchSnapshot } from '@wrongstack/webui-protocol';
import { chatFor } from '@/lib/ws-client-utils';
import { useAgentWatchStore } from '@/stores/agent-watch-store';
import type { WSServerMessage } from '@/types';

/** The active watches and timers changed (or `agent_watch.list` was answered). */
export function handleAgentWatchSnapshot(msg: WSServerMessage) {
  useAgentWatchStore.getState().setEntries(parseAgentWatchSnapshot(msg.payload));
}

/**
 * A runtime notice the agent received: kept for the watch strip and printed
 * as a row in the owning session's transcript. The row is live only; a
 * reloaded transcript shows the woken turn's auto-wake line instead.
 */
export function handleAgentWatchNotice(msg: WSServerMessage) {
  const notice = parseAgentWatchNotice(msg.payload);
  if (!notice) return;
  useAgentWatchStore.getState().addNotice(notice);
  const chat = chatFor(msg);
  if (!chat) return;
  chat.addMessage({ role: 'system', content: notice.title, agentWatchNotice: notice });
}
