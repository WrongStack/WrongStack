import type { PendingConfirm } from './pending-confirms.js';

export type OpenUserInputs = Map<string, Record<string, unknown>>;

const byHost = new WeakMap<Map<string, PendingConfirm>, OpenUserInputs>();

/**
 * The questions of a host that nobody has answered yet, by request id, beside
 * its open confirmations. A question waits for as long as it takes, so a page
 * that is reloaded or opened later has to be shown it again.
 */
export function openUserInputs(pendingConfirms: Map<string, PendingConfirm>): OpenUserInputs {
  let open = byHost.get(pendingConfirms);
  if (!open) {
    open = new Map();
    byHost.set(pendingConfirms, open);
  }
  return open;
}
