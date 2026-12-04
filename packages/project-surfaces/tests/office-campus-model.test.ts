import { describe, expect, it } from 'vitest';
import { campusDispatches } from '../src/office/campus/campus-dispatch';
import { DESK_COLUMNS, layoutCampus } from '../src/office/campus/campus-layout';
import { buildCampusModel, stickyDeskCapacity } from '../src/office/campus/campus-model';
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
    // Seven desks need three rows; a full single row of desks needs one.
    const single = layoutCampus([{ id: 'c', deskCount: DESK_COLUMNS }]).buildings[0];
    expect(layout.buildings[0]?.depth).toBeGreaterThan(single?.depth ?? Number.POSITIVE_INFINITY);
  });

  it('grows further rows north instead of overlapping when there are many sessions', () => {
    const offices = Array.from({ length: 6 }, (_, i) => ({ id: `o${i}`, deskCount: 4 }));
    const layout = layoutCampus(offices);
    const first = layout.buildings[0];
    // The first office whose front lies north of the first row's front starts the next row.
    const nextRow = layout.buildings.find(
      (b) => b.center.z + b.depth / 2 < (first?.center.z ?? 0) + (first?.depth ?? 0) / 2 - 1,
    );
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
    const statuses: ClientStatus[] = [
      'active',
      'streaming',
      'error',
      'idle',
      'completed',
      'offline',
    ];
    const c = client(
      'client-s1',
      statuses.map((status) => agent('client-s1', `a-${status}`, status)),
    );
    const activity = new Map(
      buildCampusModel([c], NOW).agents.map((a) => [a.serverId, a.activity]),
    );
    expect(Object.fromEntries(activity)).toEqual({
      'a-active': 'working',
      'a-streaming': 'working',
      'a-error': 'blocked',
      'a-idle': 'break',
      'a-completed': 'break',
      'a-offline': 'away',
    });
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

  it('seats agents on a break without collisions, stable for a while, then moves them on', () => {
    const resting = Array.from({ length: 10 }, (_, i) => agent('client-s1', `w${i}`, 'completed'));
    const spots = (agents: ResolvedAgent[], at: number) =>
      new Map(
        buildCampusModel([client('client-s1', agents)], at).agents.map((a) => [
          a.serverId,
          `${a.target.x.toFixed(2)},${a.target.z.toFixed(2)}`,
        ]),
      );
    const first = spots(resting, NOW);
    expect(new Set(first.values()).size).toBe(resting.length);
    // Same moment, different order: everyone keeps their seat.
    expect(spots([...resting].reverse(), NOW + 1_000)).toEqual(first);
    // Minutes later the rotation has moved people elsewhere.
    expect([...spots(resting, NOW + 10 * 60_000).values()]).not.toEqual([...first.values()]);
  });

  it('keeps the approach side of chairs and benches when agents go on a break', () => {
    const agents = Array.from({ length: 10 }, (_, i) => agent('client-s1', `w${i}`, 'completed'));
    const model = buildCampusModel([client('client-s1', agents)], NOW);
    const seated = model.agents.filter(({ target }) => target.pose === 'sit');
    expect(seated.length).toBeGreaterThan(0);
    for (const { target } of seated) {
      const spot = model.layout.breakSpots.find(
        (seat) => seat.x === target.x && seat.z === target.z,
      );
      expect(spot?.approach).toBeDefined();
      expect(target.approach).toBe(spot?.approach);
    }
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

describe('campus mailbox activity', () => {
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

  it('keeps dated mail in the activity panel and resolves its sender to the right office', () => {
    const clients = [
      client('client-s1', [
        agent('client-s1', 'leader', 'idle', { name: 'Leader' }),
        agent('client-s1', 'ada', 'active', { name: 'Ada' }),
      ]),
      client('client-s2', [agent('client-s2', 'leader', 'idle', { name: 'Leader' })]),
    ];
    const model = buildCampusModel(clients, NOW);
    const entries = campusDispatches(
      model,
      clients,
      [],
      [message('m2', 'Ada', 'Leader', 's1')],
      [],
    );
    expect(entries).toMatchObject([
      {
        id: 'mail:m2',
        label: 'subject m2',
        kind: 'mail',
        at: NOW,
        from: { kind: 'agent', id: 'client-s1__agent-ada' },
        to: { kind: 'mailbox', id: 'mailbox' },
      },
    ]);
  });
});
