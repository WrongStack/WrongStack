import type { WebSocket } from 'ws';
import type { WSClientMessage } from './types.js';

export interface SddBoardRouteHandlers {
  /** `ws` is the window that asked; a request for one named run is answered only there. */
  handleMessage: (
    msg: { type: string; payload?: Record<string, unknown> },
    ws?: WebSocket,
  ) => Promise<void>;
}

/** Forward any `sdd.board.*` message to the SddBoardWebSocketHandler. */
export async function handleSddBoardRoute(
  ws: WebSocket,
  msg: WSClientMessage,
  handlers: SddBoardRouteHandlers,
): Promise<boolean> {
  if (!msg.type.startsWith('sdd.board.')) return false;
  await handlers.handleMessage(msg as { type: string; payload?: Record<string, unknown> }, ws);
  return true;
}
