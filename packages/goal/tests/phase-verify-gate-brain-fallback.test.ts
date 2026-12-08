import { describe, expect, it } from 'vitest';
import { runPhaseVerifyGate } from '../src/phase-orchestrator-gates.js';
import type { IntegrationContext } from '../src/phase-orchestrator-integration.js';
import type { PhaseNode } from '../src/types.js';

function makePhase(): PhaseNode {
  return {
    id: 'p1',
    name: 'Build',
    description: 'build',
    status: 'running',
    priority: 1,
    dependsOn: [],
    taskGraph: {
      id: 'tg1',
      nodes: new Map(),
      edges: [],
      rootNodes: [],
      createdAt: 1,
      updatedAt: 1,
    },
    createdAt: 1,
    updatedAt: 1,
  } as unknown as PhaseNode;
}

describe('runPhaseVerifyGate advisory brain fallback', () => {
  it('falls back to continue_repair when brain.decide throws', async () => {
    let verifyCalls = 0;
    let repairCalls = 0;
    const phase = makePhase();
    const int = {
      emit: () => {},
      worktrees: undefined,
      phaseWorktrees: new Map(),
      graph: { worktrees: false },
      ctx: {
        sessionId: 's1',
        verifyPhase: async () => {
          verifyCalls++;
          return verifyCalls < 3 ? { ok: false, output: `fail ${verifyCalls}` } : { ok: true };
        },
        repairPhase: async () => {
          repairCalls++;
        },
        brain: {
          decide: async () => {
            throw new Error('brain offline');
          },
        },
      },
    } as unknown as IntegrationContext;

    const result = await runPhaseVerifyGate(int, phase, 3, () => false);
    expect(result).toEqual({ ok: true });
    expect(verifyCalls).toBe(3);
    expect(repairCalls).toBe(2);
    expect(phase.metadata?.['brainRegressionDecision']).toBe('continue_repair');
  });
});
