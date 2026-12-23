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
