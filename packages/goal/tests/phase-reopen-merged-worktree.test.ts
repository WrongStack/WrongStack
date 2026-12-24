import { execFile } from 'node:child_process';
import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { promisify } from 'node:util';
import { WorktreeManager } from '@wrongstack/worktree';
import { describe, expect, it } from 'vitest';
import { removeProjectFixtureDirectory } from '../../core/tests/helpers/project-server-harness.js';
import { PhaseGraphBuilder } from '../src/phase-graph-builder.js';
import { PhaseOrchestrator } from '../src/phase-orchestrator.js';
import type { PhaseGraph, PhaseNode } from '../src/types.js';

const git = promisify(execFile);
const RESUME = { dir: '/wt/one', branch: 'wstack/ap/one', baseBranch: 'main' };

function taskTemplate(title: string) {
  return {
    title,
    description: '',
    type: 'feature' as const,
    priority: 'high' as const,
    estimateHours: 1,
  };
}

async function twoPhaseGraph(): Promise<PhaseGraph> {
  return new PhaseGraphBuilder({
    title: 'Reopen merged phase',
    phases: ['One', 'Two'].map((name, i) => ({
      name,
      description: '',
      priority: 'high' as const,
      estimateHours: 1,
      parallelizable: false,
      taskTemplates: [taskTemplate(i === 0 ? 'first' : 'second')],
    })),
  }).build();
}

/** Phase One finished with the given integration outcome; its task is done. */
async function finishedFirstPhase(integrationStatus: string): Promise<{
  graph: PhaseGraph;
  one: PhaseNode;
  taskId: string;
}> {
  const graph = await twoPhaseGraph();
  const one = [...graph.phases.values()][0]!;
  const task = [...one.taskGraph.nodes.values()][0]!;
  task.status = 'completed';
  one.status = integrationStatus === 'not_merged_failed_phase' ? 'failed' : 'completed';
  one.metadata = { worktreeResume: { ...RESUME }, integrationStatus };
  return { graph, one, taskId: task.id };
}

describe('reopening a phase from the board', () => {
  it('runs work added to an already merged phase instead of failing it', async () => {
    const projectRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'wstack-goal-reopen-'));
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
      const [one, two] = [...graph.phases.values()];
      const ran: string[] = [];
      const failures: string[] = [];
      const orchestrator: PhaseOrchestrator = new PhaseOrchestrator({
        graph,
        worktrees: new WorktreeManager({ projectRoot }),
        ctx: {
          onPhaseFail: (_phase, error) => failures.push(error.message),
          executeTask: async (task, _phaseId, wt) => {
            if (!wt?.cwd) throw new Error('phase worktree missing');
            ran.push(task.title);
            await fs.writeFile(path.join(wt.cwd, `${task.title}.txt`), `${task.title}\n`);
            // Phase One merged and released its checkout before Two started.
            if (task.title === 'second') {
              expect(one!.metadata?.['integrationStatus']).toBe('merged');
              orchestrator.addTask(one!.id, { title: 'added' });
            }
          },
        },
      });
      await orchestrator.start();

      expect(failures).toEqual([]);
      expect(ran).toEqual(['first', 'second', 'added']);
      expect(one!.status).toBe('completed');
      expect(two!.status).toBe('completed');
      expect(one!.metadata?.['integrationStatus']).toBe('merged');
      expect(graph.completedAt).toEqual(expect.any(Number));
      expect(await fs.readFile(path.join(projectRoot, 'added.txt'), 'utf8')).toContain('added');
    } finally {
      await removeProjectFixtureDirectory(projectRoot, { maxRetries: 5, retryDelay: 50 });
    }
  }, 180_000);

  it('drops the released checkout identity when a merged phase task is retried', async () => {
    const { graph, one, taskId } = await finishedFirstPhase('merged');
    const orchestrator = new PhaseOrchestrator({ graph, ctx: { executeTask: async () => {} } });

    expect(orchestrator.requeueTask(taskId)).toBe(true);

    expect(one.status).toBe('pending');
    expect(one.metadata?.['integrationStatus']).toBeUndefined();
    expect(one.metadata?.['worktreeResume']).toBeUndefined();
  });

  it.each(['needs_review', 'not_merged_failed_phase'])(
    'keeps an unmerged (%s) checkout adoptable when the phase is reopened',
    async (integrationStatus) => {
      const { graph, one, taskId } = await finishedFirstPhase(integrationStatus);
      const orchestrator = new PhaseOrchestrator({ graph, ctx: { executeTask: async () => {} } });

      expect(orchestrator.requeueTask(taskId)).toBe(true);

      expect(one.status).toBe('pending');
      expect(one.metadata?.['integrationStatus']).toBeUndefined();
      expect(one.metadata?.['worktreeResume']).toEqual(RESUME);
    },
  );
});
