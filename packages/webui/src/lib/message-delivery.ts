import {
  MESSAGE_UNCONFIRMED_MS,
  MessageOutbox,
  type OutboxMessage,
} from '@wrongstack/webui-protocol';
import type { ImageAttachment } from '@/components/ChatInput/image-attachments';
import { toast } from '@/components/Toaster';
import { i18n } from '@/i18n';
import { safeId } from '@/lib/utils';
import type { WSClientMessage, WSServerMessage } from '@/types';
import { chatLane, hasLane } from '../stores/chat-lanes';
import type { ChatMessage } from '../stores/types';

/**
 * What the user writes in the composer: a message that starts a turn, a prompt
 * for the session's queue on the server, or a note to the run that is going.
 */
type Tracked = Extract<WSClientMessage, { type: 'user_message' | 'queue.add' | 'mailbox.send' }>;
type MessagePayload = Extract<Tracked, { type: 'user_message' }>['payload'];
type QueuePayload = Extract<Tracked, { type: 'queue.add' }>['payload'];
type NotePayload = Extract<Tracked, { type: 'mailbox.send' }>['payload'];
type Capable = { isConnected: boolean; supportsCapability(capability: string): boolean };

/** What of the connection this module uses; `ws-client` itself imports this module. */
interface DeliveryConnection {
  send(message: WSClientMessage): boolean;
  on<K extends WSServerMessage['type']>(
    type: K,
    handler: (message: Extract<WSServerMessage, { type: K }>) => void,
  ): () => void;
}

/** One page has one connection, so one outbox. */
const outbox = new MessageOutbox<Tracked>();

/**
 * The last messages this page wrote, by id, with their text. The composer adds
 * their bubbles itself, without the id, so the server's copy for the other
 * windows is known by this.
 */
const written = new Map<string, string>();

export function wasWrittenHere(id: string): boolean {
  return written.has(id);
}

/** It waits for the running turn instead: `queue.drained` shows it where it belongs. */
export function takeBubbleBack(sessionId: string, id: string): void {
  const text = written.get(id);
  if (text === undefined || !hasLane(sessionId)) return;
  written.delete(id);
  const lane = chatLane(sessionId);
  const own =
    lane.messages.find((m) => m.id === id) ??
    lane.messages.findLast((m) => m.role === 'user' && m.content === text);
  if (own)
    lane.setMessages(
      lane.messages.filter((m) => m !== own),
      { preserveLiveStream: true },
    );
}

type TextReceiver = (sessionId: string, text: string, images: ImageAttachment[]) => void;
const receivers = new Set<TextReceiver>();

/** The composer registers here to get back what was in a message that was not delivered. */
export function onTextReturned(receiver: TextReceiver): () => void {
  receivers.add(receiver);
  return () => receivers.delete(receiver);
}

function textOf({ type, payload }: Tracked): string {
  if (type === 'queue.add') return payload.text;
  return type === 'mailbox.send' ? payload.body : payload.content;
}

function imagesOf(message: OutboxMessage<Tracked>): ImageAttachment[] {
  if (message.payload.type === 'mailbox.send') return [];
  return (message.payload.payload.images ?? []).map((image, i) => {
    const mediaType = image.mediaType ?? 'image/png';
    return {
      id: `${message.id}-${i}`,
      dataUrl: `data:${mediaType};base64,${image.data}`,
      mediaType,
      bytes: Math.floor((image.data.length * 3) / 4),
      ...(image.name ? { name: image.name } : {}),
    };
  });
}

/** The bubble of a sent message. Some callers add it without the id of the request. */
function bubbleOf(message: OutboxMessage<Tracked>): ChatMessage | undefined {
  // A queued prompt has no bubble until the server starts its turn.
  if (message.payload.type === 'queue.add' || !hasLane(message.sessionId)) return undefined;
  const { messages } = chatLane(message.sessionId);
  const text = textOf(message.payload);
  return (
    messages.find((m) => m.id === message.id) ??
    messages.findLast((m) => m.role === 'user' && m.content === text)
  );
}

function mark(message: OutboxMessage<Tracked>, status: ChatMessage['status']): void {
  const bubble = bubbleOf(message);
  if (bubble && bubble.status !== status)
    chatLane(message.sessionId).updateMessage(bubble.id, { status });
}

