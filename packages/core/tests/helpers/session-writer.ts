import type { SessionWriter } from '@wrongstack/contracts/types/session';
/** Context-only tests do not persist a transcript. */
export function sessionWriter(id: string): SessionWriter {
  const noop = async (): Promise<void> => {};
  return {
    id,
    pendingToolUses: [],
    append: noop,
    appendBatch: noop,
    flush: noop,
    close: noop,
    recordFileChange() {},
    recordSideEffect() {},
    writeCheckpoint: noop,
    writeFileSnapshot: noop,
    truncateToCheckpoint: async () => 0,
    clearSession: noop,
    writeInFlightMarker: noop,
    clearInFlightMarker: noop,
  };
}

const openSessions = new Set<{ close(): Promise<void> }>();

/** Remember a real writer so `closeTrackedSessions` can release its FileHandle. */
export function trackSession<T extends { close(): Promise<void> }>(writer: T): T {
  openSessions.add(writer);
  return writer;
}

/**
 * Call in `afterEach`, before the temp directory is removed. A writer left open
 * hands its FileHandle to GC, which raises an uncaught error at a random time.
 */
export async function closeTrackedSessions(): Promise<void> {
  const writers = [...openSessions];
  openSessions.clear();
  for (const writer of writers) await writer.close();
}
