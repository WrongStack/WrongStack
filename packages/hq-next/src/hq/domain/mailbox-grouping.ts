/**
 * Pure helper for {@link MailboxView}: groups raw HQ events + snapshot
 * counters into per-project flat message lists.
 *
 * Extracted out of the React component so it can be unit-tested without
 * jsdom or a live `useHqStore`. The component just calls
 * {@link groupMailboxEvents} inside `useMemo`.
 *
 * Counter model:
 *   - When `snapshot.mailboxes[]` is present, its per-project counters
 *     are the authoritative source (computed server-side from the full
 *     mailbox, including messages we have not streamed yet). The detail
 *     feed below adds UI-only message rows but does NOT increment those
 *     counters — that would double-count any mailId we received both
 *     via snapshot AND via a later mailbox.event.
 *   - When `snapshot.mailboxes[]` is absent (e.g. mid-reconnect) but
 *     mailbox.event envelopes exist, we derive counters from the unique
 *     mailIds we've seen so the UI still shows live numbers.
 */
import { isMailboxMessageUnread } from '@wrongstack/contracts/types/mailbox';
import type {
  HqEventEnvelope,
  HqMailboxEventPayload,
  HqMailboxMessageSummary,
  HqMailboxSnapshotPayload,
  HqMailboxSummary,
  HqSnapshot,
} from '@wrongstack/hq';

export type MessageSource = 'event' | 'snapshot';

export interface FlatMessage {
  authority?: string;
  message: HqMailboxMessageSummary;
  /** Where this record came from (live event vs. snapshot replay). */
  source: MessageSource;
  /** Event id for dedupe key — events already carry a unique id. */
  key: string;
  /**
   * HQ projectId from the carrying event envelope. Lets per-message actions
   * resolve the target project mailbox server-side. Optional so test
   * fixtures and older call sites stay valid; rows without it simply don't
   * render action buttons.
   */
  projectId?: string;
}

export interface ProjectGroup {
  projectId: string;
  mailboxId?: string;
  scope?: 'project' | 'global';
  messages: FlatMessage[];
  /** True when the counters came from the snapshot aggregate (server-side totals). */
  countersFromSnapshot: boolean;
  onlineAgentCount: number;
  highPriorityCount: number;
  unreadCount: number;
  incompleteCount: number;
}

export interface GroupingResult {
  projects: ProjectGroup[];
  hasAnyActivity: boolean;
}

function isMailboxMessage(value: unknown): value is HqMailboxMessageSummary {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return false;
  const message = value as Record<string, unknown>;
  return (
    typeof message.mailId === 'string' &&
    typeof message.messageId === 'string' &&
    typeof message.timestamp === 'string'
  );
}

export function isMailboxSnapshot(payload: unknown): payload is HqMailboxSnapshotPayload {
  if (typeof payload !== 'object' || payload === null) return false;
  const v = payload as Record<string, unknown>;
  return (
    typeof v.mailboxId === 'string' &&
    (v.machineId === undefined || typeof v.machineId === 'string') &&
    (v.revision === undefined || validRevision(v.revision)) &&
    (v.scope === 'project' || v.scope === 'global') &&
    Array.isArray(v.messages) &&
    Array.isArray(v.agents) &&
    typeof v.totals === 'object' &&
    v.totals !== null
  );
}

function isMailboxEvent(payload: unknown): payload is HqMailboxEventPayload {
  if (typeof payload !== 'object' || payload === null) return false;
  const v = payload as Record<string, unknown>;
  return (
    typeof v.mailboxId === 'string' &&
    typeof v.action === 'string' &&
    (v.message === undefined || isMailboxMessage(v.message)) &&
    (v.agent === undefined ||
      (v.agent !== null &&
        typeof v.agent === 'object' &&
        !Array.isArray(v.agent) &&
        typeof (v.agent as Record<string, unknown>).agentId === 'string'))
  );
}

function ensureGroup(seen: Map<string, ProjectGroup>, projectId: string): ProjectGroup {
  let g = seen.get(projectId);
  if (g === undefined) {
    g = {
      projectId,
      messages: [],
      countersFromSnapshot: false,
      onlineAgentCount: 0,
      highPriorityCount: 0,
      unreadCount: 0,
      incompleteCount: 0,
    };
    seen.set(projectId, g);
  }
  return g;
}

function deriveCountersFromMessages(messages: readonly FlatMessage[]): {
  highPriorityCount: number;
  unreadCount: number;
  incompleteCount: number;
} {
  let highPriorityCount = 0;
  let unreadCount = 0;
  let incompleteCount = 0;
  for (const m of messages) {
    const msg = m.message;
    if (msg.priority === 'high') highPriorityCount += 1;
    if (!msg.completed) incompleteCount += 1;
    if (isMailboxMessageUnread(msg)) unreadCount += 1;
  }
  return { highPriorityCount, unreadCount, incompleteCount };
}

