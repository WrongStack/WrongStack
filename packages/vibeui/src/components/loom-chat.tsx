import { LoomChat } from '@wrongstack/project-surfaces/loom/LoomChat';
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
 */
export function ChatLoom({
  controller,
  sessionId,
  scopeKey,
  connected,
}: {
  controller: Pick<SessionController, 'send' | 'subscribe'>;
  sessionId: string;
  scopeKey: string;
  connected: boolean;
}) {
  const subscribe = useCallback(
    (listener: (frame: { type: string; payload?: unknown }) => void) =>
      controller.subscribe((frame) => {
        if (LOOM_CHAT_FRAME_TYPES.has(frame.type)) listener(frame);
      }),
    [controller],
  );
  return (
    <LoomChat
      scopeKey={scopeKey}
      sessionId={sessionId}
      connected={connected}
      send={controller.send}
      subscribe={subscribe}
    />
  );
}
