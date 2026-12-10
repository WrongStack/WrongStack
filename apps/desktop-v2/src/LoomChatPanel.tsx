import { LoomChat } from '@wrongstack/project-surfaces/loom/LoomChat';
import { useCallback } from 'react';
import { backendStream } from './engine-stream';

/** The server frames the conversation's Loom panel reads (the WebUI's ChatLoom list). */
const LOOM_CHAT_FRAME_TYPES = new Set([
  'loom.chat.state',
  'loom.state',
  'loom.pipeline',
  'loom.error',
]);

/**
 * The active conversation's Loom panel: the shared surface on this session's
 * engine connection (the reader the chat view already shares). Frames are read
 * from that reader, and sends go straight to the engine — a failed send is
 * reported, never queued.
 */
export function LoomChatPanel({
  id,
  sessionId,
  scopeKey,
  connected,
  onError,
}: {
  /** The conversation whose engine reader carries this panel's frames. */
  id: string;
  sessionId: string;
  scopeKey: string;
  connected: boolean;
  onError: (error: unknown) => void;
}) {
  const stream = backendStream('engine', id);
  const subscribe = useCallback(
    (listener: (frame: { type: string; payload?: unknown }) => void) => {
      const stop = stream.listen((event) => {
        if (LOOM_CHAT_FRAME_TYPES.has(event.type))
          listener({ type: event.type, payload: event.payload });
      });
      return () => {
        stop();
      };
    },
    [stream],
  );
  const send = useCallback(
    (type: string, payload: Record<string, unknown>) => {
      void stream.send(type, payload).catch(onError);
    },
    [stream, onError],
  );
  return (
    <LoomChat
      scopeKey={scopeKey}
      sessionId={sessionId}
      connected={connected}
      send={send}
      subscribe={subscribe}
    />
  );
}