function dedupeByMailId(messages: FlatMessage[]): FlatMessage[] {
  const deduped = new Map<string, FlatMessage>();
  for (const m of messages) {
    const key = JSON.stringify([m.authority, m.message.mailId]);
    const prev = deduped.get(key);
    // Prefer the event copy when both snapshot + event exist for the same
    // mailId — events carry a fresh timestamp + completion flag. Between two
    // snapshots (one is re-sent on every reconnect) the later one is current.
    if (prev === undefined || m.source === 'event' || prev.source === 'snapshot') {
      deduped.set(key, m);
    }
  }
  return Array.from(deduped.values()).sort((a, b) =>
    b.message.timestamp.localeCompare(a.message.timestamp),
  );
}

export interface MailboxPage {
  projectId: string;
  payload: HqMailboxSnapshotPayload;
}

function validRevision(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
}

export function authorityKey(
  projectId: string,
  box: { machineId?: string; mailboxId: string },
): string {
  return JSON.stringify([projectId, box.machineId ?? '', box.mailboxId]);
}

// A revisioned page replaces its own window, including an empty page after
// purge. Newer per-message deltas overlay it regardless of network order.
function reconcile(
  seen: Map<string, ProjectGroup>,
  summaries: readonly HqMailboxSummary[],
  events: readonly HqEventEnvelope[],
  pages: readonly MailboxPage[],
): HqEventEnvelope[] {
  const floors = new Map<string, number>();
  const versioned = new Set<string>();
  const heads = new Map<string, MailboxPage>();
  function advance(projectId: string, box: HqMailboxSnapshotPayload | HqMailboxSummary) {
    if (!validRevision(box.revision)) return;
    const key = authorityKey(projectId, box);
    versioned.add(JSON.stringify([projectId, box.mailboxId]));
    if (box.revision < (floors.get(key) ?? -1)) return;
    floors.set(key, box.revision);
    if ('messages' in box) heads.set(key, { projectId, payload: box });
  }
  for (const s of summaries) advance(s.projectId, s);
  for (const page of pages) advance(page.projectId, page.payload);
  for (const e of events)
    if (e.type === 'mailbox.snapshot' && isMailboxSnapshot(e.payload))
      advance(e.projectId, e.payload);
  const rows = new Map<string, FlatMessage>();
  const latest = new Map<string, number>();
  function put(
    projectId: string,
    box: HqMailboxSnapshotPayload | HqMailboxEventPayload,
    message: HqMailboxMessageSummary,
    source: MessageSource,
  ) {
    if (!validRevision(box.revision) || !isMailboxMessage(message)) return;
    const authority = authorityKey(projectId, box);
    const key = JSON.stringify([authority, message.mailId]);
    if ((latest.get(key) ?? -1) >= box.revision) return;
    latest.set(key, box.revision);
    rows.set(key, { authority, message, source, projectId, key: key + ':' + box.revision });
  }
  for (const { projectId, payload } of heads.values()) {
    ensureGroup(seen, projectId);
    for (const message of payload.messages) put(projectId, payload, message, 'snapshot');
  }
  const legacy = events.filter((e) => {
    const p = e.payload;
    if (e.type === 'mailbox.snapshot' && isMailboxSnapshot(p))
      return (
        !floors.has(authorityKey(e.projectId, p)) &&
        (p.machineId !== undefined || !versioned.has(JSON.stringify([e.projectId, p.mailboxId])))
      );
    if (e.type !== 'mailbox.event' || !isMailboxEvent(p) || !p.message) return true;
    const floor = floors.get(authorityKey(e.projectId, p));
    if (p.revision === undefined)
      return (
        floor === undefined &&
        (p.machineId !== undefined || !versioned.has(JSON.stringify([e.projectId, p.mailboxId])))
      );
    if (validRevision(p.revision) && p.revision > (floor ?? -1))
      put(e.projectId, p, p.message, 'event');
    return false;
  });
  for (const row of rows.values())
    if (row.projectId !== undefined) ensureGroup(seen, row.projectId).messages.push(row);
  return legacy;
}

/**
 * Group HQ events and the top-level snapshot counters into per-project
 * flat-message lists, sorted newest-first. Dedupes by `mailId`.
 *
 * @param snapshot   Latest HQ snapshot (or `null` while disconnected).
 * @param events     Live event stream; only `mailbox.event` and
 *                   `mailbox.snapshot` envelopes are consumed.
 */
