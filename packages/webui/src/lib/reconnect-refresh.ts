import type { WSServerMessage } from '@/types';
import { useUIStore } from '../stores';
import { resolvePendingConfirm, resolvePendingFallback, useChatLanes } from '../stores/chat-lanes';
import { useFallbackStore } from '../stores/fallback-store';
import { useUserInputStore } from '../stores/user-input-store';
import type { WrongStackWebSocketClient } from './ws-client';
import { foregroundSessionId, type WsStatus } from './ws-client-utils';

/** How often a page tries again once the client has given up on its own. */
const GAVE_UP_RETRY_MS = 30_000;

/**
 * Take down every prompt this page shows. They belong to runs of a server
 * process that no longer exists: it would never answer, so a question could
 * not even be cancelled and blocked the page until a reload.
 */
function dropPromptsOfEndedServer(): void {
  for (const lane of Object.values(useChatLanes.getState().lanes)) {
    if (lane.pendingConfirm) resolvePendingConfirm(lane.pendingConfirm.id);
    if (lane.pendingFallback) resolvePendingFallback(lane.pendingFallback.requestId);
  }
  useUIStore.getState().hideConfirm();
  useFallbackStore.getState().clear();
  useUserInputStore.getState().reset();
}

/**
 * What a page does when its connection comes back, beyond the frames the
 * server replays: read the settings again, drop prompts of a server that was
 * restarted, and keep trying after the client's own attempts have run out.
 */
export function installReconnectRefresh(ws: WrongStackWebSocketClient): () => void {
  let status: WsStatus = ws.status;
  let openedBefore = false;
  let epoch: string | undefined;
  let awaitingSession = false;
  let retry: ReturnType<typeof setTimeout> | undefined;

  const pullSettings = (): void => {
    ws.getPrefs(foregroundSessionId() ?? undefined);
  };

  const offStatus = ws.onStatus((next) => {
    status = next;
    clearTimeout(retry);
    if (next.state === 'open') {
      // Settings shared by all windows are broadcast without a frame number,
      // so a change made while this page was away is not among the replayed frames.
      if (openedBefore) {
        pullSettings();
        ws.getSystemPrompt();
        awaitingSession = true;
      }
      openedBefore = true;
    } else if (next.state === 'closed' && next.error) {
      // Without an error the page itself disconnected, and stays so.
      retry = setTimeout(() => ws.retryNow(), GAVE_UP_RETRY_MS);
    }
  });

  const offStart = ws.on('session.start', (msg: WSServerMessage) => {
    const payload = msg.payload as { sessionId?: unknown; eventEpoch?: unknown };
    if (typeof payload.eventEpoch === 'string') {
      // The connection's first frame. Prompts that are still open follow it.
      if (epoch !== undefined && payload.eventEpoch !== epoch) dropPromptsOfEndedServer();
      epoch = payload.eventEpoch;
      return;
    }
    // A restarted server opens this tab's session only now; its own settings
    // (autonomy, YOLO) could not be read before.
    if (awaitingSession && payload.sessionId === foregroundSessionId()) {
      awaitingSession = false;
      pullSettings();
    }
  });

  const retryNow = (): void => {
    if (status.state === 'reconnecting' || (status.state === 'closed' && status.error))
      ws.retryNow();
  };
  const onVisible = (): void => {
    if (document.visibilityState === 'visible') retryNow();
  };
  window.addEventListener('online', retryNow);
  document.addEventListener('visibilitychange', onVisible);

  return () => {
    clearTimeout(retry);
    offStatus();
    offStart();
    window.removeEventListener('online', retryNow);
    document.removeEventListener('visibilitychange', onVisible);
  };
}
