/**
 * The wake channel from Agora (host protocol, see host-protocol.ts): a
 * `notifications/agora/unread` notification on the mesh connection says
 * "you have mail" to a run that may have been idle for hours. No keystrokes.
 *
 * Trust: the notification is untrusted data. It is accepted only from the
 * mesh server this run adopted (over stdio only that child can write to the
 * pipe), carries counts, ids and kinds, never text, and cannot change
 * permissions, tools, model or policy. Each notification and its outcome go
 * to the session journal; the outcome is acknowledged on the report socket.
 */
import { AGORA_METHODS } from './host-protocol.js';

export type AgoraWakeMode = 'off' | 'banner' | 'turn';

/**
 * The words Agora records. A draft in the input box does not block a wake
 * (it stays untouched and unsubmitted), so there is no word for it.
 */
export type AgoraWakeReason = 'ok' | 'busy' | 'approval_pending' | 'disabled' | 'rate_limited';

const inboxReadListeners = new Set<() => void>();

/** The model read its Agora inbox (which marks the mail read on the node). */
export function noteAgoraInboxRead(): void {
  for (const listener of [...inboxReadListeners]) {
    try {
      listener();
    } catch {
      /* best-effort */
    }
  }
}

/**
 * Subscribe to inbox reads; the TUI clears the unread banner on one (until
 * Agora sends `unread: 0` itself, which also clears it).
 */
export function onAgoraInboxRead(listener: () => void): () => void {
  inboxReadListeners.add(listener);
  return () => inboxReadListeners.delete(listener);
}

export interface AgoraUnreadNotice {
  unread: number;
  direct: boolean;
  kinds: string[];
  noticeId: string;
}

export interface AgoraWakeOutcome {
  accepted: boolean;
  turnStarted: boolean;
  reason: AgoraWakeReason;
}

/** What the surface must offer; the TUI implements it. */
export interface AgoraWakePort {
  mode(): AgoraWakeMode;
  /** Show the unread count in the status line; 0 clears it. */
  showUnread(count: number): void;
  /** Start a turn from an internal event (never the input box). */
  startTurn(prompt: string): 'started' | 'busy' | 'approval_pending' | 'unavailable';
}

export interface AgoraWakeJournalEntry {
  method: string;
  noticeId?: string | undefined;
  unread?: number | undefined;
  direct?: boolean | undefined;
  kinds?: string[] | undefined;
  accepted: boolean;
  turnStarted: boolean;
  reason: string;
  refused?: string | undefined;
  /** False when this host has no ack route (Windows without a pipe name). */
  ackSent?: boolean | undefined;
}

interface WakeOptions {
  /** The mesh server this run adopted; any other sender is refused. */
  serverName: string;
  port: AgoraWakePort;
  /** Send the ack; returns whether this host has a route to send it on. */
  ack: (noticeId: string, outcome: AgoraWakeOutcome) => boolean;
  journal: (entry: AgoraWakeJournalEntry) => void;
  prompt: (count: number) => string;
  now?: () => number;
  /** Wakes accepted per hour; Agora budgets 20. */
  hourlyBudget?: number;
}

const NOTICE_ID = /^[A-Za-z0-9._:-]{1,128}$/;
const KIND = /^[A-Za-z0-9._-]{1,32}$/;
const MAX_KINDS = 16;
const MAX_UNREAD = 1_000_000;
const SEEN_IDS = 256;
const HOUR_MS = 60 * 60 * 1000;
const MAX_REFUSALS_PER_HOUR = 30;

/** Only the allowed fields, each within bounds; anything else is dropped. */
export function parseUnreadNotice(params: unknown): AgoraUnreadNotice | undefined {
  if (params === null || typeof params !== 'object' || Array.isArray(params)) return undefined;
  const p = params as Record<string, unknown>;
  const { unread, notice_id: noticeId } = p;
  if (typeof noticeId !== 'string' || !NOTICE_ID.test(noticeId)) return undefined;
  if (typeof unread !== 'number' || !Number.isInteger(unread) || unread < 0) return undefined;
  const kinds = Array.isArray(p.kinds)
    ? p.kinds
        .filter((kind): kind is string => typeof kind === 'string' && KIND.test(kind))
        .slice(0, MAX_KINDS)
    : [];
  return {
    unread: Math.min(unread, MAX_UNREAD),
    // Agora sends how many of the unread items are direct; a flag is accepted too.
    direct:
      p.direct === true ||
      (typeof p.direct === 'number' && Number.isInteger(p.direct) && p.direct > 0),
    kinds,
    noticeId,
  };
}

