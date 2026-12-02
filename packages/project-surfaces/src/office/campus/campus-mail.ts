/**
 * Which mailbox messages are new since the campus last looked — pure. The first look only
 * learns what is already there, so opening the campus never replays the backlog as a storm
 * of envelopes.
 */

import { mailEndpoints } from '../OfficeMapCanvas/mail-wires.js';
import type { ResolvedClient } from '../OfficeMapCanvas/resolve.js';
import type { MailboxMessage } from '../types';

export interface MailDelivery {
  id: string;
  /** Sender desk (office id), when the sender is on the campus. */
  source?: string | undefined;
  /** Recipient desk, when the recipient is on the campus. */
  target?: string | undefined;
  subject: string;
}

/** At most this many envelopes per update; the rest just raise the mailbox flag. */
export const MAX_ENVELOPES_PER_UPDATE = 4;

export class MailWatcher {
  private seen = new Set<string>();
  private primed = false;

  /** New deliveries in `messages`, oldest first. Remembers everything it was shown. */
  next(messages: MailboxMessage[], clients: ResolvedClient[]): MailDelivery[] {
    const fresh = messages.filter((message) => !this.seen.has(message.id));
    for (const message of messages) this.seen.add(message.id);
    // Forget ids that left the window so the set cannot grow without bound.
    if (this.seen.size > 2_000) this.seen = new Set(messages.map((message) => message.id));
    if (!this.primed) {
      this.primed = true;
      return [];
    }
    return fresh
      .sort((a, b) => Date.parse(a.timestamp) - Date.parse(b.timestamp))
      .slice(-MAX_ENVELOPES_PER_UPDATE)
      .map((message) => {
        const ends = mailEndpoints(clients, message);
        return {
          id: message.id,
          source: ends?.source,
          target: ends?.target,
          subject: message.subject,
        };
      });
  }

  /** Starts over (a different feed, the sample office toggled). */
  reset(): void {
    this.seen.clear();
    this.primed = false;
  }
}
