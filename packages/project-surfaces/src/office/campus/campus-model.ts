/**
 * The campus as data — pure, no three.js, no React.
 *
 * Turns the resolved office model (one client per live session, its agents) into offices on
 * the campus, where every agent should be right now, and the server racks the models run on.
 * Every position comes from the live feed: working agents sit at their desk, blocked ones stay
 * there with an alert, agents with nothing to do take a break in the cafeteria or the garden.
 */

import { type AgentVisualRole, agentVisualRole, shortModelName } from '../AgentOfficeView/model';
import type { ResolvedAgent, ResolvedClient } from '../OfficeMapCanvas/resolve.js';
import type { ClientStatus } from '../OfficeMapCanvas/utils.js';
import {
  type BuildingSlot,
  type CampusLayout,
  DESK_COLUMNS,
  layoutCampus,
  RACK_LIMIT,
  type Spot,
  type Vec2,
} from './campus-layout';

/** What an agent is visibly doing on the campus. */
export type CampusActivity = 'working' | 'blocked' | 'break' | 'away';

export type CampusZone = 'desk' | 'kitchen' | 'garden' | 'plaza';

export interface CampusAgent {
  /** The office id (`client-…__agent-…`), unique across sessions. */
  id: string;
  serverId: string;
  officeId: string;
  sessionId?: string | undefined;
  name: string;
  role: AgentVisualRole;
  status: ClientStatus;
  activity: CampusActivity;
  isLeader: boolean;
  model?: string | undefined;
  task?: string | undefined;
  tool?: string | undefined;
  toolCalls: number;
  iteration: number;
  costUsd: number;
  ctxPct?: number | undefined;
  /** The desk this agent owns in its office. */
  desk: Spot;
  /** Where the agent should be now, and which door leads there (none outdoors). */
  target: Spot;
  zone: CampusZone;
  targetDoor?: Vec2 | undefined;
}

export interface CampusOffice {
  id: string;
  kind: ResolvedClient['type'];
  label: string;
  sublabel: string;
  status: ClientStatus;
  sessionId?: string | undefined;
  branch?: string | undefined;
  slot: BuildingSlot;
  agents: CampusAgent[];
}

export interface CampusMachine {
  id: string;
  label: string;
  agentIds: string[];
  /** Agents on this model working right now. */
  busy: number;
  spot: Spot;
}

export interface CampusStats {
  total: number;
  working: number;
  blocked: number;
  onBreak: number;
}

export interface CampusModel {
  layout: CampusLayout;
  offices: CampusOffice[];
  agents: CampusAgent[];
  machines: CampusMachine[];
  stats: CampusStats;
  /** Changes whenever the set of offices or their desk counts change (the world rebuilds). */
  layoutKey: string;
}

/** How often agents on a break pick a new spot, so the campus keeps moving. */
export const BREAK_ROTATION_MS = 45_000;

export function campusActivity(status: ClientStatus): CampusActivity {
  if (status === 'active' || status === 'streaming') return 'working';
  if (status === 'error') return 'blocked';
  if (status === 'offline') return 'away';
  return 'break';
}

