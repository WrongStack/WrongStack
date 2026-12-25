import type { WSSessionUserMessage } from '@wrongstack/webui-protocol';

/**
 * Which user messages this host has already taken, by the id the page gave
 * them.
 *
 * A page whose connection died cannot know whether its last message arrived,
 * so it sends it again on the new connection. The id makes that safe: a
 * message that already started its turn is only confirmed again, on whichever
 * connection or resumed session asks. One that was refused started nothing and
 * may be sent again. The memory lasts as long as the process; a page that
 * finds another process behind its address does not resend.
 */
const MAX_REMEMBERED = 1_000;

export type DeliveryOutcome = 'started' | 'queued' | false;

export class UserMessageDeliveries {
  /** Resolves `'started'`/`'queued'` once accepted, or `false` if refused. */
  private readonly taken = new Map<string, Promise<DeliveryOutcome>>();

  /**
   * Run `start` for a message seen for the first time. `start` reports through
   * `settle` whether the turn began (`true`/`'started'`) or was queued while
   * busy (`'queued'`). Answers `'repeated'` / `'repeated_queued'` when an
   * earlier copy was already accepted; `start` is then not called.
   */
  async once(
    sessionId: string,
    messageId: string,
    start: (settle: (started: boolean | 'started' | 'queued') => void) => Promise<void>,
  ): Promise<'handled' | 'repeated' | 'repeated_queued'> {
    const key = `${sessionId}\n${messageId}`;
    for (let earlier = this.taken.get(key); earlier; earlier = this.taken.get(key)) {
      const prior = await earlier;
      if (prior === 'queued') return 'repeated_queued';
      if (prior) return 'repeated';
    }
    let resolve!: (outcome: DeliveryOutcome) => void;
    const outcome = new Promise<DeliveryOutcome>((done) => {
      resolve = done;
    });
    let settled = false;
    const settle = (started: boolean | 'started' | 'queued'): void => {
      if (settled) return;
      settled = true;
      const normalized: DeliveryOutcome =
        started === true ? 'started' : started === false ? false : started;
      // Forgotten before the waiters go on, so one of them can take its place;
      // guard identity so an evicted stale attempt cannot remove a newer entry.
      if (!normalized && this.taken.get(key) === outcome) this.taken.delete(key);
      resolve(normalized);
    };
    this.taken.set(key, outcome);
    if (this.taken.size > MAX_REMEMBERED) {
      const oldest = this.taken.keys().next().value;
      if (oldest !== undefined && oldest !== key) this.taken.delete(oldest);
    }
    try {
      await start(settle);
    } finally {
      settle(false);
    }
    return 'handled';
  }
}

/**
 * Show a message to every page of the session; the one that wrote it is among
 * them and knows it by the id. Without an id it could not, so nothing is sent.
 */
export function showToSession(
  broadcast: ((message: WSSessionUserMessage) => void) | undefined,
  sessionId: string,
  { id, content, images }: { id?: unknown; content?: unknown; images?: unknown },
): void {
  if (typeof id !== 'string' || !id) return;
  broadcast?.({
    type: 'session.user_message',
    payload: {
      sessionId,
      id,
      content: typeof content === 'string' ? content : '',
      ...(Array.isArray(images) ? { images } : {}),
    },
  });
}

export function messageAccepted(
  requestId: string,
  /** `queued`: it waits in the prompt queue and is shown again when its turn starts. */
  how: { repeated?: true; queued?: true } = {},
) {
  return {
    type: 'key.operation_result',
    payload: {
      success: true,
      phase: 'user_message',
      requestId,
      message: 'Message accepted by the engine.',
      ...how,
    },
  };
}
