import type { WorktreeManager } from '@wrongstack/worktree';
import type { PhaseStore } from './phase-store.js';
import type { PhaseGraph } from './types.js';

/** Re-read only under ownership. Never run a stale caller snapshot or silently switch workspaces. */
export async function claimedGoalGraph(
  store: Pick<PhaseStore, 'load'>,
  expected: PhaseGraph,
): Promise<PhaseGraph> {
  const latest = await store.load(expected.id);
  if (!latest) {
    if (expected.revision !== undefined)
      throw new Error('Goal revision conflict: saved Goal no longer exists.');
    return expected;
  }
  if (
    latest.id !== expected.id ||
    latest.revision !== expected.revision ||
    latest.workspace?.dir !== expected.workspace?.dir ||
    latest.workspace?.branch !== expected.workspace?.branch
  )
    throw new Error('Goal revision conflict: reload before resuming.');
  return latest;
}

/** Serialize live and terminal snapshots in the order the host submits them. */
export class GoalRunPersistence {
  private tail: Promise<void> = Promise.resolve();

  constructor(private readonly store: Pick<PhaseStore, 'save'>) {}

  async save(graph: PhaseGraph): Promise<void> {
    const snapshot = structuredClone(graph);
    const next = this.tail.then(async () => {
      // Only inherit earlier successful writes from the same live graph.
      snapshot.revision = graph.revision;
      await this.store.save(snapshot);
      graph.revision = snapshot.revision;
    });
    this.tail = next.catch(() => undefined);
    return next;
  }

  drain(): Promise<void> {
    return this.tail;
  }
}

/**
 * Shared CLI/WebUI preflight for restarting a persisted phase graph.
 * Refuses to strand unmerged work or retry terminal failures implicitly.
 */
export async function prepareGoalGraphForResume(
  graph: PhaseGraph,
  worktrees?: WorktreeManager | undefined,
): Promise<void> {
  if (graph.delivery?.kind === 'merged') {
    // Its squash commit is on the base; more work on this branch would conflict with it.
    throw new Error(`This Goal was merged into "${graph.delivery.base}". Start a new Goal.`);
  }
  if (
    graph.failedPhaseIds.length > 0 ||
    Array.from(graph.phases.values()).some((phase) => phase.status === 'failed')
  ) {
    throw new Error('Retry the failed task on the saved board before resuming this Goal.');
  }
  const incomplete = Array.from(graph.phases.values()).filter(
    (phase) => phase.status !== 'completed' && phase.status !== 'skipped',
  );
  // Every phase done but the run never completed: interrupted before or during
  // final verification. A process that died (or paused) mid-verification left
  // `running`/`paused` behind, not `stopped` — still unfinished, still resumable.
  const finalOnly =
    incomplete.length === 0 &&
    graph.phases.size > 0 &&
    (graph.runState === 'stopped' || graph.runState === 'running' || graph.runState === 'paused') &&
    graph.completedAt === undefined;
  if (incomplete.length === 0 && !finalOnly) throw new Error('This Goal is already complete.');
  if (
    finalOnly &&
    graph.worktrees === true &&
    [...graph.phases.values()].some(
      (phase) => phase.status !== 'skipped' && phase.metadata?.['integrationStatus'] !== 'merged',
    )
  ) {
    throw new Error(
      'This Goal has an unmerged phase. Review its worktree before final verification.',
    );
  }
  // Hosts persist from onPhaseComplete, before the phase's merge runs. A save
  // whose completed phase still holds its checkout with no integration outcome
  // was interrupted mid-merge: the scheduler never re-runs a completed phase,
  // so resuming would finish the Goal with that work only in the worktree.
  if (
    [...graph.phases.values()].some(
      (phase) =>
        phase.status === 'completed' &&
        phase.metadata?.['worktreeResume'] !== undefined &&
        phase.metadata?.['integrationStatus'] === undefined,
    )
  ) {
    throw new Error(
      'This Goal has an unmerged phase whose merge was interrupted. Review its worktree before resuming.',
    );
  }
  // Older saves may carry the phase worktree identity without the graph flag.
  const hasSavedWorktree = incomplete.some((phase) => Boolean(phase.metadata?.['worktreeResume']));
  if ((graph.worktrees ?? hasSavedWorktree) && !worktrees) {
    throw new Error('Saved Goal requires git worktrees, but phase worktrees are unavailable.');
  }

  if (graph.worktrees !== false && worktrees) {
    const managed = await worktrees.listManaged();
    const retainedWork = managed.worktrees.length > 0 || managed.branches.length > 0;
    const interruptedWithoutIdentity = incomplete.some(
      (phase) =>
        (phase.status === 'paused' || phase.status === 'running') &&
        !phase.metadata?.['worktreeResume'],
    );
    if (
      retainedWork &&
      (interruptedWithoutIdentity || (graph.worktrees === undefined && !hasSavedWorktree))
    ) {
      throw new Error(
        'This older Goal has an unmerged worktree without a saved phase identity. Review that worktree before resuming.',
      );
    }
    if (graph.worktrees === undefined) graph.worktrees = hasSavedWorktree;
  }
  if (graph.worktrees === undefined) graph.worktrees = false;

  // A requeued task may have invalidated a previous terminal verdict. The
  // resumed orchestrator will rerun the merged-tree gate before completion.
  graph.completedAt = undefined;
  graph.runError = undefined;
  graph.finalVerification = undefined;
}