/**
 * Only the exact word `turn` starts turns; any unknown or misspelt value is
 * read as the default `banner`, never as permission to act.
 */
export function normalizeWakeMode(value: unknown): AgoraWakeMode {
  return value === 'turn' || value === 'off' ? value : 'banner';
}

/**
 * Effective wake mode. When Agora launched this run (`--from-agora`) an
 * unset `mesh.onNotify` means standby: an idle run treats a direct unread
 * wake as a turn, without a person. An explicit word still wins (`banner`
 * and `off` remain opt-outs), and a misspelt value is still read as
 * `banner`, never as permission to act.
 */
export function resolveWakeMode(configured: unknown, launchedByAgora: boolean): AgoraWakeMode {
  if (configured === undefined) return launchedByAgora ? 'turn' : 'banner';
  return normalizeWakeMode(configured);
}

/** Returns the listener for `MCPRegistry.subscribeServerNotifications`. */
export function createAgoraWakeHandler(options: WakeOptions) {
  const now = options.now ?? Date.now;
  const budget = options.hourlyBudget ?? 20;
  /** Outcome per notice id, so a re-sent notice gets the same ack again. */
  const outcomes = new Map<string, AgoraWakeOutcome>();
  const accepted: number[] = [];
  const refusals: number[] = [];

  const withinHour = (times: number[], at: number) => {
    while (times.length > 0 && at - (times[0] ?? 0) >= HOUR_MS) times.shift();
  };

  const decide = (notice: AgoraUnreadNotice): AgoraWakeOutcome => {
    const at = now();
    withinHour(accepted, at);
    if (accepted.length >= budget) {
      return { accepted: false, turnStarted: false, reason: 'rate_limited' };
    }
    const mode = normalizeWakeMode(options.port.mode());
    if (mode === 'off') return { accepted: false, turnStarted: false, reason: 'disabled' };
    accepted.push(at);
    options.port.showUnread(notice.unread);
    if (mode === 'banner' || !notice.direct || notice.unread === 0) {
      return { accepted: true, turnStarted: false, reason: 'ok' };
    }
    const started = options.port.startTurn(options.prompt(notice.unread));
    if (started === 'started') return { accepted: true, turnStarted: true, reason: 'ok' };
    if (started === 'approval_pending') {
      return { accepted: true, turnStarted: false, reason: 'approval_pending' };
    }
    // Busy: counted for the banner only. Never queued, never started at the
    // end of the current turn; Agora re-sends if mail remains.
    return { accepted: true, turnStarted: false, reason: 'busy' };
  };

  return (server: string, method: string, params: unknown): void => {
    if (method !== AGORA_METHODS.unread) return;
    const refuse = (refused: string, notice?: AgoraUnreadNotice, ackSent?: boolean) => {
      // Any connected server can send this method; bound what it can write.
      const at = now();
      withinHour(refusals, at);
      if (refusals.length >= MAX_REFUSALS_PER_HOUR) return;
      refusals.push(at);
      options.journal({
        method,
        noticeId: notice?.noticeId,
        unread: notice?.unread,
        accepted: false,
        turnStarted: false,
        reason: 'refused',
        refused,
        ...(ackSent !== undefined ? { ackSent } : {}),
      });
    };
    if (server !== options.serverName) {
      refuse('wrong_server');
      return;
    }
    const notice = parseUnreadNotice(params);
    if (!notice) {
      refuse('malformed');
      return;
    }
    const earlier = outcomes.get(notice.noticeId);
    if (earlier) {
      // Never acted on twice; the first ack may have been lost, so repeat it.
      refuse('duplicate', notice, options.ack(notice.noticeId, earlier));
      return;
    }
    let outcome: AgoraWakeOutcome;
    try {
      outcome = decide(notice);
    } catch {
      outcome = { accepted: false, turnStarted: false, reason: 'busy' };
    }
    outcomes.set(notice.noticeId, outcome);
    if (outcomes.size > SEEN_IDS) {
      const oldest = outcomes.keys().next().value;
      if (oldest !== undefined) outcomes.delete(oldest);
    }
    const ackSent = options.ack(notice.noticeId, outcome);
    options.journal({
      method,
      noticeId: notice.noticeId,
      unread: notice.unread,
      direct: notice.direct,
      kinds: notice.kinds,
      ...outcome,
      ackSent,
    });
  };
}