function follow(id: string, sessionId: string, payload: Tracked): void {
  const message = { id, sessionId, payload, sentAt: Date.now() };
  outbox.sent(message);
  setTimeout(() => {
    if (!outbox.isWaiting(id)) return;
    if (payload.type === 'queue.add') toast.info(i18n.t('chat:input.messageUnconfirmed'));
    else mark(message, 'unconfirmed');
  }, MESSAGE_UNCONFIRMED_MS);
}

/**
 * Follow one outgoing message until the server confirms it. Against a server
 * that cannot tell a repeat from a new message, or while the message only goes
 * into the offline queue, nothing changes.
 */
export function trackDelivery(client: Capable, payload: MessagePayload): MessagePayload {
  written.set(payload.id, payload.content);
  const oldest = written.size > 200 ? written.keys().next().value : undefined;
  if (oldest !== undefined) written.delete(oldest);
  if (!payload.sessionId || !client.isConnected) return payload;
  if (!client.supportsCapability('session.user-dedupe')) return payload;
  const tracked = { ...payload, requestId: payload.id };
  follow(payload.id, payload.sessionId, { type: 'user_message', payload: tracked });
  return tracked;
}

/** Hand a prompt to the server's queue and follow it the same way. False when it was not sent. */
export function trackQueuedPrompt(
  client: Capable & { send(message: WSClientMessage): boolean },
  payload: QueuePayload & { sessionId: string },
): boolean {
  if (!client.supportsCapability('session.prompt-queue-dedupe'))
    return client.send({ type: 'queue.add', payload });
  const requestId = safeId();
  const message: Tracked = { type: 'queue.add', payload: { ...payload, requestId } };
  if (!client.send(message)) return false;
  follow(requestId, payload.sessionId, message);
  return true;
}

/** Follow a note to the running agent; other mail has its own view of what was sent. */
export function trackNote(client: Capable, payload: NotePayload): NotePayload {
  if (payload.type !== 'btw' || !payload.sessionId || !client.isConnected) return payload;
  if (!client.supportsCapability('session.user-dedupe')) return payload;
  const tracked = { ...payload, idempotencyKey: payload.requestId };
  follow(payload.requestId, payload.sessionId, { type: 'mailbox.send', payload: tracked });
  return tracked;
}

function giveBack(message: OutboxMessage<Tracked>): void {
  // Its tab was closed: there is nowhere to put the text, and nobody waits for it.
  if (!hasLane(message.sessionId)) return;
  mark(message, 'failed');
  if (message.payload.type === 'user_message') chatLane(message.sessionId).setLoading(false);
  const images = imagesOf(message);
  for (const receiver of receivers) receiver(message.sessionId, textOf(message.payload), images);
}

/** Resend, confirm or give back messages as the connection reports. */
export function installMessageDelivery(ws: DeliveryConnection): () => void {
  const receive = (frame: WSServerMessage): void => {
    const { answered, repeated, resend, returned } = outbox.receive(frame);
    if (answered?.payload.type === 'queue.add') {
      // Refused, for example because the queue is full. The error says why.
      if (frame.type === 'error') giveBack(answered);
    } else if (frame.type === 'mailbox.sent' && answered && !frame.payload.success) {
      giveBack(answered);
      toast.error(frame.payload.error ?? i18n.t('chat:input.messageReturned'));
    } else if (answered && frame.type === 'key.operation_result' && frame.payload.queued) {
      takeBubbleBack(answered.sessionId, answered.id);
    } else if (answered) {
      const bubble = bubbleOf(answered);
      const refused = frame.type === 'error' && frame.payload.phase === 'user_message';
      if (refused) mark(answered, 'failed');
      else if (bubble?.status === 'unconfirmed') mark(answered, undefined);
      // The transcript was rebuilt without it, because the server only has it now.
      else if (!bubble && !repeated && frame.type !== 'error' && hasLane(answered.sessionId)) {
        chatLane(answered.sessionId).addMessage({
          id: answered.id,
          role: 'user',
          content: textOf(answered.payload),
        });
      }
    }
    for (const message of resend) {
      if (hasLane(message.sessionId)) ws.send(message.payload);
      else outbox.forget(message.id);
    }
    for (const message of returned) giveBack(message);
    if (returned.some((message) => hasLane(message.sessionId)))
      toast.error(i18n.t('chat:input.messageReturned'));
  };
  const offs = (
    [
      'session.start',
      'key.operation_result',
      'run.result',
      'queue.state',
      'mailbox.sent',
      'error',
    ] as const
  ).map((type) => ws.on(type, receive));
  return () => {
    for (const off of offs) off();
  };
}
