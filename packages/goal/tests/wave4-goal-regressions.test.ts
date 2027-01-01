import { describe, expect, it } from 'vitest';
import { movePhaseTask } from '../src/phase-board-mutations.js';
import { isGraphComplete } from '../src/phase-orchestrator-queries.js';

describe('Wave 4 Goal regressions (F988, F989)', () => {
  it('F988: isGraphComplete returns false for empty phase graphs', () => {
    expect(isGraphComplete({ id: 'g1', phases: new Map(), failedPhaseIds: [] } as never)).toBe(
      false,
    );
    expect(
      isGraphComplete({
        id: 'g2',
        phases: new Map([['p1', { id: 'p1', status: 'completed' }]]),
        failedPhaseIds: [],
      } as never),
    ).toBe(true);
  });

  it('F989: movePhaseTask reopens failed source phase when dependents become pending', () => {
    const t1 = { id: 't1', title: 'T1', status: 'failed', createdAt: 1, updatedAt: 1 };
    const t2 = { id: 't2', title: 'T2', status: 'blocked', createdAt: 1, updatedAt: 1 };
    const phaseA = {
      id: 'phaseA',
      title: 'A',
      status: 'failed',
      taskGraph: {
        nodes: new Map([
          ['t1', t1],
          ['t2', t2],
        ]),
        edges: [{ from: 't1', to: 't2', type: 'depends_on' }],
        rootNodes: ['t1'],
        updatedAt: 1,
      },
    };
    const phaseB = {
      id: 'phaseB',
      title: 'B',
      status: 'pending',
      taskGraph: { nodes: new Map(), edges: [], rootNodes: [], updatedAt: 1 },
    };
    const graph = {
      id: 'g1',
      phases: new Map([
        ['phaseA', phaseA],
        ['phaseB', phaseB],
      ]),
      failedPhaseIds: ['phaseA'],
      completedPhaseIds: [],
      activePhaseIds: [],
      updatedAt: 1,
    };
    const ctx = {
      graph,
      trackerCache: new Map(),
      phaseWorktrees: new Map(),
      updatePhaseStatus: (phase: { status: string }, status: string) => {
        phase.status = status;
      },
      emit: () => {},
    };
    expect(movePhaseTask(ctx as never, 't1', 'phaseB')).toBe(true);
    expect(t2.status).toBe('pending');
    expect(phaseA.status).toBe('pending');
    expect(graph.failedPhaseIds).not.toContain('phaseA');
  });
});
