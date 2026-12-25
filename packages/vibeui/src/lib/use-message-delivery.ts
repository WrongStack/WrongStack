import {
  isMessageConfirmation,
  MESSAGE_UNCONFIRMED_MS,
  MessageOutbox,
  type OutboxMessage,
  type ProtocolEnvelope,
} from '@wrongstack/webui-protocol';
import { type MutableRefObject, useEffect, useMemo, useRef } from 'react';
import { record, type SessionState } from './session';
import type { Attachment, DraftRequest } from './use-session';

export interface UserMessagePayload extends Record<string, unknown> {
  sessionId: string;
  id: string;
  content: string;
  images?: { data: string; mediaType: string; name: string }[];
}
type Pending = OutboxMessage<UserMessagePayload>;

const UNCONFIRMED = 'The server has not confirmed your message yet.';
const RESENDING = 'Sending your last message again.';
const RETURNED =
  'The connection was lost and your message may not have been processed. It is back in the input; check the conversation before you send it again.';
/** A reconnect resumes the session first; this is how long that may take. */
const RESUME_WAIT_MS = 35_000;

/**
 * Follows a sent message until the server confirms it, and sends it again
 * after a reconnect when that is safe (see `MessageOutbox`). Otherwise the text
 * goes back to the conversation it was written in.
 */
export function useMessageDelivery(options: {
  current: MutableRefObject<SessionState>;
  ownedRuns: MutableRefObject<Map<string, string>>;
  send: (type: string, payload?: Record<string, unknown>) => boolean;
  update: (fn: (state: SessionState) => SessionState) => void;
  setDraftRequest: (request: DraftRequest) => void;
}) {
  const { current, ownedRuns, send, update, setDraftRequest } = options;
  const outbox = useRef(new MessageOutbox<UserMessagePayload>());
  const supported = useRef(false);
  /** Messages to send again once their session has been resumed. */
  const due = useRef<Pending[]>([]);
  const timers = useRef(new Set<ReturnType<typeof setTimeout>>());
  useEffect(() => {
    const pending = timers.current;
    return () => {
      for (const timer of pending) clearTimeout(timer);
      pending.clear();
    };
  }, []);

  return useMemo(() => {
    const later = (fn: () => void, ms: number) => {
      const timer = setTimeout(() => {
        timers.current.delete(timer);
        fn();
      }, ms);
      timers.current.add(timer);
    };
    const giveBack = (messages: Pending[]) => {
      const last = messages.at(-1);
      if (!last) return;
      const own = messages.filter((message) => message.sessionId === last.sessionId);
      for (const message of messages) outbox.current.forget(message.id);
      setDraftRequest({
        id: `returned-${last.id}`,
        sessionId: last.sessionId,
        text: own.map((message) => message.payload.content).join('\n\n'),
        images: own.flatMap((message) =>
          (message.payload.images ?? []).map(
            (image, i): Attachment => ({ ...image, id: `${message.id}-${i}` }),
          ),
        ),
      });
      update((state) => ({ ...state, notice: RETURNED }));
    };
    const resendDue = () => {
      const messages = due.current;
      due.current = [];
      // Another conversation is on screen now: do not start a run behind it.
      giveBack(messages.filter((message) => message.sessionId !== current.current.id));
      for (const message of messages) {
        if (message.sessionId !== current.current.id) continue;
        if (!outbox.current.isWaiting(message.id)) continue;
        if (!send('user_message', message.payload)) continue;
        ownedRuns.current.set(message.sessionId, message.id);
        update((state) => ({ ...state, running: true, runOutcome: null, notice: RESENDING }));
      }
    };
    return {
      /** Prepare one outgoing message. Call `sent` once the socket has taken it. */
      prepare: (payload: UserMessagePayload): UserMessagePayload =>
        supported.current ? { ...payload, requestId: payload.id } : payload,
      sent: (payload: UserMessagePayload) => {
        if (!supported.current) return;
        const { id, sessionId } = payload;
        outbox.current.sent({ id, sessionId, payload, sentAt: Date.now() });
        later(() => {
          if (outbox.current.isWaiting(id) && current.current.id === sessionId)
            update((state) => (state.notice ? state : { ...state, notice: UNCONFIRMED }));
        }, MESSAGE_UNCONFIRMED_MS);
      },
      /** Every frame goes through here first. True when nobody else needs it. */
      receive: (frame: ProtocolEnvelope): boolean => {
        const p = record(frame.payload);
        if (frame.type === 'session.start' && Array.isArray(p.protocolCapabilities))
          supported.current = p.protocolCapabilities.includes('session.user-dedupe');
        const { answered, repeated, resend, returned } = outbox.current.receive(frame);
        if (answered) {
          update((state) => ({
            ...state,
            notice: [UNCONFIRMED, RESENDING].includes(state.notice) ? '' : state.notice,
            // The resumed transcript was built before the server had this message.
            messages:
              repeated ||
              frame.type === 'error' ||
              state.id !== answered.sessionId ||
              state.messages.some((message) => message.id === answered.id)
                ? state.messages
                : [
                    ...state.messages,
                    {
                      id: answered.id,
                      role: 'user' as const,
                      text: answered.payload.content,
                      images: (answered.payload.images ?? []).map(({ data, mediaType }) => ({
                        data,
                        mediaType,
                      })),
                    },
                  ],
          }));
        }
        giveBack(returned);
        if (resend.length) {
          due.current = resend;
          later(() => {
            if (due.current === resend) {
              due.current = [];
              giveBack(resend);
            }
          }, RESUME_WAIT_MS);
        } else if (frame.type === 'session.start' && due.current.length) {
          // After the caller has shown the resumed session.
          later(resendDue, 0);
        }
        return isMessageConfirmation(frame);
      },
    };
  }, [current, ownedRuns, send, update, setDraftRequest]);
}
