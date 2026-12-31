import { mailEndpoints } from '../OfficeMapCanvas/mail-wires';
import type { ResolvedClient } from '../OfficeMapCanvas/resolve';
import type { MailboxMessage, VizEvent } from '../types';
import type { CampusAgent, CampusModel } from './campus-model';
import { type CampusToolReceipt, campusAgentPath } from './campus-operations';
import type { CampusStation } from './campus-stations';

export type DispatchPlace =
  | { kind: 'agent'; id: string }
  | { kind: 'rack'; id: string }
  | { kind: 'station'; id: CampusStation }
  | { kind: 'mailbox'; id: 'mailbox' };

export interface CampusDispatch {
  id: string;
  kind: 'tool' | 'model' | 'memory' | 'mail' | 'agent';
  state: 'running' | 'succeeded' | 'failed' | 'info';
  at: number;
  label: string;
  detail?: string | undefined;
  durationMs?: number | undefined;
  toolCallId?: string | undefined;
  file?: { path: string; line?: number | undefined; endLine?: number | undefined } | undefined;
  agent?: CampusAgent | undefined;
  from?: DispatchPlace | undefined;
  to: DispatchPlace;
  hookBlocked?: boolean | undefined;
  activity?: CampusAgent['activity'] | 'joined' | undefined;
}

const MAX_DISPATCHES = 72;
const MAX_AGENT_DISPATCHES = 5;
export const DISPATCH_WINDOW = 9_000;
const agentPlace = (agent: CampusAgent): DispatchPlace => ({ kind: 'agent', id: agent.id });
const station = (id: CampusStation): DispatchPlace => ({ kind: 'station', id });
const leaf = (id: string) => id.split('/').pop();
const mailbox: DispatchPlace = { kind: 'mailbox', id: 'mailbox' };

export function agentDispatchKey(event: CampusDispatch): string {
  return event.toolCallId === undefined ? `event:${event.id}` : `tool:${event.toolCallId}`;
}

function uniqueAgent(event: VizEvent, agents: CampusAgent[]): CampusAgent | undefined {
  const sessionId = event.data?.['parentSessionId'] ?? event.data?.['sessionId'];
  const id = event.data?.['agentId'] ?? event.data?.['subagentId'] ?? event.target ?? 'leader';
  const candidates = agents.filter(
    (agent) =>
      (agent.serverId === id || (id === 'leader' && agent.isLeader)) &&
      (typeof sessionId !== 'string' ||
        (agent.sessionId && leaf(agent.sessionId) === leaf(sessionId))),
  );
  return candidates.length === 1 ? candidates[0] : undefined;
}

function runtimeDispatch(event: VizEvent, model: CampusModel): CampusDispatch | undefined {
  if (
    event.kind !== 'provider:response' &&
    event.kind !== 'provider:call' &&
    event.kind !== 'memory:event'
  )
    return undefined;
  const agent = uniqueAgent(event, model.agents);
  const from = agent && agentPlace(agent);
  if (event.kind === 'memory:event') {
    return {
      id: event.id,
      kind: 'memory',
      state: 'info',
      at: event.timestamp,
      label: event.label,
      agent,
      from,
      to: station('memory'),
    };
  }
  const rack = agent && model.machines.find((machine) => machine.agentIds.includes(agent.id));
  const machine: DispatchPlace = rack ? { kind: 'rack', id: rack.id } : station('providers');
  const response = event.kind === 'provider:response';
  return {
    id: event.id,
    kind: 'model',
    state: response ? 'succeeded' : 'running',
    at: event.timestamp,
    label: agent?.model ?? event.label,
    detail: response ? event.label : agent?.provider,
    agent,
    from: response && from ? machine : from,
    to: response && from ? from : machine,
  };
}

