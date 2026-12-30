import type { Director } from '@wrongstack/coordination';
import type { Agent } from '@wrongstack/core/agent';
import {
  applyRewindToConversation,
  DefaultSessionRewinder,
  type RedoRewindResult,
  type RewoundConversation,
  redoLastRewind,
} from '@wrongstack/core/storage';
import { rehydrateContextEvidenceFromMessages } from '@wrongstack/core/utils';
import { useCallback } from 'react';
import type { SessionInterruptController } from './use-session-interrupt-controller.js';

export type RestoreMode = 'files' | 'conversation' | 'both';

/** What a rewind leaves for the screen: the prompt taken back, and the rest. */
export interface RewindOutcome {
  restoredFileCount?: number;
  promptText?: string | undefined;
  conversation?: RewoundConversation | undefined;
}

interface UseSessionRewindOptions {
  agent: Agent;
  sessionsDir?: string | undefined;
  interruptController?: SessionInterruptController | undefined;
  liveDirector: () => Director | null;
  sessionGenerationRef: React.MutableRefObject<number>;
}

export function useSessionRewind({
  agent,
  sessionsDir,
  interruptController,
  liveDirector,
  sessionGenerationRef,
}: UseSessionRewindOptions) {
  // Invalidate late output before stopping every producer that can mutate
  // the session: the foreground leader, autonomy/SDD drivers, and fleet.
  // Rewind and redo both rewrite the journal, so neither may race a turn.
  const stopSessionProducers = useCallback(async () => {
    sessionGenerationRef.current++;
    interruptController?.abortLeader();

    const cleanup: Promise<unknown>[] = [];
    if (interruptController?.waitForIdle) {
      cleanup.push(interruptController.waitForIdle().catch(() => undefined));
    }
    const rewindDir = liveDirector();
    if (rewindDir) cleanup.push(rewindDir.terminateAll().catch(() => undefined));

    if (cleanup.length > 0) {
      let timeout: ReturnType<typeof setTimeout> | undefined;
      const cap = new Promise<void>((resolve) => {
        timeout = setTimeout(resolve, 1500);
        timeout.unref?.();
      });
      try {
        await Promise.race([Promise.allSettled(cleanup).then(() => undefined), cap]);
      } finally {
        if (timeout) clearTimeout(timeout);
      }
    }
  }, [interruptController, liveDirector, sessionGenerationRef]);

  /**
   * Rewind to a checkpoint. Resolves with the text of the prompt it took back
   * and the conversation as it now stands.
   */
  const handleRewindTo = useCallback(
    async (checkpointIndex: number, mode: RestoreMode = 'both'): Promise<RewindOutcome> => {
      const session = agent.ctx.session;
      const sessionId = session.id;
      if (!sessionId) throw new Error('No active session.');
      await stopSessionProducers();
      if (agent.ctx.session !== session) throw new Error('Session changed. Reopen /rewind.');

      const rewinder = new DefaultSessionRewinder(
        sessionsDir ?? '',
        agent.ctx.projectRoot ?? agent.ctx.cwd,
      );
      let promptText: string | undefined;
      let revertedFiles: string[] = [];
      if (mode === 'conversation') {
        promptText = await rewinder.promptAt(sessionId, checkpointIndex);
        if (promptText === undefined)
          throw new Error('Checkpoint prompt not found on the active branch.');
      } else {
        const result = await rewinder.rewindToCheckpoint(sessionId, checkpointIndex);
        if (result.errors.length) {
          throw new Error(
            `Restored ${result.revertedFiles.length} file(s); history unchanged. ${result.errors.join('; ')}`,
          );
        }
        if (mode === 'files') return { restoredFileCount: result.revertedFiles.length };
        revertedFiles = result.revertedFiles;
        promptText = result.promptText;
      }
      if (agent.ctx.session !== session)
        throw new Error('Session changed before history restoration.');
      const applied = await applyRewindToConversation({
        session,
        state: agent.ctx.state,
        sessionsDir: sessionsDir ?? '',
        promptIndex: checkpointIndex,
        revertedFiles,
        meta: agent.ctx.meta,
        onMessagesReplaced: (messages) => rehydrateContextEvidenceFromMessages(agent.ctx, messages),
      });
      return { promptText, conversation: applied.conversation };
    },
    [
      agent.ctx.session,
      agent.ctx.meta,
      sessionsDir,
      agent.ctx.projectRoot,
      agent.ctx.cwd,
      stopSessionProducers,
    ],
  );

  /** `/rewind redo`: undo the newest rewind (null when there is none). */
  const handleRewindRedo = useCallback(async (): Promise<RedoRewindResult | null> => {
    if (!agent.ctx.session.id) return null;
    // "Nothing to redo" must not abort a running turn: only stop the
    // producers once there is a rewind to undo.
    if (!(await agent.ctx.session.peekRedo?.())) return null;
    await stopSessionProducers();
    return redoLastRewind({
      session: agent.ctx.session,
      state: agent.ctx.state,
      sessionsDir: sessionsDir ?? '',
      projectRoot: agent.ctx.projectRoot ?? agent.ctx.cwd,
      meta: agent.ctx.meta,
      onMessagesReplaced: (messages) => rehydrateContextEvidenceFromMessages(agent.ctx, messages),
    });
  }, [agent.ctx, sessionsDir, stopSessionProducers]);

  return { handleRewindTo, handleRewindRedo };
}
