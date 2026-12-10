import type { LoomChatDraft } from '@wrongstack/project-surfaces/loom/loom-chat-command';
import { useCallback, useState } from 'react';

/**
 * Holds the composer's accepted `/loom run` review draft for ONE conversation.
 * `accept` routes a parsed draft in (a fresh object per acceptance, so a
 * repeated command opens a fresh review) and reports whether the conversation
 * can take it; `consume` clears only the exact object the panel applied, so a
 * late consume for a replaced draft never clears the newer one.
 *
 * The draft is stored together with the session that accepted it and is
 * exposed only while that session is still current — computed at render time.
 * A session switch therefore hides the previous conversation's draft from
 * every child before their effects run (children act before any parent
 * cleanup), and a review never replays into another conversation.
 */
export function useLoomDraftRoute(sessionId: string, project: string) {
  const scope = JSON.stringify([project, sessionId]);
  const [stored, setStored] = useState<{ scope: string; draft: LoomChatDraft } | null>(null);
  const accept = useCallback(
    (next: LoomChatDraft): boolean => {
      if (!sessionId) return false;
      setStored({ scope, draft: { ...next } });
      return true;
    },
    [scope, sessionId],
  );
  const consume = useCallback((consumed: LoomChatDraft) => {
    setStored((current) => (current?.draft === consumed ? null : current));
  }, []);
  const draft = stored && stored.scope === scope ? stored.draft : null;
  return { draft, accept, consume };
}
