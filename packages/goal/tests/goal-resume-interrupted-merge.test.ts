import { execFile } from 'node:child_process';
import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { promisify } from 'node:util';
import { WorktreeManager } from '@wrongstack/worktree';
import { describe, expect, it } from 'vitest';
import { removeProjectFixtureDirectory } from '../../core/tests/helpers/project-server-harness.js';
import { prepareGoalGraphForResume } from '../src/goal-run-lifecycle.js';
import { PhaseGraphBuilder } from '../src/phase-graph-builder.js';
import { PhaseOrchestrator } from '../src/phase-orchestrator.js';
import type { PhaseGraph } from '../src/types.js';

const git = promisify(execFile);
const RESUME = { dir: '/wt/one', branch: 'wstack/ap/one', baseBranch: 'main' };

async function twoPhaseGraph(): Promise<PhaseGraph> {
  return new PhaseGraphBuilder({
    title: 'Interrupted merge',
    phases: ['One', 'Two'].map((name, i) => ({
      name,
      description: '',
      priority: 'high' as const,
      estimateHours: 1,
      parallelizable: false,
      taskTemplates: [
        {
          title: i === 0 ? 'first' : 'second',
          description: '',
          type: 'feature' as const,
          priority: 'high' as const,
          estimateHours: 1,
        },
      ],
    })),
  }).build();
}

/** Phase One finished its tasks in a worktree; Two has not started. */
async function savedAfterFirstPhase(integrationStatus?: string): Promise<PhaseGraph> {
  const graph = await twoPhaseGraph();
  graph.worktrees = true;
  graph.runState = 'running';
  const one = [...graph.phases.values()][0]!;
  [...one.taskGraph.nodes.values()][0]!.status = 'completed';
  one.status = 'completed';
  graph.completedPhaseIds = [one.id];
  one.metadata = {
    worktreeResume: { ...RESUME },
    ...(integrationStatus ? { integrationStatus } : {}),
  };
  return graph;
}

const noRetainedWork = {
  listManaged: async () => ({ worktrees: [], branches: [] }),
} as never as WorktreeManager;

describe('resuming a Goal whose phase merge was interrupted', () => {
  it('refuses instead of completing the Goal without the phase on base', async () => {
    const projectRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'wstack-goal-strand-'));
    const env = {
      ...process.env,
      GIT_AUTHOR_NAME: 'Goal Test',
      GIT_AUTHOR_EMAIL: 'goal@test.invalid',
      GIT_COMMITTER_NAME: 'Goal Test',
      GIT_COMMITTER_EMAIL: 'goal@test.invalid',
    };
    const run = (args: string[]) => git('git', args, { cwd: projectRoot, env });
    try {
      await run(['init', '-q']);
      await fs.writeFile(path.join(projectRoot, 'base.txt'), 'base\n');
      await run(['add', '.']);
      await run(['commit', '-q', '-m', 'base']);

      const graph = await twoPhaseGraph();
      graph.worktrees = true;
      graph.runState = 'running';
      // Hosts persist from onPhaseComplete, i.e. before the phase merges.
      // Capture that snapshot, then stop: the host process "dies" there.
      let saved: PhaseGraph | undefined;
      const first: PhaseOrchestrator = new PhaseOrchestrator({
        graph,
        worktrees: new WorktreeManager({ projectRoot }),
        ctx: {
          executeTask: async (task, _phaseId, wt) => {
            await fs.writeFile(path.join(wt!.cwd!, `${task.title}.txt`), `${task.title}\n`);
          },
          onPhaseComplete: () => {
            if (saved) return;
            saved = structuredClone(graph);
            first.stop();
          },
        },
      });
      await first.start();
      const one = [...saved!.phases.values()][0]!;
      expect(one.status).toBe('completed');
      expect(one.metadata?.['worktreeResume']).toBeDefined();
      expect(one.metadata?.['integrationStatus']).toBeUndefined();

      await expect(
        prepareGoalGraphForResume(saved!, new WorktreeManager({ projectRoot })),
      ).rejects.toThrow('merge was interrupted');
      expect(saved!.completedAt).toBeUndefined();
    } finally {
      await removeProjectFixtureDirectory(projectRoot, { maxRetries: 5, retryDelay: 50 });
    }
  }, 60_000);

  it('refuses a completed phase that kept its checkout without an integration outcome', async () => {
    const saved = await savedAfterFirstPhase();
    await expect(prepareGoalGraphForResume(saved, noRetainedWork)).rejects.toThrow(
      'merge was interrupted',
    );
  });

  it.each(['merged', 'needs_review'])(
    'still resumes when the completed phase has an integration outcome (%s)',
    async (integrationStatus) => {
      const saved = await savedAfterFirstPhase(integrationStatus);
      await expect(prepareGoalGraphForResume(saved, noRetainedWork)).resolves.toBeUndefined();
    },
  );
});
