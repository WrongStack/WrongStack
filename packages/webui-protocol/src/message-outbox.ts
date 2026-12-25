/**
 * The messages a page has sent and not seen confirmed yet.
 *
 * A socket can accept a message and never deliver it: the machine slept, the
 * network changed, the server died. Against a host that advertises
 * `session.user-dedupe` (`session.prompt-queue-dedupe` for a queued prompt) the
 * page sends each message with a `requestId`, keeps
 * it here until the host answers, and after a reconnect sends it again. The
 * host starts a turn once per id, so a message that had arrived is only
 * confirmed again.
 *
 * That memory belongs to one server process (`eventEpoch`). Behind another
 * process, or after too long, a second copy could repeat work the first one
 * did, or answer a question that has moved on: the text goes back to the user.
 */
export interface OutboxMessage<Payload> {
  id: string;
  sessionId: string;
  payload: Payload;
  sentAt: number;
}

export interface OutboxChanges<Payload> {
  /** The host answered: it took the message, or refused it with an `error`. */
  answered: OutboxMessage<Payload> | null;
  /** The host had already taken an earlier copy. */
  repeated: boolean;
  /** To send again, in order. They stay here until they are answered. */
  resend: OutboxMessage<Payload>[];
  /** Not to be sent again: give the text back and say so. */
  returned: OutboxMessage<Payload>[];
}

export const MESSAGE_RESEND_WINDOW_MS = 2 * 60_000;
/** How long a message may stay unanswered before the page says so. */
export const MESSAGE_UNCONFIRMED_MS = 5_000;

const MAX_WAITING = 50;

export class MessageOutbox<Payload> {
  private readonly waiting = new Map<string, OutboxMessage<Payload>>();
  private epoch: string | undefined;

  constructor(private readonly resendWindowMs = MESSAGE_RESEND_WINDOW_MS) {}

  sent(message: OutboxMessage<Payload>): void {
    this.waiting.set(message.id, message);
    // A Map keeps the order of insertion, so the first extra ones are the oldest.
    for (const id of [...this.waiting.keys()].slice(0, -MAX_WAITING)) this.waiting.delete(id);
  }

  isWaiting(id: string): boolean {
    return this.waiting.has(id);
  }

  /** Stop waiting for one message, for example because its conversation was closed. */
  forget(id: string): void {
    this.waiting.delete(id);
  }

  /** Every frame of the connection goes through here, before the page filters it. */
  receive(frame: { type: string; payload?: unknown }, now = Date.now()): OutboxChanges<Payload> {
    const changes: OutboxChanges<Payload> = {
      answered: null,
      repeated: false,
      resend: [],
      returned: [],
    };
    const payload = frame.payload;
    if (typeof payload !== 'object' || payload === null) return changes;
    const p = payload as Record<string, unknown>;
    if (frame.type === 'session.start' && typeof p['eventEpoch'] === 'string') {
      const sameProcess = this.epoch === p['eventEpoch'];
      this.epoch = p['eventEpoch'];
      for (const message of [...this.waiting.values()]) {
        if (sameProcess && now - message.sentAt <= this.resendWindowMs) {
          changes.resend.push(message);
        } else {
          this.waiting.delete(message.id);
          changes.returned.push(message);
        }
      }
      return changes;
    }
    const answers =
      frame.type === 'error' ||
      frame.type === 'run.result' ||
      // The list after a `queue.add` that carried this id.
      frame.type === 'queue.state' ||
      frame.type === 'mailbox.sent' ||
      (frame.type === 'key.operation_result' && p['phase'] === 'user_message');
    const id = p['requestId'];
    if (!answers || typeof id !== 'string') return changes;
    changes.answered = this.waiting.get(id) ?? null;
    changes.repeated = p['repeated'] === true;
    this.waiting.delete(id);
    return changes;
  }
}

/** Whether a frame only confirms a user message, which needs no notice of its own. */
export function isMessageConfirmation(frame: { type: string; payload?: unknown }): boolean {
  if (frame.type !== 'key.operation_result') return false;
  const p = frame.payload as { phase?: unknown; success?: unknown } | null | undefined;
  return p?.phase === 'user_message' && p.success === true;
}
