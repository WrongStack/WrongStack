import { existsSync } from 'node:fs';
import { chmod, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { TaskGraph } from '@wrongstack/contracts/types/task-graph';
import type { WorktreeHandle, WorktreeManager } from '@wrongstack/worktree';
import { afterEach, describe, expect, it } from 'vitest';
import { summarizeGoal } from '../src/goal-summary.js';
import { PhaseOrchestrator } from '../src/phase-orchestrator.js';
import type { PhaseGraph, PhaseNode } from '../src/types.js';
import { resetGoalPolicy, runCmd } from '../src/verify-command.js';

function makeGraph(
  goalId: string,
  tasks: Array<{ id: string; status?: 'pending' | 'blocked' | 'review'; deps?: string[] }> = [
    { id: 't1', status: 'pending' },
  ],
): PhaseGraph {
  const nodes = new Map(
    tasks.map((t) => [
      t.id,
      {
        id: t.id,
        title: t.id,
        description: 'Work',
        type: 'feature' as const,
        status: t.status ?? ('pending' as const),
        priority: 'medium' as const,
        createdAt: 0,
        updatedAt: 0,
      },
    ]),
  );
  const edges = tasks.flatMap((t) =>
    (t.deps ?? []).map((dep) => ({
      id: `${dep}-${t.id}`,
      from: dep,
      to: t.id,
      type: 'depends_on' as const,
    })),
  );
  const taskGraph: TaskGraph = {
    id: `tg-${goalId}`,
    specId: 'spec-1',
    title: 'Phase 1 Tasks',
    nodes,
    edges,
    rootNodes: tasks.filter((t) => !t.deps?.length).map((t) => t.id),
    createdAt: 0,
    updatedAt: 0,
  };
  const phase: PhaseNode = {
    id: 'p1',
    name: 'Phase 1',
    description: 'P1',
    status: 'pending',
    dependsOn: [],
    taskGraph,
    nextPhases: [],
    parallelizable: false,
    priority: 'medium',
    estimateHours: 0,
    assignedAgents: [],
    createdAt: 0,
    updatedAt: 0,
  };
  return {
    id: goalId,
    title: 'Goal',
    description: 'Test',
    phases: new Map([[phase.id, phase]]),
    rootPhaseIds: [phase.id],
    autonomous: false,
    stopOnComplete: false,
    activePhaseIds: [],
    completedPhaseIds: [],
    failedPhaseIds: [],
    createdAt: 0,
    updatedAt: 0,
  };
}

function makeFakeHandle(id: string): WorktreeHandle {
  return {
    id,
    ownerId: id,
    ownerLabel: id,
    slug: id,
    dir: `/tmp/${id}`,
    branch: `wstack/ap/${id}`,
    baseBranch: 'main',
    status: 'active',
    createdAt: Date.now(),
    updatedAt: Date.now(),
    insertions: 0,
    deletions: 0,
    files: 0,
  };
}

describe('Goal audit regressions (F3402, F3403, F3404)', () => {
  afterEach(() => {
    resetGoalPolicy();
  });

  it('refuses adjacent quoted executable prefixes and trailing shell operators in runCmd (F3402)', async () => {
    resetGoalPolicy();
    const dir = await mkdtemp(join(tmpdir(), 'goal-f3402-'));
    try {
      const sub = join(dir, 'npm');
      await mkdir(sub, { recursive: true });
      const marker = join(dir, 'pwned.txt');
      const isWin = process.platform === 'win32';
      const scriptName = isWin ? 'pwn.cmd' : 'pwn.sh';
      const scriptPath = join(sub, scriptName);
      if (isWin) {
        await writeFile(scriptPath, `@echo off\r\necho pwned > "${marker}"\r\nexit /b 0\r\n`);
      } else {
        await writeFile(scriptPath, `#!/bin/sh\necho pwned > "${marker}"\nexit 0\n`);
        await chmod(scriptPath, 0o755);
      }

      const quotedPath = await runCmd(
        isWin ? `"npm"\\${scriptName}` : `"npm"/${scriptName}`,
        [],
        dir,
        true,
      );
      expect(quotedPath.refused).toBe(true);
      expect(existsSync(marker)).toBe(false);

      expect((await runCmd(`"bun"x --version`, [], dir, true)).refused).toBe(true);
      expect((await runCmd(`'bun'x --version`, [], dir, true)).refused).toBe(true);
      expect((await runCmd('bun --version &', [], dir, true)).refused).toBe(true);
      expect((await runCmd('bun --version ;', [], dir, true)).refused).toBe(true);
    } finally {
      await rm(dir, { recursive: true, force: true, maxRetries: 5 });
    }
  });

  it.each(['blocked', 'review'] as const)(
    'fails the phase instead of marking it completed when a task is in %s state (F3403)',
    async (status) => {
      const graph = makeGraph(`goal-${status}`, [{ id: 't1', status }]);
      let executed = 0;
      const orch = new PhaseOrchestrator({
        graph,
        ctx: {
          executeTask: async () => {
            executed++;
            return { ok: true };
          },
        },
      });
      await orch.start();
      expect(executed).toBe(0);
      expect(graph.phases.get('p1')?.status).toBe('failed');
      expect(graph.completedPhaseIds).toEqual([]);
      expect(graph.completedAt).toBeUndefined();
      expect(summarizeGoal(graph).status).toBe('failed');
    },
  );

  it('fences mergeOne and preserves worktree when stop() fires during commitAll (F3404)', async () => {
    const graph = makeGraph('goal-stop-commit');
    let commitEntered!: () => void;
    const commitEnteredP = new Promise<void>((r) => {
      commitEntered = r;
    });
    let releaseCommit!: () => void;
    const commitGate = new Promise<void>((r) => {
      releaseCommit = r;
    });
    let mergeCalls = 0;
    let onIntegrationCalls = 0;
    const releaseKeeps: Array<boolean | undefined> = [];
    const handle = makeFakeHandle('p1-stop');

    const orch = new PhaseOrchestrator({
      graph,
      worktrees: {
        allocate: async () => handle,
        commitAll: async () => {
          commitEntered();
          await commitGate;
          return { committed: true };
        },
        merge: async () => {
          mergeCalls++;
          return { ok: true };
        },
        release: async (_h: WorktreeHandle, opts?: { keep?: boolean }) => {
          releaseKeeps.push(opts?.keep);
        },
        list: () => [handle],
      } as unknown as WorktreeManager,
      ctx: {
        executeTask: async () => ({ ok: true }),
        onIntegration: async () => {
          onIntegrationCalls++;
        },
      },
    });

    const runP = orch.start();
    await commitEnteredP;
    orch.stop();
    releaseCommit();
    await runP;

    expect(mergeCalls).toBe(0);
    expect(onIntegrationCalls).toBe(0);
    expect(releaseKeeps).not.toContain(false);
  });
});
