import type { ClientState } from './project-server-frames.js';

export const CLIENT_LEASE_MS = 45_000;
export const CLIENT_LEASE_SWEEP_MS = 15_000;

/**
 * Returns a sweep that drops clients whose heartbeat stopped.
 *
 * A sweep that runs late means this process did not run either: the computer
 * slept, or the process was stopped. No client could be heard in that time,
 * and their pings may still wait unread in the socket. Counting it as silence
 * dropped every healthy client at each wake-up, so they get a full new lease.
 */
export function createClientLeaseSweep(
  clients: Set<ClientState>,
  now: () => number = Date.now,
): () => void {
  let lastSweepAt = now();
  return () => {
    const at = now();
    const wasPaused = at - lastSweepAt > CLIENT_LEASE_SWEEP_MS * 2;
    lastSweepAt = at;
    for (const state of clients) {
      if (wasPaused) {
        state.lastSeenAt = at;
        continue;
      }
      if (state.lastSeenAt >= at - CLIENT_LEASE_MS) continue;
      state.socket.destroy(new Error('Kanban client lease expired'));
      clients.delete(state);
    }
  };
}
