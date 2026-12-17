import { createChronicleProjectAccess } from '@wrongstack/chronicle';

/** A tool call Chronicle recorded for the session. */
export interface ChronicleToolCall {
  toolCallId: string;
  at: string;
}

export interface AuditCoverage {
  /** Calls Chronicle recorded from the first audit entry on. */
  checked: number;
  /** Of those, the ones the audit log does not hold, oldest first. */
  missing: ChronicleToolCall[];
  /** How many of the missing calls came after the last audit entry. */
  afterLast: number;
  /** Chronicle had more calls than were read; the comparison covers the first `checked`. */
  partial: boolean;
}

const PAGE = 10_000;
const MAX_PAGES = 5;

/**
 * The tool calls Chronicle recorded for `sessionId` from `from` on, or
 * `undefined` when Chronicle cannot be read. Chronicle is a separate,
 * hash-chained journal written from the same `tool.executed` events, so a call
 * it holds that the audit log lacks is an entry that was cut, deleted, or never
 * recorded (recording off at the time).
 */
export async function readChronicleToolCalls(
  projectRoot: string,
  userHome: string,
  sessionId: string,
  from: string,
): Promise<{ calls: ChronicleToolCall[]; partial: boolean } | undefined> {
  let access: ReturnType<typeof createChronicleProjectAccess> | undefined;
  try {
    access = createChronicleProjectAccess({ projectRoot, userHome });
    const calls: ChronicleToolCall[] = [];
    let cursor: string | undefined;
    for (let page = 0; page < MAX_PAGES; page++) {
      const result = await access.call('query', {
        query: {
          eventTypes: ['tool.executed'],
          sessionId,
          from,
          order: 'asc',
          limit: PAGE,
          ...(cursor ? { cursor } : {}),
        },
      });
      for (const event of result.events) {
        const toolCallId = event.correlation?.toolCallId;
        if (toolCallId) calls.push({ toolCallId, at: event.occurredAt ?? event.observedAt });
      }
      cursor = result.nextCursor;
      if (!cursor) return { calls, partial: false };
    }
    return { calls, partial: true };
  } catch {
    return undefined;
  } finally {
    await access?.close().catch(() => undefined);
  }
}

export function compareAuditCoverage(
  entries: ReadonlyArray<{ toolUseId: string; ts: string }>,
  calls: ReadonlyArray<ChronicleToolCall>,
  partial = false,
): AuditCoverage {
  const recorded = new Set(entries.map((entry) => entry.toolUseId));
  const lastTs = entries.at(-1)?.ts ?? '';
  const missing = calls.filter((call) => !recorded.has(call.toolCallId));
  return {
    checked: calls.length,
    missing,
    afterLast: missing.filter((call) => call.at > lastTs).length,
    partial,
  };
}
