import type { WebSocket } from 'ws';
import type { TurnPayload } from './conversation-turn-input.js';
import { correlatedReply } from './correlated-reply.js';
import type { SessionPromptQueue } from './session-prompt-queue.js';
import type { WSClientMessage } from './types.js';
import {
  messageAccepted,
  showToSession,
  UserMessageDeliveries,
} from './user-message-deliveries.js';
import { withRequestId } from './ws-utils.js';

type OutboundMessage = { type: string; payload: unknown };

/** `user_message`: start its turn, or keep it until the running one has ended. */
export function createUserMessageRoute(deps: {
  ctx: {
    send(ws: WebSocket, message: OutboundMessage): void;
    broadcast?: ((message: OutboundMessage) => void) | undefined;
    onUserMessage?: ((sessionId: string) => (() => void) | undefined) | undefined;
  };
  /** Answers the page itself when the message is for a session that is not here. */
  accepts(ws: WebSocket, msg: WSClientMessage, phase: string): boolean;
  sessionOf(msg: WSClientMessage): string;
  runTurn(turn: {
    ws: WebSocket;
    originSessionId: string;
    payload: TurnPayload;
    onSettled(started: boolean): void;
    onBusy?: (() => Promise<boolean>) | undefined;
  }): Promise<void>;
  queue: SessionPromptQueue;
}): (ws: WebSocket, msg: WSClientMessage) => Promise<void> {
  const { ctx, queue } = deps;
  const deliveries = new UserMessageDeliveries();

  /**
   * A page counts itself idle when the final answer arrives, before the run
   * lets go of its lock; and a window may not know of the run yet. What the
   * person wrote then runs next. False when the queue does not take it.
   */
  const keep = async (
    sessionId: string,
    { content, images, journalRaw, freshContext, imageBase64 }: TurnPayload,
    requestId: string,
  ): Promise<boolean> => {
    // The queue carries neither; the page is told and keeps the message.
    if (freshContext === true || imageBase64) return false;
    try {
      const added = await queue.add(sessionId, {
        text: typeof content === 'string' ? content : '',
        ...(images ? { images } : {}),
        ...(typeof journalRaw === 'string' ? { journalRaw } : {}),
        requestId,
      });
      return added.ok;
    } catch {
      return false;
    }
  };

  return async (ws, msg) => {
    const requestId = withRequestId(msg.payload, {}).requestId;
    if (requestId) ws = correlatedReply(ws, msg.payload, ['error', 'key.operation_result']).socket;
    if (!deps.accepts(ws, msg, 'user_message')) return;
    const payload = (msg.payload ?? {}) as TurnPayload;
    const sessionId = deps.sessionOf(msg);
    const start = async (
      settle?: (started: boolean | 'started' | 'queued') => void,
    ): Promise<void> => {
      // Counted as pending user input until the turn claimed (or was refused)
      // its run lock, so an auto-wake cannot slip in between a submit and its
      // run while setup waits on the transition gate.
      let release: (() => void) | undefined;
      try {
        release = ctx.onUserMessage?.(sessionId);
      } catch {
        release = undefined;
      }
      await deps.runTurn({
        ws,
        originSessionId: sessionId,
        payload,
        onSettled: (started) => {
          release?.();
          settle?.(started);
          if (started) showToSession(ctx.broadcast, sessionId, payload);
          if (started && requestId) ctx.send(ws, messageAccepted(requestId));
        },
        // Without a request id the page could not take its bubble back.
        ...(requestId
          ? {
              onBusy: async () => {
                if (!(await keep(sessionId, payload, requestId))) return false;
                settle?.('queued');
                ctx.send(ws, messageAccepted(requestId, { queued: true }));
                return true;
              },
            }
          : {}),
      });
    };
    if (!requestId) return start();
    const delivery = await deliveries.once(sessionId, requestId, start);
    if (delivery === 'repeated') {
      ctx.send(ws, messageAccepted(requestId, { repeated: true }));
    } else if (delivery === 'repeated_queued') {
      ctx.send(ws, messageAccepted(requestId, { repeated: true, queued: true }));
    }
  };
}
