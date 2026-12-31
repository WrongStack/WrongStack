import type {
  ContextDebugPayload,
  ContextFeed,
} from '@wrongstack/project-surfaces/context/context-host';
import { useShallow } from 'zustand/react/shallow';
import { agentBelongsToSession } from '@/lib/agent-session';
import { safeId } from '@/lib/utils';
import { getWSClient } from '@/lib/ws-client';
import {
  useActiveSessionId,
  useConfigStore,
  useFleetStore,
  useSessionStore,
  useUIStore,
} from '@/stores';
import { useSystemPromptStore } from '@/stores/system-prompt-store';
import { ContextMemoryMonitor } from '../ContextMemoryMonitor';
import { MemoryLifecycleTrace } from './MemoryLifecycleTrace';

/** How long the dashboard waits for the engine's breakdown. */
const DEBUG_TIMEOUT_MS = 5000;

function ContextMemoryPanels() {
  return (
    <div className="space-y-4">
      <ContextMemoryMonitor />
      <MemoryLifecycleTrace />
    </div>
  );
}

/**
 * Asks the engine for the foreground tab's breakdown. Addressed at that tab: unaddressed, the
 * server answers from whichever session it points at, and a reply meant for another tab would
 * land here.
 */
function requestDebug(signal: AbortSignal): Promise<ContextDebugPayload> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) {
      reject(new Error('The context request was cancelled.'));
      return;
    }
    const ws = getWSClient(useConfigStore.getState().wsUrl);
    if (!ws?.send) {
      reject(new Error('WebSocket not connected'));
      return;
    }
    const requestId = `context-dashboard:${safeId()}`;
    const payload = ws.withSession({ requestId });
    let timeoutId: ReturnType<typeof setTimeout> | undefined;
    const finish = () => {
      if (timeoutId !== undefined) clearTimeout(timeoutId);
      unsubscribe();
      signal.removeEventListener('abort', abort);
    };
    const abort = () => {
      finish();
      reject(new Error('The context request was cancelled.'));
    };
    const unsubscribe = ws.on('context.debug', (message: { type: string; payload?: unknown }) => {
      if (message.type !== 'context.debug') return;
      const reply = message.payload as
        | (ContextDebugPayload & { sessionId?: string; requestId?: string })
        | undefined;
      if (
        reply?.requestId !== requestId ||
        (payload.sessionId && reply.sessionId !== payload.sessionId)
      )
        return;
      finish();
      resolve(reply);
    });
    timeoutId = setTimeout(() => {
      finish();
      reject(new Error('No response from server'));
    }, DEBUG_TIMEOUT_MS);
    signal.addEventListener('abort', abort, { once: true });
    ws.send({ type: 'context.debug', payload }, { echoToChat: false, requestId });
  });
}

/** The context dashboard on the WebUI's foreground tab, its stores and its socket. */
export const webuiContextFeed: ContextFeed = {
  useSessionId: () => useActiveSessionId(),
  useSession: () => {
    const info = useSystemPromptStore((s) => s.info);
    const data = useSessionStore(
      useShallow((s) => ({
        lastInputTokens: s.lastInputTokens,
        maxContext: s.maxContext,
        model: s.session?.model ?? '',
        provider: s.session?.provider ?? '',
        mode: s.mode,
        contextMode: s.contextMode,
        startTime: s.startTime,
        iteration: s.iteration,
        projectName: s.projectName ?? '',
        cwd: s.cwd ?? '',
      })),
    );
    return { ...data, systemPromptInfo: info ?? undefined };
  },
  // This tab's agents only: other tabs' tokens belong to their own dashboards.
  useAgents: () => {
    const sessionId = useActiveSessionId();
    return useFleetStore(
      useShallow((s) =>
        [...s.agents.values()].filter((a) => agentBelongsToSession(a.sessionId, sessionId)),
      ),
    );
  },
  useConnectionKey: () => useConfigStore((s) => s.wsUrl),
  requestDebug,
  Memory: ContextMemoryPanels,
  back: () => useUIStore.getState().setCurrentView('chat'),
};
