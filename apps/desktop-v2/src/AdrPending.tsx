import { useEffect, useRef, useState } from 'react';
import { useDesktopText } from './desktop-i18n';
import { runEngineText } from './engine-command-run';
import type { EngineCommand } from './engine-operations';

/** How often the overview asks again while the window is visible. */
export const ADR_PENDING_POLL_MS = 60_000;

/** The pending-proposal count from `/adr summary-json`, or null when it cannot be read. */
export function adrPendingCount(text: string): number | null {
  try {
    const pending = (JSON.parse(text) as { pending?: unknown }).pending;
    return typeof pending === 'number' && Number.isInteger(pending) && pending >= 0
      ? pending
      : null;
  } catch {
    return null;
  }
}

/**
 * Architecture decision proposals waiting for a person's review, on the project overview's ADR
 * card. Agents can only propose; nothing they propose guides anyone until it is accepted, so a
 * waiting proposal is worth seeing without opening the register. Read on mount, when the window
 * comes back, and every minute while it is visible (the engine announces no ADR changes).
 */
export function AdrPending({ command }: { command: EngineCommand }) {
  const { t } = useDesktopText();
  const [pending, setPending] = useState<number | null>(null);
  const sequence = useRef(0);
  useEffect(() => {
    const read = () => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      const seq = ++sequence.current;
      void runEngineText(command, 'adr', 'summary-json').then((reply) => {
        // The overview stays usable without the badge; the ADR page reports errors.
        if (seq === sequence.current) setPending(reply.error ? null : adrPendingCount(reply.text));
      });
    };
    read();
    window.addEventListener('focus', read);
    const timer = setInterval(read, ADR_PENDING_POLL_MS);
    return () => {
      sequence.current++;
      window.removeEventListener('focus', read);
      clearInterval(timer);
    };
  }, [command]);
  if (!pending) return null;
  return (
    <span className="mailbox-unread adr-pending" role="status">
      <strong>{t('shellText.adrPending', { count: pending })}</strong>
    </span>
  );
}
