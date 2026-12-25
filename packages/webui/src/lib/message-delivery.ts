import {
  MESSAGE_UNCONFIRMED_MS,
  MessageOutbox,
  type OutboxMessage,
} from '@wrongstack/webui-protocol';
import { toast } from '@/components/Toaster';
import { i18n } from '@/i18n';
import type { WSClientMessage, WSServerMessage } from '@/types';
import { chatLane, hasLane } from '../stores/chat-lanes';
import type { ChatMessage } from '../stores/types';
import type { WrongStackWebSocketClient } from './ws-client';

type MessagePayload = Extract<WSClientMessage, { type: 'user_message' }>['payload'];

/** One page has one connection, so one outbox. */
const outbox = new MessageOutbox<MessagePayload>();

type TextReceiver = (sessionId: string, text: string) => void;
const receivers = new Set<TextReceiver>();

/** The composer registers here to get back the text of a message that was not delivered. */
export function onTextReturned(receiver: TextReceiver): () => void {
  receivers.add(receiver);
  return () => receivers.delete(receiver);
}

/** The bubble of a sent message. Some callers add it without the id of the request. */
function bubbleOf(message: OutboxMessage<MessagePayload>): ChatMessage | undefined {
  if (!hasLane(message.sessionId)) return undefined;
  const { messages } = chatLane(message.sessionId);
  return (
    messages.find((m) => m.id === message.id) ??
    messages.findLast((m) => m.role === 'user' && m.content === message.payload.content)
  );
}

function mark(message: OutboxMessage<MessagePayload>, status: ChatMessage['status']): void {
  const bubble = bubbleOf(message);
  if (bubble && bubble.status !== status)
    chatLane(message.sessionId).updateMessage(bubble.id, { status });
}

/**
 * Follow one outgoing message until the server confirms it. Against a server
 * that cannot tell a repeat from a new message, or while the message only goes
 * into the offline queue, nothing changes.
 */
export function trackDelivery(
  client: { isConnected: boolean; supportsCapability(capability: string): boolean },
  payload: MessagePayload,
): MessagePayload {
  if (!payload.sessionId || !client.isConnected) return payload;
  if (!client.supportsCapability('session.user-dedupe')) return payload;
  const tracked = { ...payload, requestId: payload.id };
  const message = {
    id: payload.id,
    sessionId: payload.sessionId,
    payload: tracked,
    sentAt: Date.now(),
  };
  outbox.sent(message);
  setTimeout(() => {
    if (outbox.isWaiting(message.id)) mark(message, 'unconfirmed');
  }, MESSAGE_UNCONFIRMED_MS);
  return tracked;
}

function giveBack(message: OutboxMessage<MessagePayload>): void {
  // Its tab was closed: there is nowhere to put the text, and nobody waits for it.
  if (!hasLane(message.sessionId)) return;
  mark(message, 'failed');
  chatLane(message.sessionId).setLoading(false);
  for (const receiver of receivers) receiver(message.sessionId, message.payload.content);
  toast.error(i18n.t('chat:input.messageReturned'));
}

/** Resend, confirm or give back messages as the connection reports. */
export function installMessageDelivery(ws: WrongStackWebSocketClient): () => void {
  const receive = (frame: WSServerMessage): void => {
    const { answered, repeated, resend, returned } = outbox.receive(frame);
    if (answered) {
      const bubble = bubbleOf(answered);
      if (bubble?.status === 'unconfirmed') mark(answered, undefined);
      // The transcript was rebuilt without it, because the server only has it now.
      else if (!bubble && !repeated && frame.type !== 'error' && hasLane(answered.sessionId)) {
        chatLane(answered.sessionId).addMessage({
          id: answered.id,
          role: 'user',
          content: answered.payload.content,
        });
      }
    }
    for (const message of resend) {
      if (hasLane(message.sessionId)) ws.send({ type: 'user_message', payload: message.payload });
      else outbox.forget(message.id);
    }
    for (const message of returned) giveBack(message);
  };
  const offs = (['session.start', 'key.operation_result', 'run.result', 'error'] as const).map(
    (type) => ws.on(type, receive),
  );
  return () => {
    for (const off of offs) off();
  };
}
