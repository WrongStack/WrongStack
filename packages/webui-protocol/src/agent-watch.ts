/**
 * Agent watches: what the agent asked to be told about, as the surfaces show it.
 *
 * The agent starts a `process_watch` (a command whose output lines become
 * notices) or a `session_wakeup` (a timer). Both reach it later as runtime
 * notices. Two frames let a surface show that work:
 *
 * - `agent_watch.snapshot`: every active watch and timer in the project, each
 *   tagged with its session. Sent when the set changes (one starts or ends)
 *   and on `agent_watch.list`; never per notice, so a busy watch cannot flood
 *   the transport. Times are absolute; surfaces count down locally.
 * - `agent_watch.notice`: one notice the agent received (output lines, a
 *   timer firing, a watch or background process ending), scoped to its
 *   session. Shown live; a reload does not bring past notices back.
 *
 * Browser-safe: no Node imports.
 */

export interface AgentWatchEntry {
  kind: 'watch' | 'timer';
  /** The handle the agent holds (`pw-3`, `w-2`). */
  id: string;
  sessionId: string;
  /** Watch: what it watches for. Timer: the prompt it will bring back. */
  label: string;
  /** Watch: the (redacted) command. */
  command?: string | undefined;
  /** Watch: the line filter, when set. */
  filter?: string | undefined;
  /** Epoch ms. Watch: when its lifetime ends. Timer: its next fire. */
  until: number;
  /** Timer: repeat interval in seconds, when recurring. */
  everyS?: number | undefined;
  /** Timer: how many times it has fired. */
  fires?: number | undefined;
}

export interface AgentWatchSnapshot {
  entries: AgentWatchEntry[];
}

export interface AgentWatchNotice {
  sessionId: string;
  source: 'timer' | 'watch' | 'process' | 'host';
  /** Watch id, timer id or pid. */
  handle: string;
  /** One line saying what happened. */
  title: string;
  /** Bounded detail: output lines, the timer prompt. */
  body?: string | undefined;
  /** Epoch ms. */
  ts: number;
}

/** Longest notice body a frame carries; the agent's own copy is not cut. */
export const AGENT_WATCH_NOTICE_BODY_MAX_CHARS = 1_500;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function optionalString(value: unknown): string | undefined {
  return typeof value === 'string' && value.length > 0 ? value : undefined;
}

function optionalNumber(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined;
}

/** The well-formed entries of an `agent_watch.snapshot` payload. */
export function parseAgentWatchSnapshot(payload: unknown): AgentWatchEntry[] {
  if (!isRecord(payload) || !Array.isArray(payload['entries'])) return [];
  const entries: AgentWatchEntry[] = [];
  for (const raw of payload['entries']) {
    if (!isRecord(raw)) continue;
    const kind = raw['kind'];
    const id = optionalString(raw['id']);
    const sessionId = optionalString(raw['sessionId']);
    const until = optionalNumber(raw['until']);
    if ((kind !== 'watch' && kind !== 'timer') || !id || !sessionId || until === undefined) {
      continue;
    }
    const command = optionalString(raw['command']);
    const filter = optionalString(raw['filter']);
    const everyS = optionalNumber(raw['everyS']);
    const fires = optionalNumber(raw['fires']);
    entries.push({
      kind,
      id,
      sessionId,
      label: typeof raw['label'] === 'string' ? raw['label'] : id,
      until,
      ...(command ? { command } : {}),
      ...(filter ? { filter } : {}),
      ...(everyS !== undefined ? { everyS } : {}),
      ...(fires !== undefined ? { fires } : {}),
    });
  }
  return entries;
}

/** An `agent_watch.notice` payload, or undefined when malformed. */
export function parseAgentWatchNotice(payload: unknown): AgentWatchNotice | undefined {
  if (!isRecord(payload)) return undefined;
  const source = payload['source'];
  const sessionId = optionalString(payload['sessionId']);
  const handle = optionalString(payload['handle']);
  const title = optionalString(payload['title']);
  const ts = optionalNumber(payload['ts']);
  if (source !== 'timer' && source !== 'watch' && source !== 'process' && source !== 'host') {
    return undefined;
  }
  if (!sessionId || !handle || !title || ts === undefined) return undefined;
  const body = optionalString(payload['body']);
  return { sessionId, source, handle, title, ts, ...(body ? { body } : {}) };
}

/** The entries of one session, watches first, each group soonest first. */
export function agentWatchesForSession(
  entries: readonly AgentWatchEntry[],
  sessionId: string | undefined,
): AgentWatchEntry[] {
  if (!sessionId) return [];
  return entries
    .filter((entry) => entry.sessionId === sessionId)
    .sort((a, b) => (a.kind === b.kind ? a.until - b.until : a.kind === 'watch' ? -1 : 1));
}

/** `45s`, `3m`, `1h4m` until `until`; `0s` once it has passed. */
export function formatAgentWatchRemaining(until: number, now: number): string {
  if (!Number.isFinite(until) || !Number.isFinite(now)) return '0s';
  const s = Math.max(0, Math.round((until - now) / 1000));
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m}m`;
  const h = Math.floor(m / 60);
  return m % 60 === 0 ? `${h}h` : `${h}h${m % 60}m`;
}

/** The first `max` non-empty lines of a notice body, and how many were left out. */
export function agentWatchNoticeLines(
  notice: Pick<AgentWatchNotice, 'body'>,
  max: number,
): { lines: string[]; more: number } {
  const all = (notice.body ?? '').split('\n').filter((line) => line.trim() !== '');
  const lines = all.slice(0, Math.max(0, max));
  return { lines, more: all.length - lines.length };
}