export function stableHash(value: string): number {
  let hash = 2166136261;
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

/**
 * Seats agents on a break without two sharing a spot. Each agent prefers a spot picked by its
 * id and the current rotation window and probes onwards when it is taken, so the assignment is
 * stable within a window and shuffles between windows.
 */
export function assignBreakSpots(
  agentIds: string[],
  spotCount: number,
  now: number,
): Map<string, number> {
  const assignment = new Map<string, number>();
  if (spotCount <= 0) return assignment;
  const rotation = Math.floor(now / BREAK_ROTATION_MS);
  const taken = new Set<number>();
  for (const id of [...agentIds].sort()) {
    const preferred = (stableHash(id) + rotation * 7) % spotCount;
    let spot = preferred;
    // More agents than seats: the overflow shares, still deterministic.
    for (let probe = 0; probe < spotCount && taken.has(spot); probe += 1) {
      spot = (preferred + probe + 1) % spotCount;
    }
    taken.add(spot);
    assignment.set(id, spot);
  }
  return assignment;
}

function campusAgent(agent: ResolvedAgent, client: ResolvedClient, desk: Spot): CampusAgent {
  const status = agent.status;
  return {
    id: agent.officeId,
    serverId: agent.serverId,
    officeId: agent.officeId,
    sessionId: client.sessionId,
    name: agent.name,
    role: agentVisualRole(agent),
    status,
    activity: campusActivity(status),
    isLeader: agent.serverId === 'leader' || agent.serverId.startsWith('leader@'),
    model: agent.model,
    task: agent.currentTask,
    tool: agent.currentTool,
    toolCalls: agent.toolCalls,
    iteration: agent.iteration,
    costUsd: agent.costUsd,
    ctxPct: agent.ctxPct,
    desk,
    target: desk,
    zone: 'desk',
  };
}

/**
 * Desks per office that only ever grow while the session lives, in whole rows. Spawning or
 * reaping a subagent then reuses a free desk instead of resizing the building (which would
 * rebuild the campus under everyone's feet).
 */
export function stickyDeskCapacity(
  clients: ResolvedClient[],
  previous: ReadonlyMap<string, number>,
): Map<string, number> {
  const next = new Map<string, number>();
  for (const client of clients) {
    const needed = Math.ceil(Math.max(1, client.agents.length) / DESK_COLUMNS) * DESK_COLUMNS;
    next.set(client.id, Math.max(needed, previous.get(client.id) ?? 0));
  }
  return next;
}

/** The campus at `now` for these resolved clients, with optional sticky desk capacities. */
export function buildCampusModel(
  clients: ResolvedClient[],
  now: number,
  capacity?: ReadonlyMap<string, number>,
): CampusModel {
  const deskCount = (client: ResolvedClient) =>
    Math.max(client.agents.length, capacity?.get(client.id) ?? 0);
  const layout = layoutCampus(clients.map((c) => ({ id: c.id, deskCount: deskCount(c) })));
  const offices: CampusOffice[] = [];
  const agents: CampusAgent[] = [];

  clients.forEach((client, index) => {
    const slot = layout.buildings[index];
    if (!slot) return;
    const officeAgents = client.agents.map((agent, deskIndex) => {
      const desk = slot.desks[deskIndex] ??
        slot.desks[slot.desks.length - 1] ?? {
          ...slot.center,
          facing: 0,
          pose: 'stand' as const,
        };
      const placed = campusAgent(agent, client, desk);
      placed.targetDoor = slot.door;
      return placed;
    });
    offices.push({
      id: client.id,
      kind: client.type,
      label: client.label,
      sublabel: client.sublabel,
      status: client.status,
      sessionId: client.sessionId,
      branch: client.branch,
      slot,
      agents: officeAgents,
    });
    agents.push(...officeAgents);
  });

  const onBreak = agents.filter((agent) => agent.activity === 'break');
  const seats = assignBreakSpots(
    onBreak.map((agent) => agent.id),
    layout.breakSpots.length,
    now,
  );
  for (const agent of onBreak) {
    const spot = layout.breakSpots[seats.get(agent.id) ?? 0];
    if (!spot) continue;
    agent.target = { x: spot.x, z: spot.z, facing: spot.facing, pose: spot.pose };
    agent.zone = spot.zone;
    agent.targetDoor = spot.zone === 'kitchen' ? layout.kitchen.door : undefined;
  }

  return {
    layout,
    offices,
    agents,
    machines: buildMachines(agents, layout),
    stats: {
      total: agents.filter((agent) => agent.activity !== 'away').length,
      working: agents.filter((agent) => agent.activity === 'working').length,
      blocked: agents.filter((agent) => agent.activity === 'blocked').length,
      onBreak: onBreak.length,
    },
    layoutKey: clients.map((client) => `${client.id}:${deskCount(client)}`).join('|'),
  };
}

/** One rack per model in use (busiest first), up to the hall's capacity. */
export function buildMachines(agents: CampusAgent[], layout: CampusLayout): CampusMachine[] {
  const byModel = new Map<string, CampusAgent[]>();
  for (const agent of agents) {
    if (!agent.model || agent.activity === 'away') continue;
    const label = shortModelName(agent.model, 26);
    const list = byModel.get(label);
    if (list) list.push(agent);
    else byModel.set(label, [agent]);
  }
  return [...byModel.entries()]
    .map(([label, list]) => ({
      label,
      agentIds: list.map((agent) => agent.id),
      busy: list.filter((agent) => agent.activity === 'working').length,
    }))
    .sort(
      (a, b) =>
        b.busy - a.busy || b.agentIds.length - a.agentIds.length || a.label.localeCompare(b.label),
    )
    .slice(0, RACK_LIMIT)
    .map((machine, index) => ({
      id: `rack-${machine.label}`,
      ...machine,
      spot: layout.racks[index] ?? layout.racks[0] ?? { x: 0, z: 0, facing: 0, pose: 'stand' },
    }));
}
