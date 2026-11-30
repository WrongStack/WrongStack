import type { EventBus } from '@wrongstack/contracts/kernel';
import {
  listSessionWakeups,
  onSessionWakeupsChanged,
  WAKEUP_MAX_PER_SESSION,
} from '@wrongstack/tools';
import type { WebSocket } from 'ws';
import { registerAgentWatchBroadcasts } from './agent-watch-frames.js';
import type { ConnectedClient, WSServerMessage } from './types.js';

export function registerSetupEventsPatternHandlers(options: {
  events: EventBus;
  broadcast: (
    clients: Map<WebSocket, ConnectedClient>,
    msg: WSServerMessage,
    /** Deliver to the tab that owns this session, overriding the id on the
     *  payload. Needed when the payload names a SUBAGENT's session, which no
     *  tab subscribes to. */
    targetSessionId?: string,
  ) => void;
  clients: Map<WebSocket, ConnectedClient>;
  sessionPayload: <T extends Record<string, unknown>>(payload: T) => T;
}): Array<() => void> {
  const { events, broadcast, clients, sessionPayload } = options;

  /**
   * Strip the session from a frame that belongs to the PROJECT, not a tab.
   *
   * The mailbox and the cron scheduler are one per project — there is exactly
   * one of each behind four tabs — and their client handlers write global
   * stores without ever reading a session id. Stamping them was therefore
   * pure loss: `broadcast` filters on the payload's `sessionId`, so a frame
   * carrying whichever session the runtime happened to be on is dropped for
   * every connection that has not declared that session. On one page with
   * four tabs the declared set covers it; a second page sees no mail arrive
   * and a frozen cron table. Unstamped frames reach every connection, which
   * is what a project-wide fact needs.
   *
   * Only for events whose consumers are genuinely global. `chimera.*` and
   * `memory.*` retain the helper's stamp; Brain events require the emitter's
   * own session id, because the current runtime session may be another tab.
   */
  const projectWide = (payload: unknown): Record<string, unknown> => {
    const { sessionId: _dropped, ...rest } = (payload ?? {}) as Record<string, unknown>;
    return rest;
  };
  return [
    events.onPattern('chimera.report_available', (_event, payload) => {
      broadcast(clients, {
        type: 'chimera.report_available',
        payload: sessionPayload(payload as Record<string, unknown>),
      } as never as WSServerMessage);
    }),
    events.onPattern('chimera.report.updated', (_event, payload) => {
      broadcast(clients, {
        type: 'chimera.report.updated',
        payload: projectWide(payload),
      } as never as WSServerMessage);
    }),
    events.onPattern('chimera.finding.updated', (_event, payload) => {
      broadcast(clients, {
        type: 'chimera.finding.updated',
        payload: projectWide(payload),
      } as never as WSServerMessage);
    }),
    events.onPattern('mailbox.received', (_e, payload) => {
      broadcast(clients, {
        type: 'mailbox.received',
        payload: projectWide(payload),
      } as never as WSServerMessage);
    }),
    events.onPattern('mailbox.agent_registered', (_e, payload) => {
      broadcast(clients, {
        type: 'mailbox.agent_registered',
        payload: projectWide(payload),
      } as never as WSServerMessage);
    }),
    events.onPattern('mailbox.agent_deregistered', (_e, payload) => {
      broadcast(clients, {
        type: 'mailbox.agent_deregistered',
        payload: projectWide(payload),
      } as never as WSServerMessage);
    }),
    events.onPattern('mailbox.*', (eventName, payload) => {
      broadcast(clients, {
        type: 'mailbox.event',
        payload: { event: eventName, ...projectWide(payload) },
      });
    }),
    events.onPattern('sandbox.*', (eventName, payload) => {
      broadcast(clients, {
        type: 'sandbox.event',
        payload: { event: eventName, ...(payload as Record<string, unknown>) },
      } as never as WSServerMessage);
    }),
    events.onPattern('brain.*', (eventName, payload) => {
      const eventPayload = payload as Record<string, unknown> | null;
      const sessionId = eventPayload?.['sessionId'];
      // The runtime's current session is not necessarily the producer's session.
      // Do not substitute it (or broadcast globally) when the emitter has no owner.
      if (typeof sessionId !== 'string' || !sessionId.trim()) return;
      broadcast(clients, {
        type: 'brain.event',
        payload: { event: eventName, ...eventPayload },
      } as never as WSServerMessage);
    }),
    events.onPattern('memory.*', (eventName, payload) => {
      broadcast(clients, {
        type: 'memory.event',
        payload: sessionPayload({ event: eventName, ...(payload as Record<string, unknown>) }),
      });
    }),
    // The scheduled-jobs panel shows `session_wakeup` timers (the cron plugin
    // it was built for was replaced by them). The frame names stay `cron.*`
    // so the WebUI store and panel are unchanged.
    onSessionWakeupsChanged((change) => {
      if (change.kind === 'fired') {
        broadcast(clients, {
          type: 'cron.job_fired',
          payload: projectWide({
            name: change.id,
            action: change.prompt,
            runCount: change.fires,
            ts: change.ts,
          }),
        } as never as WSServerMessage);
      }
      const wakeups = listSessionWakeups();
      broadcast(clients, {
        type: 'cron.snapshot',
        payload: projectWide({
          count: wakeups.length,
          maxConcurrent: WAKEUP_MAX_PER_SESSION,
          jobs: wakeups.map((w) => ({
            name: w.id,
            intervalMs: (w.every_s ?? 0) * 1000,
            action: w.prompt,
            enabled: true,
            lastRun: w.last_fired_at ?? null,
            nextRun: w.next_at,
            runCount: w.fires,
            overdue: false,
          })),
        }),
      } as never as WSServerMessage);
    }),
    ...registerAgentWatchBroadcasts({
      broadcast: (msg) => broadcast(clients, msg as never as WSServerMessage),
    }),
  ];
}
