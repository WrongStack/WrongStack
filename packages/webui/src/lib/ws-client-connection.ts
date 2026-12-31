import { toErrorMessage } from '@wrongstack/core/utils/error';
import {
  DEFAULT_SURFACE_CONNECTION_CONFIG,
  decodeProtocolFrame,
  planConnectionReconnect,
  resetConnection,
  type SurfaceConnectionState,
  stopConnection,
} from '@wrongstack/webui-protocol';
import type { WSServerMessage } from '../types';
import type { WsStatus } from './ws-client-utils';

export interface SocketLifecycleCallbacks {
  isCurrentGeneration: () => boolean;
  onOpen: () => void;
  onMessage: (msg: WSServerMessage) => void;
  onError: (lastError: string) => void;
  onClose: (reasonText: string | undefined, isInitialFailure: boolean) => void;
  onTimeout: () => void;
}

const HEARTBEAT_MS = 20_000;
/** Unanswered pings after which the server counts as gone. */
const MAX_UNANSWERED_PINGS = 3;

/**
 * Bind standard WebSocket lifecycle handlers (open, message, error, close)
 * with generation check and connection timeout.
 */
export function bindSocketLifecycle(
  ws: WebSocket,
  callbacks: SocketLifecycleCallbacks,
  timeoutMs = 30_000,
): { cancelTimeout: () => void } {
  let established = false;
  const timer = setTimeout(() => {
    // A socket replaced while its connect timeout was pending no longer owns
    // this client. Every event handler below checks the generation; the timer
    // must too, or a late timeout closes the stale socket and reports a
    // failure/schedules a reconnect for the socket that is already current.
    if (!callbacks.isCurrentGeneration()) return;
    try {
      ws.close();
    } catch {
      // ignore
    }
    callbacks.onTimeout();
  }, timeoutMs);

  // A superseded socket must release its own connect timeout as soon as any
  // event proves it is stale. Otherwise a late open leaves a live timer for
  // the rest of the connect window, even though its callback is inert.
  const stale = (): boolean => {
    if (callbacks.isCurrentGeneration()) return false;
    clearTimeout(timer);
    clearInterval(heartbeat);
    return true;
  };

  // After a sleep or a network change a socket can stay OPEN although nothing
  // reaches the server any more: messages were accepted and lost. Pings are
  // counted, not timed, so waking up does not drop a socket that still works.
  let heartbeat: ReturnType<typeof setInterval> | undefined;
  let unansweredPings = 0;
  const beat = (): void => {
    if (stale()) return;
    if (unansweredPings < MAX_UNANSWERED_PINGS) {
      unansweredPings += 1;
      try {
        ws.send(JSON.stringify({ type: 'ping' }));
      } catch {
        // Closing: the close event reports it.
      }
      return;
    }
    // Do not wait for its close event: without a peer that takes minutes.
    clearInterval(heartbeat);
    ws.onclose = null;
    ws.onmessage = null;
    ws.onerror = null;
    try {
      ws.close();
    } catch {
      // ignore
    }
    callbacks.onClose('The server stopped answering', false);
  };

  ws.onopen = () => {
    if (stale()) return;
    clearTimeout(timer);
    established = true;
    heartbeat = setInterval(beat, HEARTBEAT_MS);
    callbacks.onOpen();
  };

  ws.onmessage = (event) => {
    if (stale()) return;
    unansweredPings = 0;
    const decoded = decodeProtocolFrame(String(event.data), 'server');
    if (decoded.ok) {
      callbacks.onMessage(decoded.message as WSServerMessage);
    } else {
      console.error(
        JSON.stringify({
          level: 'error',
          event: 'ws_client.message_rejected',
          code: decoded.issue.code,
          message: decoded.issue.message,
          timestamp: new Date().toISOString(),
        }),
      );
    }
  };

  ws.onerror = (error) => {
    if (stale()) return;
    console.error(
      JSON.stringify({
        level: 'error',
        event: 'ws_client.error',
        message: toErrorMessage(error),
        timestamp: new Date().toISOString(),
      }),
    );
    const errText = 'Connection error (see browser devtools)';
    if (!established) {
      clearTimeout(timer);
      callbacks.onError(errText);
    }
  };

  ws.onclose = (ev) => {
    if (stale()) return;
    clearInterval(heartbeat);
    if (!established) {
      clearTimeout(timer);
      const reason = ev.reason || `Closed with code ${ev.code}`;
      callbacks.onClose(reason, true);
      return;
    }
    let reasonText: string | undefined;
    if (ev.reason) {
      reasonText = `${ev.reason} (code ${ev.code})`;
    } else if (ev.code !== 1000) {
      reasonText = `Closed with code ${ev.code}`;
    }
    callbacks.onClose(reasonText, false);
  };

  return { cancelTimeout: () => clearTimeout(timer) };
}

