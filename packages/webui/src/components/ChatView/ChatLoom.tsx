import { LoomChat } from '@wrongstack/project-surfaces/loom/LoomChat';
import type { LoomChatDraft } from '@wrongstack/project-surfaces/loom/loom-chat-command';
import { useCallback } from 'react';
import { getWSClient } from '@/lib/ws-client';
import { useConfigStore, useSessionStore } from '@/stores';

export function ChatLoom({
  sessionId,
  draft,
  onDraftConsumed,
  ...actions
}: import('@wrongstack/project-surfaces/loom/LoomChat').LoomChatActions & {
  sessionId: string;
  draft?: LoomChatDraft | undefined;
  onDraftConsumed?: ((draft: LoomChatDraft) => void) | undefined;
}) {
  const url = useConfigStore((state) => state.wsUrl);
  const projectRoot = useSessionStore((state) => state.projectRoot);
  const connected = useConfigStore((state) => state.wsStatus.state === 'open');
  const client = getWSClient(url);
  const send = useCallback(
    (type: string, payload: Record<string, unknown>) => {
      const options = { queueIfDisconnected: false };
      switch (type) {
        case 'loom.chat.list':
        case 'loom.chat.start':
        case 'loom.chat.approve':
          client.send({ type, payload }, options);
          break;
        case 'loom.state.get':
          if (typeof payload['token'] === 'string') {
            client.send({ type, payload: { token: payload['token'] } }, options);
          }
          break;
        case 'loom.pipeline.get':
          if (typeof payload['ref'] === 'string' && typeof payload['token'] === 'string') {
            client.send(
              { type, payload: { ref: payload['ref'], token: payload['token'] } },
              options,
            );
          }
          break;
      }
    },
    [client],
  );
  const subscribe = useCallback(
    (listener: (frame: { type: string; payload?: unknown }) => void) => {
      const detach = ['loom.chat.state', 'loom.state', 'loom.pipeline', 'loom.error'].map((type) =>
        client.on(type, listener),
      );
      return () => {
        for (const off of detach) off();
      };
    },
    [client],
  );
  return (
    <LoomChat
      {...actions}
      presentation="dialog"
      sessionId={sessionId}
      scopeKey={JSON.stringify([url, projectRoot])}
      connected={connected}
      send={send}
      subscribe={subscribe}
      draft={draft}
      onDraftConsumed={onDraftConsumed}
    />
  );
}
