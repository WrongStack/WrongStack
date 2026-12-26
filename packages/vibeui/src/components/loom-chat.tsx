import { LoomChat } from '@wrongstack/project-surfaces/loom/LoomChat';
import type { LoomChatDraft } from '@wrongstack/project-surfaces/loom/loom-chat-command';
import { useCallback } from 'react';
import type { SessionController } from '../lib/use-session';

/** The server frames the conversation's Loom panel reads (the WebUI's ChatLoom list). */
const LOOM_CHAT_FRAME_TYPES = new Set([
  'loom.chat.state',
  'loom.state',
  'loom.pipeline',
  'loom.error',
]);

/**
 * The conversation's Loom panel (the WebUI's ChatLoom): the shared surface on
 * this workspace's connection. Sends go straight to the transport — while
 * offline the transport drops them (`send` reports false), never queues them.
 * A composer `/loom run` draft opens the review form here for THIS
 * conversation; the draft never starts a run by itself.
 */
export function ChatLoom({
  controller,
  sessionId,
  scopeKey,
  connected,
  draft,
  onDraftConsumed,
}: {
  controller: Pick<SessionController, 'send' | 'subscribe'>;
  sessionId: string;
  scopeKey: string;
  connected: boolean;
  /** A parsed composer `/loom run` draft for this conversation, or none. */
  draft?: LoomChatDraft | undefined;
  /** Reports a draft once the panel applied it, so the parent can drop it. */
  onDraftConsumed?: ((draft: LoomChatDraft) => void) | undefined;
}) {
  const subscribe = useCallback(
    (listener: (frame: { type: string; payload?: unknown }) => void) =>
      controller.subscribe((frame) => {
        if (LOOM_CHAT_FRAME_TYPES.has(frame.type)) listener(frame);
      }),
    [controller],
  );
  return (
    <div className="chat-loom">
      <LoomChat
        scopeKey={scopeKey}
        sessionId={sessionId}
        connected={connected}
        send={controller.send}
        subscribe={subscribe}
        draft={draft}
        onDraftConsumed={onDraftConsumed}
      />
    </div>
  );
}
