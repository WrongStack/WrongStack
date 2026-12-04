import { describe, expect, it } from 'vitest';
import {
  agentDispatches,
  campusDispatches,
  DISPATCH_WINDOW,
  mergeAgentDispatches,
  mergeDispatches,
  nextCameraDispatch,
} from '../src/office/campus/campus-dispatch';
import { buildCampusModel } from '../src/office/campus/campus-model';
import { buildCampusNav } from '../src/office/campus/campus-nav';
import { campusFiles, campusToolReceipts } from '../src/office/campus/campus-operations';
import { workstationMode } from '../src/office/campus/campus-workstation';
import type { ResolvedClient } from '../src/office/OfficeMapCanvas/resolve';
import type { VizEvent } from '../src/office/types';

const NOW = 1_800_000_000_000;

function client(id: string, dir: string, provider: string, model = 'model'): ResolvedClient {
  return {
    id,
    sessionId: `2026-12-03/${id}`,
    workingDir: dir,
    type: 'webui',
    label: id,
    sublabel: 'WebUI',
    status: 'active',
    agents: [
      {
        officeId: `${id}:leader`,
        serverId: 'leader',
        name: id,
        provider,
        model,
        status: 'active',
        iteration: 1,
        toolCalls: 1,
        costUsd: 0,
        tokensIn: 0,
        tokensOut: 0,
        presenceSource: 'registry',
      },
    ],
  };
}

function event(
  sessionId: string | undefined,
  id: string,
  name: string,
  data: Record<string, unknown> = {},
  at = NOW - 200,
): VizEvent {
  return {
    id,
    kind: 'tool:executed',
    source: name,
    label: name,
    timestamp: at,
    data: { id, name, sessionId, ok: true, ...data },
  };
}

