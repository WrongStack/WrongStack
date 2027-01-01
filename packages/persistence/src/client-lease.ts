interface LeasedClient {
  readonly socket: { destroy(error?: Error): unknown };
  lastSeenAt: number;
}

/** A busy event loop can delay a short test interval this much without any sleep. */
const MIN_PAUSE_MS = 1_000;

/**
 * Returns a sweep that drops the clients of a project daemon whose heartbeat
 * stopped. Call it every `sweepMs`.
 *
 * A sweep that runs late means this process did not run either: the computer
 * slept, or the process was stopped. No client could be heard in that time,
 * and their pings may still wait unread in the socket. Counting it as silence
 * dropped every healthy client at each wake-up, so they get a full new lease.
 */
export function createClientLeaseSweep<T extends LeasedClient>(options: {
  clients: Set<T>;
  leaseMs: number;
  sweepMs: number;
  /** The error a dropped socket closes with. */
  reason: string;
  now?: () => number;
}): () => void {
  const { clients, leaseMs, sweepMs, reason, now = Date.now } = options;
  const safeLeaseMs = Number.isFinite(leaseMs) && leaseMs > 0 ? leaseMs : MIN_PAUSE_MS;
  const safeSweepMs = Number.isFinite(sweepMs) && sweepMs > 0 ? sweepMs : MIN_PAUSE_MS / 2;
  const pauseMs = Math.max(MIN_PAUSE_MS, safeSweepMs * 2);
  let lastSweepAt = now();
  return () => {
    const at = now();
    const wasPaused = at - lastSweepAt > pauseMs;
    lastSweepAt = at;
    for (const client of clients) {
      if (wasPaused) {
        client.lastSeenAt = at;
        continue;
      }
      if (client.lastSeenAt >= at - safeLeaseMs) continue;
      clients.delete(client);
      try {
        client.socket.destroy(new Error(reason));
      } catch {
        // Isolate a throwing socket so remaining expired clients are still swept.
      }
    }
  };
}
