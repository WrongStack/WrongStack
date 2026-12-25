import { X } from 'lucide-react';
import type { SessionController } from '../lib/use-session';

/** Prompts the server runs after the current turn, from any window of the chat. */
export function SharedQueue({
  controller: { state, send },
}: {
  controller: Pick<SessionController, 'state' | 'send'>;
}) {
  if (state.sharedQueue.length === 0) return null;
  return (
    <section className="message-queue" aria-label="Queued on the server">
      <header className="queue-heading">
        <span>{state.sharedQueue.length} queued on the server · runs next</span>
      </header>
      {state.sharedQueue.map((item, i) => (
        <div key={item.id}>
          <span>
            <b>{i + 1}</b> {item.text || `${item.imageCount} image(s)`}
          </span>
          <div className="queue-item-actions">
            <button
              type="button"
              className="icon-button"
              aria-label={`Remove server-queued message ${i + 1}`}
              onClick={() => send('queue.remove', { sessionId: state.id, id: item.id })}
            >
              <X size={14} />
            </button>
          </div>
        </div>
      ))}
    </section>
  );
}
