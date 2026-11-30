/**
 * Agent watches on the wire: `agent_watch.snapshot`, `agent_watch.notice`,
 * and the `agent_watch.list` / `agent_watch.stop` requests.
 *
 * The snapshot lists every active `process_watch` and `session_wakeup` in the
 * process, each tagged with its session, and is broadcast unstamped (like
 * `cron.snapshot`) only when that set changes; clients keep the entries of
 * the session they show and count down locally. A notice is stamped with the
 * session that owns it, so only that session's tab hears it. Notices are read
 * from the delivery hub, the single place every runtime notice passes, so
 * timers, watch output and background process exits all arrive the same way.
 *
 * A stop from a surface is the user's, not the agent's: the tool layer then
 * sends the agent a notice that does not wake it, so it stops waiting.
 */

import type { Logger } from '@wrongstack/contracts/types';
import { type LeaderDeliveryHub, leaderDeliveryHub } from '@wrongstack/coordination';
import type { TrustBoundary } from '@wrongstack/core/security';
import {
  cancelSessionWakeup,
  listProcessWatchesForHosts,
  listSessionWakeupsForHosts,
  onProcessWatchesChanged,
  onSessionWakeupsChanged,
  stopProcessWatch,
} from '@wrongstack/tools';
import {
  AGENT_WATCH_NOTICE_BODY_MAX_CHARS,
  type AgentWatchEntry,
  type AgentWatchNotice,
  type AgentWatchSnapshot,
} from '@wrongstack/webui-protocol';
import type { WebSocket } from 'ws';
import { authorizeWebUIAction, type WebUIPrivilegedAction } from './privileged-actions.js';
import { errMessage, send, sendResult } from './ws-utils.js';

const LABEL_MAX_CHARS = 160;

function clip(text: string, max: number): string {
  if (text.length <= max) return text;
  let end = max - 1;
  const last = text.charCodeAt(end - 1);
  if (last >= 0xd800 && last <= 0xdbff) end -= 1;
  return `${text.slice(0, end)}…`;
}

function epoch(iso: string | undefined): number | undefined {
  if (!iso) return undefined;
  const ms = Date.parse(iso);
  return Number.isFinite(ms) ? ms : undefined;
}

/** Every active watch and timer, tagged with its session. */
export function agentWatchSnapshot(): AgentWatchSnapshot {
  const entries: AgentWatchEntry[] = [];
  for (const w of listProcessWatchesForHosts()) {
    const until = epoch(w.expires_at);
    if (until === undefined) continue;
    entries.push({
      kind: 'watch',
      id: w.id,
      sessionId: w.session_id,
      label: clip(w.description, LABEL_MAX_CHARS),
      command: clip(w.command, 400),
      ...(w.filter ? { filter: clip(w.filter, 200) } : {}),
      until,
    });
  }
  for (const t of listSessionWakeupsForHosts()) {
    const until = epoch(t.next_at);
    if (until === undefined) continue;
    entries.push({
      kind: 'timer',
      id: t.id,
      sessionId: t.session_id,
      label: clip(t.prompt, LABEL_MAX_CHARS),
      until,
      ...(t.every_s ? { everyS: t.every_s } : {}),
      fires: t.fires,
    });
  }
  return { entries };
}

type Broadcast = (msg: { type: string; payload: Record<string, unknown> }) => void;

/**
 * Broadcast the snapshot when the set changes and each runtime notice as it
 * is queued. Returns the unsubscribers.
 */
