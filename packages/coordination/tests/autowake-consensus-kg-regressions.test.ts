import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { ConsensusProtocol } from '../src/consensus-protocol.js';
import { LeaderAutoWakeController } from '../src/delegation/leader-auto-wake.js';
import { LeaderDeliveryHub } from '../src/delegation/leader-delivery-hub.js';
import { KnowledgeGraph } from '../src/knowledge-graph.js';

function deferred<T>() {
  let resolve!: (v: T) => void;
  let reject!: (e: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

describe('coordination auto-wake, consensus, and knowledge-graph regressions', () => {
  it('F45: LeaderAutoWakeController rejection rollback does not clobber noteUserInput chain reset', async () => {
    const hub = new LeaderDeliveryHub();
    const gates = [deferred<void>(), deferred<void>()];
    let idx = 0;
    const ctrl = new LeaderAutoWakeController({
      hub,
      now: () => 1_000_000,
      minWakeIntervalMs: 0,
      config: () => ({ autoWake: true, maxChainedWakes: 2 }),
    });
    ctrl.attachPort({
      isIdle: () => true,
      hasPendingUserInput: () => false,
      isConfirmPending: () => false,
      isOpen: () => true,
      isDisplayed: () => true,
      startWakeTurn: () => gates[idx++]!.promise,
    });

    const enqueue = (id: string) =>
      hub.enqueue({
        deliveryId: `del-${id}`,
        sessionId: 's',
        createdAt: 1_000_000,
        kind: 'delegation_result',
        payload: { delegationId: id, task: 'work', summary: `done ${id}`, status: 'completed' },
        wake: true,
      } as never);

    try {
      enqueue('d1');
      expect(ctrl.evaluate('s')).toBe('woken');
      gates[0]!.resolve();
      await gates[0]!.promise;
      await Promise.resolve();
      hub.take('s');

      enqueue('d2');
      expect(ctrl.evaluate('s')).toBe('woken');
      ctrl.noteUserInput('s');
      expect(ctrl.chainLength('s')).toBe(0);

      gates[1]!.reject(new Error('preempted'));
      await gates[1]!.promise.catch(() => {});
      for (let i = 0; i < 6; i++) await Promise.resolve();

      expect(ctrl.chainLength('s')).toBe(0);
    } finally {
      ctrl.dispose();
    }
  });

  it('F46: ConsensusProtocol rejects zero-voter self-approval and refuses resolveNow on settled changes', async () => {
    const makeChange = (id: string, status: string) => ({
      id,
      type: 'change',
      proposedBy: 'proposer',
      status,
      votes: [],
      description: 'desc',
      files: ['a.ts'],
      proposedAt: '2026-12-09T00:00:00Z',
    });
    const store = new Map<string, Record<string, unknown>>([
      ['c1', makeChange('c1', 'proposed')],
      ['c2', makeChange('c2', 'applied')],
    ]);
    const graph = {
      get: (id: string) => store.get(id),
      update: async (id: string, patch: Record<string, unknown>) => {
        const prev = store.get(id);
        if (prev) store.set(id, { ...prev, ...patch });
      },
    };

    const protoZero = new ConsensusProtocol({
      graph: graph as never,
      voters: [{ agentId: 'proposer', agentName: 'P', role: 'dev', weight: 1 }],
    });
    const resZero = await protoZero.resolveNow('c1');
    expect(resZero.outcome).toBe('quorum_not_met');
    expect(resZero.quorumMet).toBe(false);

    const protoSettled = new ConsensusProtocol({
      graph: graph as never,
      voters: [
        { agentId: 'proposer', agentName: 'P', role: 'dev', weight: 1 },
        { agentId: 'voter-1', agentName: 'V1', role: 'reviewer', weight: 1 },
      ],
    });
    await expect(protoSettled.resolveNow('c2')).rejects.toThrow(/ballot is closed/);
    expect(store.get('c2')?.status).toBe('applied');
  });

  it('F47: KnowledgeGraph status filter excludes non-status nodes and _prune drops all evicted pending entries', async () => {
    const dir1 = mkdtempSync(join(tmpdir(), 'ws-coord-f47-a-'));
    const dir2 = mkdtempSync(join(tmpdir(), 'ws-coord-f47-b-'));
    try {
      const gA = new KnowledgeGraph(dir1);
      await gA.add({
        type: 'fact',
        category: 'architecture',
        content: 'f',
        discoveredBy: 'a1',
        discoveredAt: '2026-12-09T00:00:00Z',
        confidence: 1,
        tags: [],
      } as never);
      await gA.add({
        type: 'goal',
        title: 'g1',
        description: 'd',
        status: 'pending',
        priority: 'medium',
        createdBy: 'a1',
        createdAt: '2026-12-09T00:00:00Z',
        tags: [],
      } as never);
      expect(gA.getAll({ status: 'done' })).toEqual([]);

      const gB = new KnowledgeGraph(dir2, 1);
      const subId = gB.subscribe('a1', { type: 'goal' });
      const n1 = await gB.add({
        type: 'goal',
        title: 'first',
        description: 'd1',
        status: 'pending',
        priority: 'medium',
        createdBy: 'a1',
        createdAt: '2026-12-09T00:00:00Z',
        tags: [],
      } as never);
      await gB.update(n1.id, { status: 'done' } as never);
      const n2 = await gB.add({
        type: 'goal',
        title: 'second',
        description: 'd2',
        status: 'pending',
        priority: 'medium',
        createdBy: 'a1',
        createdAt: '2026-12-09T00:00:01Z',
        tags: [],
      } as never);
      expect(gB.poll(subId).map((n) => n.id)).toEqual([n2.id]);
    } finally {
      rmSync(dir1, { recursive: true, force: true });
      rmSync(dir2, { recursive: true, force: true });
    }
  });
});
