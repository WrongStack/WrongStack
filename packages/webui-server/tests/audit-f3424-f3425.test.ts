import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { TaskGraph } from '@wrongstack/contracts/types/task-graph';
import { describe, expect, it } from 'vitest';
import type { WebSocket } from 'ws';
import { PhaseStore } from '../../goal/src/phase-store.js';
import type { PhaseGraph, PhaseNode } from '../../goal/src/types.js';
import { GoalWebSocketHandler } from '../src/server/goal-ws-handler.js';

function makeGraph(id: string): PhaseGraph {
  const tg: TaskGraph = {
    id: `tg-${id}`,
    specId: 'spec-1',
    title: 'Tasks',
    nodes: new Map(),
    edges: [],
    rootNodes: [],
    createdAt: 1000,
    updatedAt: 1000,
  };
  const phase: PhaseNode = {
    id: 'p1',
    name: 'P1',
    description: 'P1',
    status: 'pending',
    dependsOn: [],
    taskGraph: tg,
    nextPhases: [],
    parallelizable: false,
    priority: 'medium',
    estimateHours: 0,
    assignedAgents: [],
    createdAt: 1000,
    updatedAt: 1000,
  };
  return {
    id,
    title: `Goal ${id}`,
    description: 'desc',
    phases: new Map([[phase.id, phase]]),
    rootPhaseIds: [phase.id],
    autonomous: false,
    stopOnComplete: false,
    activePhaseIds: [],
    completedPhaseIds: [],
    failedPhaseIds: [],
    createdAt: 1000,
    updatedAt: 1000,
  };
}

function makeWs(readyState = 1) {
  const sent: string[] = [];
  const ws = {
    readyState,
    send: (data: string) => sent.push(data),
    on: () => {},
    off: () => {},
    once: () => {},
  } as unknown as WebSocket;
  return { ws, sent };
}

describe('WebUI server Round 2 Goal routing regressions (F3424, F3425)', () => {
  it('ignores invalid budget messages from closed sockets or disposed handlers (F3424)', async () => {
    const root = await mkdtemp(join(tmpdir(), 'webui-f3424-'));
    try {
      const baseDir = join(root, 'goals');
      await mkdir(baseDir, { recursive: true });
      const store = new PhaseStore({ baseDir });
      const handler = new GoalWebSocketHandler(
        {} as never,
        {} as never,
        { info: () => {}, warn: () => {}, error: () => {}, debug: () => {} } as never,
        baseDir,
        { emit: () => {}, on: () => () => {} } as never,
        root,
        undefined,
        undefined,
        undefined,
        undefined,
        store,
      );
      const other = makeWs(1);
      const closed = makeWs(3);
      handler.addClient(other.ws);
      handler.addClient(closed.ws);
      await handler.handleMessage(closed.ws, {
        type: 'goal.start',
        payload: { goalId: 'g-bad', budget: { maxTasks: -5 } },
      } as never);
      expect(other.sent.some((m) => m.includes('Invalid Goal budget'))).toBe(false);

      handler.dispose();
      await handler.handleMessage(other.ws, {
        type: 'goal.start',
        payload: { goalId: 'g-bad2', budget: { maxTasks: -5 } },
      } as never);
      expect(other.sent.some((m) => m.includes('Invalid Goal budget'))).toBe(false);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  it('serializes concurrent cold-load initialization in routeToSelectedGoal (F3425)', async () => {
    const root = await mkdtemp(join(tmpdir(), 'webui-f3425-'));
    try {
      const baseDir = join(root, 'goals');
      await mkdir(baseDir, { recursive: true });
      const rawStore = new PhaseStore({ baseDir });
      await rawStore.save(makeGraph('existing-goal'));

      let loadEntered!: () => void;
      const loadEnteredP = new Promise<void>((r) => {
        loadEntered = r;
      });
      let releaseLoad!: () => void;
      const loadGate = new Promise<void>((r) => {
        releaseLoad = r;
      });
      const gatedStore = Object.create(rawStore) as PhaseStore;
      gatedStore.load = async (id: string) => {
        loadEntered();
        await loadGate;
        return rawStore.load(id);
      };

      const handler = new GoalWebSocketHandler(
        {} as never,
        {} as never,
        { info: () => {}, warn: () => {}, error: () => {}, debug: () => {} } as never,
        baseDir,
        { emit: () => {}, on: () => () => {} } as never,
        root,
        undefined,
        undefined,
        undefined,
        undefined,
        gatedStore,
      );
      const ws1 = makeWs();
      const ws2 = makeWs();
      handler.addClient(ws1.ws);
      handler.addClient(ws2.ws);

      const p1 = handler.handleMessage(ws1.ws, {
        type: 'goal.load',
        payload: { goalId: 'existing-goal' },
      } as never);
      await loadEnteredP;
      const p2 = handler.handleMessage(ws2.ws, {
        type: 'goal.status',
        payload: { goalId: 'existing-goal' },
      } as never);
      const p3 = handler.handleMessage(ws2.ws, {
        type: 'goal.start',
        payload: { goalId: 'existing-goal', goal: 'overwrite', phases: [] },
      } as never);
      releaseLoad();
      await Promise.all([p1, p2, p3]);

      const goalsMap = (handler as unknown as { goals: Map<string, { graph: PhaseGraph | null }> })
        .goals;
      expect(goalsMap.has('existing-goal')).toBe(true);
      expect(goalsMap.get('existing-goal')?.graph?.id).toBe('existing-goal');
      expect(ws1.sent.some((m) => m.includes('"goal.state"'))).toBe(true);
      expect(ws2.sent.some((m) => m.includes('This Goal already exists'))).toBe(true);
      handler.dispose();
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });
});
