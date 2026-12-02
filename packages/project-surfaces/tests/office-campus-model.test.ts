import { describe, expect, it } from 'vitest';
import {
  BUILDINGS_PER_ROW,
  buildingDepth,
  DESK_COLUMNS,
  layoutCampus,
} from '../src/office/campus/campus-layout';
import { MailWatcher } from '../src/office/campus/campus-mail';
import {
  assignBreakSpots,
  BREAK_ROTATION_MS,
  buildCampusModel,
  campusActivity,
  stickyDeskCapacity,
} from '../src/office/campus/campus-model';
import { sampleOffice } from '../src/office/campus/sample-office';
import type { ResolvedAgent, ResolvedClient } from '../src/office/OfficeMapCanvas/resolve.js';
import { resolveClients } from '../src/office/OfficeMapCanvas/resolve.js';
import type { ClientStatus } from '../src/office/OfficeMapCanvas/utils.js';
import type { MailboxMessage } from '../src/office/types';

const NOW = Date.UTC(2026, 11, 2, 12, 0, 0);

function agent(
  clientId: string,
  serverId: string,
  status: ClientStatus,
  extra: Partial<ResolvedAgent> = {},
): ResolvedAgent {
  return {
    officeId: `${clientId}__agent-${serverId}`,
    serverId,
    name: extra.name ?? serverId,
    status,
    iteration: 1,
    toolCalls: 3,
    costUsd: 0.1,
    tokensIn: 0,
    tokensOut: 0,
    presenceSource: 'registry',
    ...extra,
  };
}

function client(
  id: string,
  agents: ResolvedAgent[],
  sessionId = id.replace('client-', ''),
): ResolvedClient {
  return { id, type: 'tui', label: id, sublabel: '', status: 'active', sessionId, agents };
}

describe('campus layout', () => {
  it('puts every desk inside its office and the door outside the front wall', () => {
    const layout = layoutCampus([
      { id: 'a', deskCount: 7 },
      { id: 'b', deskCount: 1 },
    ]);
    for (const building of layout.buildings) {
      expect(building.door.z).toBeGreaterThan(building.center.z + building.depth / 2);
      for (const desk of building.desks) {
        expect(Math.abs(desk.x - building.center.x)).toBeLessThan(building.width / 2);
        expect(Math.abs(desk.z - building.center.z)).toBeLessThan(building.depth / 2);
      }
      const keys = new Set(building.desks.map((d) => `${d.x.toFixed(2)},${d.z.toFixed(2)}`));
      expect(keys.size).toBe(building.desks.length);
    }
    expect(layout.buildings[0]?.desks).toHaveLength(7);
    expect(buildingDepth(7)).toBeGreaterThan(buildingDepth(DESK_COLUMNS));
  });

  it('grows further rows north instead of overlapping when there are many sessions', () => {
    const offices = Array.from({ length: BUILDINGS_PER_ROW + 2 }, (_, i) => ({
      id: `o${i}`,
      deskCount: 4,
    }));
    const layout = layoutCampus(offices);
    const first = layout.buildings[0];
    const nextRow = layout.buildings[BUILDINGS_PER_ROW];
    expect(first && nextRow).toBeTruthy();
    if (!first || !nextRow) return;
    expect(nextRow.center.z + nextRow.depth / 2).toBeLessThan(first.center.z - first.depth / 2);
    for (let i = 0; i < layout.buildings.length; i += 1) {
      for (let j = i + 1; j < layout.buildings.length; j += 1) {
        const a = layout.buildings[i];
        const b = layout.buildings[j];
        if (!a || !b) continue;
        const overlapX = Math.abs(a.center.x - b.center.x) < (a.width + b.width) / 2;
        const overlapZ = Math.abs(a.center.z - b.center.z) < (a.depth + b.depth) / 2;
        expect(overlapX && overlapZ).toBe(false);
      }
    }
    expect(layout.bounds.halfDepth).toBeGreaterThan(-(nextRow.center.z - nextRow.depth / 2));
  });
});