export function registerAgentWatchBroadcasts(opts: {
  broadcast: Broadcast;
  hub?: LeaderDeliveryHub | undefined;
}): Array<() => void> {
  const hub = opts.hub ?? leaderDeliveryHub;
  const sendSnapshot = (): void => {
    try {
      opts.broadcast({
        type: 'agent_watch.snapshot',
        payload: agentWatchSnapshot() as unknown as Record<string, unknown>,
      });
    } catch {
      // A surface frame must never break a watch or timer.
    }
  };
  return [
    onProcessWatchesChanged(sendSnapshot),
    // A recurring timer's next fire moves on every run; `fired` is followed
    // by `changed`, so only the latter re-sends.
    onSessionWakeupsChanged((change) => {
      if (change.kind === 'changed') sendSnapshot();
    }),
    hub.on((event) => {
      const wanted = new Set(event.deliveryIds);
      for (const item of hub.peek(event.sessionId)) {
        if (!wanted.has(item.deliveryId) || item.kind !== 'runtime_notice') continue;
        const body = item.payload.body?.trim();
        const notice: AgentWatchNotice = {
          sessionId: item.sessionId,
          source: item.payload.source,
          handle: item.payload.handle,
          title: item.payload.title,
          ...(body ? { body: clip(body, AGENT_WATCH_NOTICE_BODY_MAX_CHARS) } : {}),
          ts: item.createdAt,
        };
        try {
          opts.broadcast({
            type: 'agent_watch.notice',
            payload: notice as unknown as Record<string, unknown>,
          });
        } catch {
          // Observability must never break delivery.
        }
      }
    }),
  ];
}

/** Reply to `agent_watch.list` with the current snapshot. */
export function handleAgentWatchList(ws: WebSocket): void {
  try {
    send(ws, { type: 'agent_watch.snapshot', payload: agentWatchSnapshot() });
  } catch {
    send(ws, { type: 'agent_watch.snapshot', payload: { entries: [] } });
  }
}

function stopRequest(
  payload: unknown,
): { kind: 'watch' | 'timer'; id: string; sessionId?: string } | string {
  if (!payload || typeof payload !== 'object') return 'agent_watch.stop payload must be an object';
  const p = payload as Record<string, unknown>;
  if (p['kind'] !== 'watch' && p['kind'] !== 'timer') {
    return 'agent_watch.stop payload.kind must be "watch" or "timer"';
  }
  const id = typeof p['id'] === 'string' ? p['id'].trim() : '';
  if (!id || id.length > 64) return 'agent_watch.stop payload.id must be a watch or timer id';
  const sessionId =
    typeof p['sessionId'] === 'string' && p['sessionId'].length > 0 ? p['sessionId'] : undefined;
  return { kind: p['kind'], id, ...(sessionId ? { sessionId } : {}) };
}

/**
 * Stop a watch or cancel a timer for the user. A watch runs a process, so it
 * passes the same check as `process.kill`; with a session, only that
 * session's watch or timer is touched.
 */
export async function handleAgentWatchStop(
  ws: WebSocket,
  payload: unknown,
  trustBoundary: TrustBoundary,
  logger?: Logger | undefined,
  metadata?: WebUIPrivilegedAction['metadata'] | undefined,
): Promise<void> {
  const request = stopRequest(payload);
  if (typeof request === 'string') {
    sendResult(ws, false, request);
    return;
  }
  const { kind, id, sessionId } = request;
  const authorization = await authorizeWebUIAction(
    trustBoundary,
    {
      capability: kind === 'watch' ? 'process.terminate' : 'agent_watch.cancel',
      subject: { kind: kind === 'watch' ? 'process' : 'resource', id: `agent-watch:${id}` },
      risk: kind === 'watch' ? 'high' : 'elevated',
      metadata: { transport: 'websocket', ...(metadata ?? {}) },
    },
    logger,
  );
  if (!authorization.allowed) {
    sendResult(ws, false, `Stopping ${id} denied: ${authorization.reason}`);
    return;
  }
  try {
    const stopped =
      kind === 'watch'
        ? stopProcessWatch(id, { sessionId, byUser: true })
        : cancelSessionWakeup(id, { sessionId, byUser: true });
    sendResult(
      ws,
      stopped,
      stopped
        ? `Stopped ${id}`
        : `No active ${kind === 'watch' ? 'watch' : 'timer'} ${id}${sessionId ? ' in this session' : ''}`,
    );
  } catch (err) {
    sendResult(ws, false, errMessage(err));
  }
}