export function campusDispatches(
  model: CampusModel,
  clients: ResolvedClient[],
  receipts: CampusToolReceipt[],
  messages: MailboxMessage[],
  events: VizEvent[],
): CampusDispatch[] {
  const calls = receipts.map(({ agent, call, station: zone, hookBlocked }): CampusDispatch => {
    const from = agentPlace(agent);
    const to = station(zone);
    const started = call.status === 'running';
    const file = call.fileTargets[0];
    return {
      id: JSON.stringify([agent.id, call.id, started ? 'start' : 'end']),
      kind: 'tool',
      state: call.status,
      at: call.completedAt ?? call.startedAt,
      label: call.toolName,
      detail: hookBlocked
        ? call.output?.slice(0, 480).replace(/[\uD800-\uDBFF]$/, '')
        : call.target,
      durationMs: call.durationMs,
      toolCallId: call.id,
      file: file
        ? { path: campusAgentPath(file.filePath, agent), line: file.line, endLine: file.endLine }
        : undefined,
      hookBlocked,
      agent,
      from: started ? from : to,
      to: started ? to : from,
    };
  });
  const mail = messages.slice(0, 20).map((message): CampusDispatch => {
    const ends = mailEndpoints(clients, message);
    const sender = model.agents.find((agent) => agent.id === ends?.source);
    return {
      id: `mail:${message.id}`,
      kind: 'mail',
      state: 'info',
      at: Date.parse(message.timestamp),
      label: message.subject,
      detail: `${message.from} → ${message.to}`,
      agent: sender,
      from: sender && agentPlace(sender),
      to: mailbox,
    };
  });
  const runtime = events
    .filter(
      (event) =>
        event.kind === 'provider:response' ||
        event.kind === 'provider:call' ||
        event.kind === 'memory:event',
    )
    .flatMap((event) => runtimeDispatch(event, model) ?? []);
  return [...calls, ...mail, ...runtime];
}

function validTime(event: CampusDispatch): boolean {
  return Number.isFinite(event.at) && Math.abs(event.at) <= 8.64e15;
}

export function mergeDispatches(
  previous: CampusDispatch[],
  current: CampusDispatch[],
): CampusDispatch[] {
  const rows = new Map(previous.map((event) => [event.id, event]));
  for (const event of current) if (validTime(event)) rows.set(event.id, event);
  return [...rows.values()].sort((a, b) => b.at - a.at).slice(0, MAX_DISPATCHES);
}

/** A busy session cannot consume the recent history of another agent. */
export function mergeAgentDispatches(
  previous: ReadonlyMap<string, CampusDispatch[]>,
  current: CampusDispatch[],
  activeAgents: ReadonlySet<string>,
): Map<string, CampusDispatch[]> {
  const groups = new Map<string, Map<string, CampusDispatch>>();
  function add(event: CampusDispatch): void {
    const id = event.agent?.id;
    if (!id || !activeAgents.has(id) || !validTime(event)) return;
    let rows = groups.get(id);
    if (!rows) {
      rows = new Map();
      groups.set(id, rows);
    }
    const key = agentDispatchKey(event);
    const existing = rows.get(key);
    // A replayed start must never replace a terminal receipt for the same call.
    if (
      existing &&
      event.toolCallId !== undefined &&
      existing.state !== 'running' &&
      event.state === 'running'
    )
      return;
    if (
      !existing ||
      event.at >= existing.at ||
      (event.toolCallId !== undefined && existing.state === 'running' && event.state !== 'running')
    )
      rows.set(key, event);
  }
  for (const [id, events] of previous) {
    if (activeAgents.has(id)) events.forEach(add);
  }
  current.forEach(add);
  return new Map(
    [...groups].map(([id, events]) => [
      id,
      [...events.values()].sort((a, b) => b.at - a.at).slice(0, MAX_AGENT_DISPATCHES),
    ]),
  );
}

export function agentDispatches(
  previous: CampusModel,
  current: CampusModel,
  now: number,
): CampusDispatch[] {
  const old = new Map(previous.agents.map((agent) => [agent.id, agent.activity]));
  return current.agents.flatMap((agent): CampusDispatch[] => {
    if (agent.activity === 'away' || old.get(agent.id) === agent.activity) return [];
    return [
      {
        id: JSON.stringify([agent.id, now, agent.activity]),
        kind: 'agent',
        state: agent.activity === 'blocked' ? 'failed' : 'info',
        at: now,
        label: agent.name,
        detail: agent.task ?? agent.model,
        agent,
        to: agentPlace(agent),
        activity: old.has(agent.id) ? agent.activity : 'joined',
      },
    ];
  });
}

/** Busy streams replace stale camera candidates. A failure gets the next shot. */
export function nextCameraDispatch(
  events: CampusDispatch[],
  now: number,
): CampusDispatch | undefined {
  const fresh = events.filter((event) => now >= event.at && now - event.at <= DISPATCH_WINDOW);
  return (
    fresh.find((event) => event.hookBlocked) ??
    fresh.find((event) => event.state === 'failed') ??
    fresh[0]
  );
}