export function groupMailboxEvents(
  snapshot: Pick<HqSnapshot, 'mailboxes'> | null,
  incoming: readonly HqEventEnvelope[],
  pages: readonly MailboxPage[] = [],
): GroupingResult {
  const seen = new Map<string, ProjectGroup>();

  // 1. Seed groups from the snapshot aggregate so projects that have not
  //    produced a recent mailbox.event still appear with their counters.
  if (snapshot !== null) {
    for (const m of snapshot.mailboxes as readonly HqMailboxSummary[]) {
      const g = ensureGroup(seen, m.projectId);
      g.mailboxId = m.mailboxId;
      g.scope = m.scope;
      g.onlineAgentCount += m.onlineAgentCount;
      g.highPriorityCount += m.highPriorityCount;
      g.unreadCount += m.unreadCount;
      g.incompleteCount += m.incompleteCount;
      g.countersFromSnapshot = true;
    }
  }

  const events = reconcile(seen, snapshot?.mailboxes ?? [], incoming, pages);
  // 2. Walk legacy mailbox.snapshot envelopes to pull their message list and agent roster.
  const agentOnline = new Map<ProjectGroup, Map<string, boolean>>();
  for (const evt of events) {
    if (evt.type !== 'mailbox.snapshot' || !isMailboxSnapshot(evt.payload)) continue;
    const snap = evt.payload;
    const g = ensureGroup(seen, evt.projectId);
    g.mailboxId = snap.mailboxId;
    g.scope = snap.scope;
    for (const message of snap.messages) {
      if (!isMailboxMessage(message)) continue;
      g.messages.push({
        message,
        source: 'snapshot',
        key: `s:${evt.id}:${message.messageId}`,
        projectId: evt.projectId,
      });
    }
    for (const rawAgent of snap.agents) {
      if (
        rawAgent !== null &&
        typeof rawAgent === 'object' &&
        !Array.isArray(rawAgent) &&
        typeof rawAgent.agentId === 'string'
      ) {
        const agents = agentOnline.get(g) ?? new Map<string, boolean>();
        agents.set(rawAgent.agentId, rawAgent.online === true);
        agentOnline.set(g, agents);
      }
    }
    if (
      !g.countersFromSnapshot &&
      !agentOnline.has(g) &&
      typeof snap.totals?.onlineAgents === 'number'
    ) {
      g.onlineAgentCount = snap.totals.onlineAgents;
    }
  }

  // 3. Walk mailbox.event envelopes — these carry the live action verb
  //    (sent/read/completed/updated). Events arrive oldest-first, so a
  //    mailId's LATER event carries its current state: every copy goes to
  //    the group that first saw the mailId, and step 4's dedupe keeps the
  //    last one. Keeping the first instead pinned a message to its `sent`
  //    copy — still unread and incomplete after it was read and completed.
  //    Agents likewise count by their latest event, once each: counting
  //    every online-flagged event inflated the figure with each heartbeat
  //    and never dropped an agent that went offline.
  const mailIndex = new Map<string, ProjectGroup>();
  for (const evt of events) {
    if (evt.type !== 'mailbox.event' || !isMailboxEvent(evt.payload)) continue;
    const p = evt.payload;
    const g = ensureGroup(seen, evt.projectId);
    g.mailboxId = p.mailboxId;
    g.scope = g.scope ?? 'project';
    if (p.message !== undefined) {
      const owner = mailIndex.get(p.message.mailId) ?? g;
      mailIndex.set(p.message.mailId, owner);
      owner.messages.push({
        message: p.message,
        source: 'event',
        key: `e:${p.message.mailId}:${evt.id}:${evt.seq}`,
        projectId: evt.projectId,
      });
    }
    if (p.agent !== undefined) {
      const agents = agentOnline.get(g) ?? new Map<string, boolean>();
      agents.set(p.agent.agentId, p.agent.online === true);
      agentOnline.set(g, agents);
    }
  }
  for (const [g, agents] of agentOnline) {
    // Snapshot counters stay authoritative, like the message counters below.
    if (g.countersFromSnapshot) continue;
    g.onlineAgentCount = [...agents.values()].filter(Boolean).length;
  }

  // 4. Collapse duplicates by mailId + sort newest-first within each group.
  for (const g of seen.values()) {
    g.messages = dedupeByMailId(g.messages);
    // When the snapshot didn't seed us (or only seeded counters), derive
    // high/unread/incomplete from the visible message rows so the UI
    // remains meaningful even mid-reconnect. When we DO have snapshot
    // counters, leave them alone — they're the authoritative totals and
    // would otherwise be inflated by the per-message counts above.
    if (!g.countersFromSnapshot) {
      const derived = deriveCountersFromMessages(g.messages);
      g.highPriorityCount = derived.highPriorityCount;
      g.unreadCount = derived.unreadCount;
      g.incompleteCount = derived.incompleteCount;
    }
  }

  // 5. Sort the project list by the newest message in each group.
  const list = Array.from(seen.values()).sort((a, b) => {
    const aLast = a.messages[0]?.message.timestamp ?? '';
    const bLast = b.messages[0]?.message.timestamp ?? '';
    return bLast.localeCompare(aLast);
  });

  return {
    projects: list,
    hasAnyActivity: list.some((g) => g.messages.length > 0),
  };
}
