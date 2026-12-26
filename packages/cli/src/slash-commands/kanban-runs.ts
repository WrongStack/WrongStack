import { type GoalSummary, PhaseStore } from '@wrongstack/goal';
import { type KanbanBoardSummary, listKanbanWorkflowStates } from '@wrongstack/kanban';
import { isRunOrphaned, type SddBoardSnapshot } from '@wrongstack/sdd';
import { DIM, HEADING, LABEL } from './kanban-format.js';

const MAX_RUNS = 10;

interface RunRow {
  engine: 'SDD' | 'Goal';
  id: string;
  title: string;
  status: string;
  updatedAt: number;
  completed: number;
  total: number;
  /** What waits for a person, in words. */
  waiting?: string | undefined;
}

/**
 * SDD and Goal runs keep their own state, so a list of boards alone hides them.
 * Reads only. A run that already has a board is left to that board.
 */
export async function describeRuns(
  projectRoot: string,
  goalsDir: string | undefined,
  boards: KanbanBoardSummary[],
): Promise<string> {
  const mirrored = new Set(boards.flatMap((board) => board.tags ?? []));
  const [sdd, goals] = await Promise.allSettled([
    listKanbanWorkflowStates(projectRoot, 'sdd:'),
    goalsDir ? new PhaseStore({ baseDir: goalsDir }).listGoals() : [],
  ]);
  const rows: RunRow[] = [];
  if (sdd.status === 'fulfilled') {
    for (const { value } of sdd.value) {
      if (isSddRun(value) && !mirrored.has(`run:${value.runId}`)) rows.push(sddRow(value));
    }
  }
  if (goals.status === 'fulfilled') {
    for (const goal of goals.value) {
      if (!mirrored.has(`graph:${goal.id}`)) rows.push(goalRow(goal));
    }
  }

  const lines: string[] = [];
  if (rows.length > 0) {
    // Unfinished work first; inside each half the latest first.
    rows.sort(
      (a, b) =>
        Number(a.status === 'completed') - Number(b.status === 'completed') ||
        b.updatedAt - a.updatedAt,
    );
    const shown = rows.slice(0, MAX_RUNS);
    lines.push(HEADING(`SDD and Goal runs (${rows.length})`), '');
    for (const row of shown) {
      const details = [
        row.status,
        `${row.completed}/${row.total} tasks`,
        ...(row.waiting ? [row.waiting] : []),
        ...(row.engine === 'Goal' ? [`/goals ${row.id}`] : []),
      ];
      lines.push(`  ${LABEL(row.engine)}  ${row.title}  ${DIM(details.join(' · '))}`);
    }
    if (rows.length > shown.length) lines.push(DIM(`  +${rows.length - shown.length} more`));
    if (shown.some((row) => row.engine === 'SDD')) {
      lines.push('', DIM('SDD tasks: /sdd tasks (after a restart, /sdd resume first)'));
    }
  }
  if (sdd.status === 'rejected') lines.push(DIM('SDD runs could not be read.'));
  if (goals.status === 'rejected') lines.push(DIM('Goal runs could not be read.'));
  return lines.join('\n');
}

/** The same prefix also holds the interview session, which is not a run. */
function isSddRun(value: unknown): value is SddBoardSnapshot {
  if (!value || typeof value !== 'object') return false;
  const run = value as Partial<SddBoardSnapshot>;
  return (
    typeof run.runId === 'string' && typeof run.status === 'string' && Array.isArray(run.tasks)
  );
}

function sddRow(run: SddBoardSnapshot): RunRow {
  const count = (status: string) => run.tasks.filter((task) => task.status === status).length;
  const review = count('review');
  const live = run.status === 'running' || run.status === 'paused';
  return {
    engine: 'SDD',
    id: run.runId,
    title: run.title || run.runId,
    // A crashed process leaves "running" behind.
    status: live && isRunOrphaned(run) ? 'interrupted' : run.status,
    updatedAt: run.updatedAt,
    completed: count('completed'),
    total: run.tasks.length,
    waiting: review > 0 ? `${review} waiting for your review` : undefined,
  };
}

function goalRow(goal: GoalSummary): RunRow {
  return {
    engine: 'Goal',
    id: goal.id,
    title: goal.title,
    status: goal.status,
    updatedAt: goal.updatedAt,
    completed: goal.completedTasks,
    total: goal.totalTasks,
    waiting: goal.blockers.length > 0 ? `${goal.blockers.length} blocked` : undefined,
  };
}