describe('campus model', () => {
  it('maps statuses to what the agent visibly does', () => {
    expect(campusActivity('active')).toBe('working');
    expect(campusActivity('streaming')).toBe('working');
    expect(campusActivity('error')).toBe('blocked');
    expect(campusActivity('idle')).toBe('break');
    expect(campusActivity('completed')).toBe('break');
    expect(campusActivity('offline')).toBe('away');
  });

  it('keeps working and blocked agents at their desks and sends the rest on a break', () => {
    const c = client('client-s1', [
      agent('client-s1', 'leader', 'idle'),
      agent('client-s1', 'w1', 'active', {
        model: 'anthropic/claude-sonnet-5-5',
        currentTool: 'grep',
      }),
      agent('client-s1', 'w2', 'error', { model: 'claude-sonnet-5-5' }),
      agent('client-s1', 'w3', 'completed', { model: 'gpt-5.4' }),
    ]);
    const model = buildCampusModel([c], NOW);
    const byId = new Map(model.agents.map((a) => [a.serverId, a]));
    expect(byId.get('w1')?.zone).toBe('desk');
    expect(byId.get('w1')?.target).toEqual(byId.get('w1')?.desk);
    expect(byId.get('w2')?.zone).toBe('desk');
    expect(byId.get('w3')?.zone).not.toBe('desk');
    expect(byId.get('leader')?.zone).not.toBe('desk');
    expect(byId.get('leader')?.isLeader).toBe(true);
    expect(model.stats).toEqual({ total: 4, working: 1, blocked: 1, onBreak: 2 });
    // Two agents on the same model share a rack; busiest rack first.
    expect(model.machines[0]?.label).toBe('claude-sonnet-5-5');
    expect(model.machines[0]?.agentIds).toHaveLength(2);
    expect(model.machines[0]?.busy).toBe(1);
    expect(model.layoutKey).toBe('client-s1:4');
  });

  it('seats agents on a break without collisions, stable within a window', () => {
    const ids = Array.from({ length: 10 }, (_, i) => `agent-${i}`);
    const first = assignBreakSpots(ids, 18, NOW);
    expect(new Set(first.values()).size).toBe(ids.length);
    expect(assignBreakSpots([...ids].reverse(), 18, NOW + 1_000)).toEqual(first);
    const later = assignBreakSpots(ids, 18, NOW + BREAK_ROTATION_MS * 3);
    expect([...later.values()]).not.toEqual([...first.values()]);
    expect(assignBreakSpots(ids, 0, NOW).size).toBe(0);
  });

  it('keeps the buildings when a subagent spawns or is reaped (sticky desk capacity)', () => {
    const two = client('client-s1', [
      agent('client-s1', 'leader', 'idle'),
      agent('client-s1', 'w1', 'active'),
    ]);
    let capacity = stickyDeskCapacity([two], new Map());
    const before = buildCampusModel([two], NOW, capacity);
    const three = client('client-s1', [...two.agents, agent('client-s1', 'w2', 'active')]);
    capacity = stickyDeskCapacity([three], capacity);
    expect(buildCampusModel([three], NOW, capacity).layoutKey).toBe(before.layoutKey);
    const one = client('client-s1', [agent('client-s1', 'leader', 'idle')]);
    capacity = stickyDeskCapacity([one], capacity);
    expect(buildCampusModel([one], NOW, capacity).layoutKey).toBe(before.layoutKey);
    // A fourth agent needs a new row of desks: only then does the office grow.
    const four = client('client-s1', [...three.agents, agent('client-s1', 'w3', 'active')]);
    capacity = stickyDeskCapacity([four], capacity);
    expect(buildCampusModel([four], NOW, capacity).layoutKey).not.toBe(before.layoutKey);
    // A session that ends drops its capacity.
    expect(stickyDeskCapacity([], capacity).size).toBe(0);
  });

  it('builds a full campus from the sample office', () => {
    const office = sampleOffice(NOW);
    const clients = resolveClients(
      office.sessions,
      office.fleet,
      office.mailboxAgents,
      new Map(),
      NOW,
    );
    const model = buildCampusModel(clients, NOW);
    expect(model.offices).toHaveLength(3);
    expect(model.agents.length).toBeGreaterThanOrEqual(6);
    expect(model.machines.length).toBeGreaterThan(0);
    for (const a of model.agents) {
      expect(Number.isFinite(a.target.x) && Number.isFinite(a.target.z)).toBe(true);
    }
  });
});

describe('campus mail watcher', () => {
  const message = (
    id: string,
    from: string,
    to: string,
    senderSessionId?: string,
  ): MailboxMessage => ({
    id,
    from,
    to,
    type: 'status',
    subject: `subject ${id}`,
    body: '',
    priority: 'normal',
    readBy: {},
    readByCount: 0,
    completed: false,
    timestamp: new Date(NOW).toISOString(),
    senderSessionId,
  });

  it('never replays the backlog, then reports each new message once with its desks', () => {
    const clients = [
      client('client-s1', [
        agent('client-s1', 'leader', 'idle', { name: 'Leader' }),
        agent('client-s1', 'ada', 'active', { name: 'Ada' }),
      ]),
      client('client-s2', [agent('client-s2', 'leader', 'idle', { name: 'Leader' })]),
    ];
    const watcher = new MailWatcher();
    expect(watcher.next([message('m1', 'Ada', 'Leader', 's1')], clients)).toEqual([]);
    const fresh = watcher.next(
      [message('m1', 'Ada', 'Leader', 's1'), message('m2', 'Ada', 'Leader', 's1')],
      clients,
    );
    // "Leader" exists in both sessions; the sender's session picks the right desk.
    expect(fresh).toEqual([
      {
        id: 'm2',
        source: 'client-s1__agent-ada',
        target: 'client-s1__agent-leader',
        subject: 'subject m2',
      },
    ]);
    expect(watcher.next([message('m2', 'Ada', 'Leader', 's1')], clients)).toEqual([]);
    watcher.reset();
    expect(watcher.next([message('m3', 'Ada', 'Leader')], clients)).toEqual([]);
  });
});
