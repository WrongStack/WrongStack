import { LoomChat } from '@wrongstack/project-surfaces/loom/LoomChat';
import type { LoomChatDraft } from '@wrongstack/project-surfaces/loom/loom-chat-command';
import { useCallback, useState } from 'react';
import { appendToDraft } from './composer-resources-model';
import type { DesktopCommandContext } from './desktop-command-context';
import type { DesktopNavigation } from './desktop-commands';
import type { EngineState } from './engine-state';
import { backendStream } from './engine-stream';
import './surfaces.css';

/** The server frames the conversation's Loom panel reads (the WebUI's ChatLoom list). */
const LOOM_CHAT_FRAME_TYPES = new Set([
  'loom.chat.state',
  'loom.state',
  'loom.pipeline',
  'loom.error',
]);

type LoomChatPanelProps = import('@wrongstack/project-surfaces/loom/LoomChat').LoomChatActions & {
  /** The conversation whose engine reader carries this panel's frames. */
  id: string;
  sessionId: string;
  scopeKey: string;
  connected: boolean;
  onError: (error: unknown) => void;
  draft?: LoomChatDraft | undefined;
  onDraftConsumed?: ((draft: LoomChatDraft) => void) | undefined;
};

/** A typed review belongs to the project, workdir, and live session that accepted it. */
export function useLoomChatReview({
  id,
  projectId,
  scopeKey,
  state: { sessionId, connected, synced, messages, inputs },
  active,
  navigate,
  composer,
}: {
  id: string;
  projectId: string;
  scopeKey: string;
  state: Pick<EngineState, 'sessionId' | 'connected' | 'synced' | 'messages' | 'inputs'>;
  active: boolean;
  navigate: (target: DesktopNavigation) => void;
  composer: {
    draft: string;
    draftConflict: boolean;
    focusComposer: () => void;
    onDraftChange: (text: string) => Promise<boolean>;
    onError: (error: unknown) => void;
  };
}) {
  const canContinue = active && synced && connected && !inputs.length && !composer.draftConflict;
  const continueLoom = (text: string) => {
    composer.focusComposer();
    void composer.onDraftChange(appendToDraft(composer.draft, text)).catch(composer.onError);
  };
  const owner = JSON.stringify([projectId, scopeKey, id, sessionId]);
  const [pending, setPending] = useState<{ owner: string; draft: LoomChatDraft }>();
  if (pending && pending.owner !== owner) setPending(undefined);
  const onDraftConsumed = useCallback((draft: LoomChatDraft) => {
    setPending((current) => (current?.draft === draft ? undefined : current));
  }, []);
  const composerNavigate: DesktopCommandContext['navigate'] = (target) => {
    if (!('loomDraft' in target)) return navigate(target);
    if (!active || !connected || !synced || !projectId || !sessionId) return false;
    // The form must receive a fresh review even when the same command is submitted again.
    setPending({ owner, draft: { ...target.loomDraft } });
    return true;
  };
  return {
    navigate: composerNavigate,
    panel: {
      id,
      sessionId,
      scopeKey: owner,
      connected,
      task: synced && active ? messages.findLast((m) => m.role === 'user')?.text : undefined,
      onContinue: canContinue ? continueLoom : undefined,
      onError: composer.onError,
      draft: pending?.owner === owner ? pending.draft : undefined,
      onDraftConsumed,
    },
  };
}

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
  draft,
  onDraftConsumed,
  ...actions
}: LoomChatPanelProps) {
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
      {...actions}
      presentation="dialog"
      scopeKey={scopeKey}
      sessionId={sessionId}
      connected={connected}
      send={send}
      subscribe={subscribe}
      draft={draft}
      onDraftConsumed={onDraftConsumed}
    />
  );
}