describe('Campus operations', () => {
  it('switches workstation gestures and displays with work that belongs to the agent', () => {
    const clients = [client('sess-a', '/work/tree-a', 'provider-a')];
    const model = buildCampusModel(clients, NOW);
    const active = new Set(model.agents.map((agent) => agent.id));
    const agent = model.agents[0]!;
    const mode = (source: VizEvent[]) => {
      const dispatches = campusDispatches(
        model,
        clients,
        campusToolReceipts(model.agents, source),
        [],
        source,
      );
      return workstationMode(
        agent,
        mergeAgentDispatches(new Map(), dispatches, active).get(agent.id) ?? [],
        NOW,
      );
    };
    const edit = event('sess-a', 'write-id', 'edit_file');
    expect(mode([])).toBe('waiting');
    expect(mode([{ ...edit, kind: 'tool:started' }])).toBe('editing');
    expect(mode([edit])).toBe('reading');
    expect(mode([event('sess-a', 'shell-id', 'bash')])).toBe('terminal');
    expect(mode([{ ...edit, kind: 'provider:call' }])).toBe('waiting');
    expect(
      mode([event('sess-a', 'hook-id', 'edit_file', { ok: false, blockedByHook: true })]),
    ).toBe('warning');
    expect(mode([event('sess-b', 'foreign-id', 'bash')])).toBe('waiting');
    expect(mode([event('sess-a', 'old-id', 'bash', {}, NOW - DISPATCH_WINDOW - 1)])).toBe(
      'waiting',
    );
    expect(workstationMode({ activity: 'break', tool: 'edit_file' }, [], NOW)).toBe('off');
    expect(workstationMode({ activity: 'working', tool: 'edit_file' }, [], NOW)).toBe('editing');
  });

  it('keeps same-named leaders and their relative file paths scoped to their workspaces', () => {
    const model = buildCampusModel(
      [
        client('sess-a', '/work/tree-a', 'provider-a'),
        client('sess-b', '/work/tree-b', 'provider-b'),
      ],
      NOW,
    );
    const receipts = campusToolReceipts(model.agents, [
      event('sess-a', 'receipt', 'read', { input: { path: 'src/index.ts', line: 42 } }),
      event('sess-b', 'receipt', 'read', { input: { path: 'src/index.ts', line: 12 } }),
      event(undefined, 'unscoped', 'read', { input: { path: 'unknown.ts' } }),
    ]);
    expect(
      campusFiles(model.agents, receipts).map(({ path, line, agent }) => [path, line, agent.name]),
    ).toEqual([
      ['/work/tree-a/src/index.ts', 42, 'sess-a'],
      ['/work/tree-b/src/index.ts', 12, 'sess-b'],
    ]);
    expect(model.machines.map((rack) => rack.provider)).toEqual(['provider-a', 'provider-b']);
  });

  it('classifies resource panels and distinguishes hook blocks from normal failures', () => {
    const model = buildCampusModel([client('sess-a', '/work/tree-a', 'provider-a')], NOW);
    const receipts = campusToolReceipts(model.agents, [
      event('sess-a', 'memory', 'memory_search'),
      event('sess-a', 'github', 'mcp__github__pull_request_read'),
      event('sess-a', 'blocked', 'write', { ok: false, blockedByHook: true }),
      event('sess-a', 'failure', 'grep', { ok: false }),
      event('sess-a', 'stale', 'kanban_read', {}, NOW - 45_000),
    ]);
    expect(
      receipts.filter((entry) => entry.hookBlocked).map((entry) => entry.call.toolName),
    ).toEqual(['write']);
    expect(receipts.map((entry) => entry.station).sort()).toEqual([
      'github',
      'kanban',
      'memory',
      'tools',
      'tools',
    ]);
  });

  it('merges registry and event receipts without losing canonical file paths or guard metadata', () => {
    const source = client('sess-a', '/work/tree-a', 'provider-a');
    const [leader] = source.agents;
    if (!leader) throw new Error('missing fixture leader');
    leader.recentTools = [
      {
        id: 'tool-id',
        name: 'write',
        startedAt: NOW - 500,
        completedAt: NOW - 200,
        durationMs: 300,
        ok: false,
        input: { path: 'relative.ts' },
      },
    ];
    const model = buildCampusModel([source], NOW);
    const receipts = campusToolReceipts(model.agents, [
      event('sess-a', 'tool-id', 'write', {
        ok: false,
        blockedByHook: true,
        fileTargets: [{ filePath: '/work/tree-a/canonical.ts', line: 3 }],
      }),
    ]);
    expect(receipts).toHaveLength(1);
    expect(receipts[0]).toMatchObject({ station: 'files', hookBlocked: true });
    expect(campusFiles(model.agents, receipts)[0]).toMatchObject({
      path: '/work/tree-a/canonical.ts',
      line: 3,
    });
  });

  it('routes people around the courtyard hedges and leaves the plaza open', () => {
    const { layout } = buildCampusModel([client('sess-a', '/work/tree-a', 'provider-a')], NOW);
    const nav = buildCampusNav(layout);
    const { x, z } = { x: -17, z: -10.1 };
    expect(nav.walkable(x, z)).toBe(false);
    expect(nav.walkable(5.25, -4.25)).toBe(true);
    const route = nav.findPath({ x, z: z - 4 }, { x, z: z + 4 });
    expect(route?.length).toBeGreaterThan(2);
    expect(route?.every((point) => nav.walkable(point.x, point.z))).toBe(true);
  });

  it('routes a model response from the matching rack to its own session leader', () => {
    const clients = [
      client('sess-a', '/work/tree-a', 'provider-a'),
      client('sess-b', '/work/tree-b', 'provider-b'),
    ];
    const model = buildCampusModel(clients, NOW);
    const response: VizEvent = {
      id: 'response',
      kind: 'provider:response',
      source: 'provider',
      target: 'leader',
      label: '80 in / 19 out',
      timestamp: NOW,
      data: { sessionId: 'sess-b' },
    };
    const events = campusDispatches(
      model,
      clients,
      [],
      [],
      [response, { ...response, id: 'unscoped', data: undefined }],
    );
    expect(events.find((entry) => entry.id === 'response')).toMatchObject({
      from: {
        kind: 'rack',
        id: model.machines.find((machine) => machine.provider === 'provider-b')?.id,
      },
      to: { kind: 'agent', id: 'sess-b:leader' },
    });
    expect(events.find((entry) => entry.id === 'unscoped')).toMatchObject({
      to: { kind: 'station', id: 'providers' },
    });
    expect(events.find((entry) => entry.id === 'unscoped')?.agent).toBeUndefined();
  });

  it('prioritizes recent failures and keeps an inspectable event after the feed rolls forward', () => {
    const clients = [client('sess-a', '/work/tree-a', 'provider-a')];
    const model = buildCampusModel(clients, NOW);
    const receipts = campusToolReceipts(model.agents, [
      event('sess-a', 'read-id', 'read', { input: { path: 'report.ts' } }, NOW - 200),
      event('sess-a', 'blocked-id', 'edit', { ok: false, blockedByHook: true }, NOW - 500),
    ]);
    const events = campusDispatches(model, clients, receipts, [], []);
    expect(nextCameraDispatch(events, NOW)).toMatchObject({
      state: 'failed',
      label: 'edit',
      hookBlocked: true,
    });
    expect(nextCameraDispatch(events, NOW + 20_000)).toBeUndefined();
    expect(mergeDispatches(events, [events[0]!, events[0]!])).toHaveLength(2);
  });

  it('retains a quiet agent’s file activity across a busy project feed', () => {
    const clients = [
      client('sess-a', '/work/tree-a', 'provider-a'),
      client('sess-b', '/work/tree-b', 'provider-b'),
    ];
    const model = buildCampusModel(clients, NOW);
    const active = new Set(model.agents.map((agent) => agent.id));
    const events = [
      ...Array.from({ length: 75 }, (_, index) =>
        event('sess-a', `read-${index}`, 'read', { input: { path: 'busy.ts' } }, NOW - index),
      ),
      event('sess-b', 'own-file', 'edit', { input: { path: 'quiet.ts', line: 42 } }, NOW - 400),
    ];
    const dispatches = campusDispatches(
      model,
      clients,
      campusToolReceipts(model.agents, events),
      [],
      [],
    );
    expect(mergeDispatches([], dispatches).some(({ agent }) => agent?.id === 'sess-b:leader')).toBe(
      false,
    );
    const history = mergeAgentDispatches(new Map(), dispatches, active);
    expect(history.get('sess-a:leader')).toHaveLength(5);
    expect(history.get('sess-b:leader')).toEqual([
      expect.objectContaining({ file: { path: '/work/tree-b/quiet.ts', line: 42 } }),
    ]);
    expect(mergeAgentDispatches(history, [], new Set(['sess-a:leader'])).has('sess-b:leader')).toBe(
      false,
    );
  });

  it('replaces a tool start with its hook result and rejects a replayed start', () => {
    const clients = [client('sess-a', '/work/tree-a', 'provider-a')];
    const model = buildCampusModel(clients, NOW);
    const active = new Set(['sess-a:leader']);
    const started: VizEvent = { ...event('sess-a', 'same-call', 'write'), kind: 'tool:started' };
    const failed = event(
      'sess-a',
      'same-call',
      'write',
      {
        ok: false,
        blockedByHook: true,
        durationMs: 120,
      },
      NOW,
    );
    const dispatches = (entry: VizEvent) =>
      campusDispatches(model, clients, campusToolReceipts(model.agents, [entry]), [], []);
    const pending = mergeAgentDispatches(new Map(), dispatches(started), active);
    expect(pending.get('sess-a:leader')?.[0]?.state).toBe('running');
    const complete = mergeAgentDispatches(pending, dispatches(failed), active);
    const replay = mergeAgentDispatches(
      complete,
      dispatches({ ...started, timestamp: NOW + 1 }),
      active,
    );
    expect(replay.get('sess-a:leader')).toEqual([
      expect.objectContaining({ state: 'failed', hookBlocked: true, durationMs: 120 }),
    ]);
  });

  it('records an agent status change once across successive registry snapshots', () => {
    const initial = client('sess-a', '/work/tree-a', 'provider-a');
    const next = client('sess-a', '/work/tree-a', 'provider-a');
    next.agents[0]!.status = 'error';
    const before = buildCampusModel([initial], NOW);
    const after = buildCampusModel([next], NOW + 1_000);
    expect(agentDispatches(before, after, NOW + 1_000)).toEqual([
      expect.objectContaining({
        state: 'failed',
        activity: 'blocked',
        to: { kind: 'agent', id: 'sess-a:leader' },
      }),
    ]);
    expect(agentDispatches(after, after, NOW + 2_000)).toEqual([]);
  });
});
