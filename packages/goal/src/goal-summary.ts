import { completionPercent } from '@wrongstack/contracts/types/task-graph';
import type { PhaseGraph } from './types.js';

export interface GoalSummary {
  id: string;
  title: string;
  sessionId: string | null;
  status: 'planning' | 'running' | 'paused' | 'stopped' | 'completed' | 'failed' | 'pending';
  updatedAt: number;
  percentComplete: number | null;
  completedTasks: number;
  totalTasks: number;
  completedPhases: number;
  totalPhases: number;
  phases: Array<{
    id: string;
    name: string;
    status: string;
    completedTasks: number;
    totalTasks: number;
  }>;
  blockers: string[];
  reachability: 'unknown' | 'blocked' | 'verified';
  verification: 'passed' | 'failed' | 'not_run';
  /** What the project's own tests said in the final check. */
  tests?: 'passed' | 'failed' | 'not_run' | undefined;
  /** What the final check did not cover, such as tests that did not run. */
  verificationNote?: string | undefined;
  branch: string | null;
  /** Set once a person merged the finished work. */
  delivery?: PhaseGraph['delivery'];
  ownerId: string | null;
}

/** A work percentage is evidence of task progress, never proof of goal success. */
export function summarizeGoal(graph: PhaseGraph, ownerId: string | null = null): GoalSummary {
  const phases = [...graph.phases.values()].map((phase) => ({
    id: phase.id,
    name: phase.name,
    status: phase.status,
    completedTasks: [...phase.taskGraph.nodes.values()].filter(
      (task) => task.status === 'completed',
    ).length,
    totalTasks: phase.taskGraph.nodes.size,
  }));
  const totalTasks = phases.reduce((sum, phase) => sum + phase.totalTasks, 0);
  const completedTasks = phases.reduce((sum, phase) => sum + phase.completedTasks, 0);
  const completedPhases = phases.filter(
    (phase) => phase.status === 'completed' || phase.status === 'skipped',
  ).length;
  const blockers: string[] = [];
  if (graph.runError) blockers.push(graph.runError);
  for (const phase of graph.phases.values()) {
    if (phase.status === 'failed') blockers.push(`${phase.name}: phase failed`);
    for (const task of phase.taskGraph.nodes.values()) {
      if (task.status === 'failed' || task.status === 'blocked')
        blockers.push(`${phase.name}: ${task.title} (${task.status})`);
    }
    if (
      phase.metadata?.['integrationStatus'] === 'needs_review' ||
      phase.metadata?.['integrationStatus'] === 'merge_failed'
    ) {
      blockers.push(`${phase.name}: integration needs review`);
    }
  }
  if (graph.finalVerification?.status === 'failed')
    blockers.push(graph.finalVerification.error ?? 'Final verification failed');
  const hasIntegrationBlocker = [...graph.phases.values()].some(
    (phase) =>
      phase.metadata?.['integrationStatus'] === 'needs_review' ||
      phase.metadata?.['integrationStatus'] === 'merge_failed',
  );
  const complete =
    phases.length > 0 &&
    completedPhases === phases.length &&
    graph.completedAt !== undefined &&
    !hasIntegrationBlocker &&
    phases.every(
      (phase) => phase.status === 'skipped' || phase.completedTasks === phase.totalTasks,
    );
  const status: GoalSummary['status'] =
    graph.runState === 'failed' ||
    graph.failedPhaseIds.length > 0 ||
    phases.some((phase) => phase.status === 'failed') ||
    graph.finalVerification?.status === 'failed'
      ? 'failed'
      : complete
        ? 'completed'
        : ownerId
          ? graph.runState === 'paused'
            ? 'paused'
            : graph.runState === 'planning'
              ? 'planning'
              : 'running'
          : graph.runState || graph.startedAt || graph.completedAt
            ? 'stopped'
            : 'pending';
  const verification = graph.finalVerification?.skipped
    ? 'not_run'
    : (graph.finalVerification?.status ?? 'not_run');
  return {
    id: graph.id,
    title: graph.title,
    sessionId: graph.sessionId ?? null,
    status,
    updatedAt: graph.updatedAt,
    // 100 only when every task is done: plain rounding showed 199/200 as 100%.
    percentComplete: totalTasks > 0 ? completionPercent(completedTasks, totalTasks) : null,
    totalTasks,
    completedTasks,
    totalPhases: phases.length,
    completedPhases,
    phases,
    blockers,
    reachability:
      blockers.length > 0
        ? 'blocked'
        : complete && verification === 'passed'
          ? 'verified'
          : 'unknown',
    verification,
    ...(graph.finalVerification?.tests ? { tests: graph.finalVerification.tests } : {}),
    ...(graph.finalVerification?.note ? { verificationNote: graph.finalVerification.note } : {}),
    branch: graph.workspace?.branch ?? null,
    ...(graph.delivery ? { delivery: graph.delivery } : {}),
    ownerId,
  };
}