export function planReconnectHelper(
  state: SurfaceConnectionState,
  maxReconnectAttempts: number,
  queueLimit: number,
): { state: SurfaceConnectionState; plan: ReturnType<typeof planConnectionReconnect>['plan'] } {
  const reconnect = planConnectionReconnect(state, {
    ...DEFAULT_SURFACE_CONNECTION_CONFIG,
    maxReconnectAttempts,
    queueLimit,
  });
  return { state: reconnect.state, plan: reconnect.plan };
}

export function retryNowHelper(
  statusState: string,
  reconnectTimer: ReturnType<typeof setTimeout> | null,
  connectionState: SurfaceConnectionState,
  connectFn: () => Promise<void>,
): {
  reconnectTimer: ReturnType<typeof setTimeout> | null;
  connectionState: SurfaceConnectionState;
} {
  if (statusState === 'open') {
    return { reconnectTimer, connectionState };
  }
  if (reconnectTimer) {
    clearTimeout(reconnectTimer);
  }
  const nextState = resetConnection(connectionState);
  void connectFn().catch((err) =>
    console.warn(
      JSON.stringify({
        level: 'warn',
        event: 'ws_client.reconnect_failed',
        message: toErrorMessage(err),
        timestamp: new Date().toISOString(),
      }),
    ),
  );
  return { reconnectTimer: null, connectionState: nextState };
}

export interface WsReconnectHost {
  connectionState: SurfaceConnectionState;
  reconnectTimer: ReturnType<typeof setTimeout> | null;
  lastErrorText: string | undefined;
  setStatus(status: WsStatus): void;
  connect(): Promise<void>;
}

/** Reconnect against live host state, including a disconnect while waiting. */
export function attemptReconnectHelper(
  host: WsReconnectHost,
  config: { queueLimit: number; maxReconnectAttempts: number; shouldReconnect: () => boolean },
): void {
  if (host.reconnectTimer !== null) {
    clearTimeout(host.reconnectTimer);
    host.reconnectTimer = null;
  }
  if (!config.shouldReconnect()) {
    host.connectionState = stopConnection(host.connectionState);
    host.reconnectTimer = null;
    host.setStatus({ state: 'closed', error: host.lastErrorText ?? 'Disconnected' });
    return;
  }
  const reconnect = planReconnectHelper(
    host.connectionState,
    config.maxReconnectAttempts,
    config.queueLimit,
  );
  host.connectionState = reconnect.state;
  if (!reconnect.plan) {
    host.reconnectTimer = null;
    host.setStatus({ state: 'closed', error: host.lastErrorText ?? 'Disconnected' });
    return;
  }
  host.setStatus({
    state: 'reconnecting',
    attempt: reconnect.plan.attempt,
    nextRetryAt: reconnect.plan.retryAt,
    lastError: host.lastErrorText,
  });

  host.reconnectTimer = setTimeout(async () => {
    host.reconnectTimer = null;
    if (config.shouldReconnect()) {
      try {
        await host.connect();
      } catch (err) {
        console.error(
          JSON.stringify({
            level: 'error',
            event: 'ws_client.reconnect_failed',
            message: toErrorMessage(err),
            timestamp: new Date().toISOString(),
          }),
        );
      }
    }
  }, reconnect.plan.delayMs);
}
