import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { TaskGraph } from '@wrongstack/contracts/types/task-graph';
import type { WorktreeHandle, WorktreeManager } from '@wrongstack/worktree';
import { describe, expect, it } from 'vitest';
import { runFinalGate } from '../src/phase-orchestrator-final.js';
import type { IntegrationContext } from '../src/phase-orchestrator-integration.js';
import { PhaseStore } from '../src/phase-store.js';
import type { PhaseGraph, PhaseNode } from '../src/types.js';

function makeGraph(id: string, status: PhaseNode['status'] = 'pending'): PhaseGraph {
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
    status,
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
    completedPhaseIds: status === 'completed' ? ['p1'] : [],
    failedPhaseIds: [],
    createdAt: 1000,
    updatedAt: 1000,
  };
}

describe('Goal Round 2 audit regressions (F3420, F3421)', () => {
  it('isolates invalid legacy filenames and resolves concurrent legacy loads (F3420)', async () => {
    const root = await mkdtemp(join(tmpdir(), 'goal-f3420-'));
    try {
      const baseDir = join(root, 'current');
      const legacyDir = join(root, 'legacy');
      await mkdir(baseDir, { recursive: true });
      await mkdir(legacyDir, { recursive: true });

      const store = new PhaseStore({ baseDir, legacyBaseDirs: [legacyDir] });
      await store.save(makeGraph('valid-1'));
      await new PhaseStore({ baseDir: legacyDir }).save(makeGraph('legacy-good'));
      await writeFile(join(legacyDir, '.json'), '{}');
      await writeFile(join(legacyDir, `${'a'.repeat(201)}.json`), '{}');

      const listed = await store.listGoals();
      expect(listed.map((g) => g.id).sort()).toEqual(['legacy-good', 'valid-1']);

      const base2 = join(root, 'base2');
      const legacy2 = join(root, 'legacy2');
      await mkdir(legacy2, { recursive: true });
      await new PhaseStore({ baseDir: legacy2 }).save(makeGraph('race-load'));
      const store2 = new PhaseStore({ baseDir: base2, legacyBaseDirs: [legacy2] });
      const results = await Promise.all([
        store2.load('race-load'),
        store2.load('race-load'),
        store2.load('race-load'),
      ]);
      expect(results.every((r) => r?.id === 'race-load')).toBe(true);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  it('keeps an earlier committed final-repair branch when a later attempt makes no edits (F3421)', async () => {
    const handle: WorktreeHandle = {
      id: 'final-check-1',
      ownerId: 'final-check:g1',
      ownerLabel: 'Final check',
      slug: 'final-check-1',
      dir: '/tmp/final-check-1',
      branch: 'wstack/ap/final-check-1',
      baseBranch: 'main',
      status: 'active',
      createdAt: Date.now(),
      updatedAt: Date.now(),
      insertions: 0,
      deletions: 0,
      files: 0,
    };
    let commitCalls = 0;
    let releasedKeep: boolean | undefined;

    const int: IntegrationContext = {
      graph: makeGraph('g1', 'completed'),
      ctx: {
        executeTask: async () => ({ ok: true }),
        verifyGoal: async () => ({ ok: false, output: 'still failing' }),
        repairGoal: async (_f, attempt) => (attempt === 1 ? 'fixed part' : 'pre-existing'),
      },
      logger: { info: () => {}, warn: () => {}, error: () => {}, debug: () => {} } as never,
      worktrees: {
        allocate: async () => handle,
        commitAll: async () => {
          commitCalls++;
          return { committed: commitCalls === 1 };
        },
        release: async (_h: WorktreeHandle, opts?: { keep?: boolean }) => {
          releasedKeep = opts?.keep;
        },
        list: () => [handle],
      } as unknown as WorktreeManager,
      phaseWorktrees: new Map(),
      phaseMergePromise: new Map(),
      runningPhases: new Set(),
      getMergeQueue: () => Promise.resolve(),
      setMergeQueue: () => {},
      emit: () => {},
      updatePhaseStatus: () => {},
    };

    const verdict = await runFinalGate(int, 2, () => false);
    expect(commitCalls).toBe(2);
    expect(releasedKeep).toBe(true);
    expect(verdict.output).toContain('kept on branch wstack/ap/final-check-1');
  });
});
