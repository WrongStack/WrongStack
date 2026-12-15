import { type GoalFile, type JournalEntry, updateGoal } from '../storage/goal-store.js';
import { formatDecisionSummary } from './autonomy-brain.js';

export interface EternalCompletionHost {
  mission?: GoalFile | undefined;
  goalPath: string;
  opts: import('./eternal-autonomy-types.js').EternalAutonomyOptions;
  appendIterationEntry: (
    entry: Omit<import('../storage/goal-store.js').JournalEntry, 'iteration' | 'at'>,
  ) => Promise<void>;
  consecutiveBrainstormDone: number;
}

// Completion removes the active file. Compare and remove under one lock, never
// reload the current mission and apply an older iteration's verdict to it.
async function finishMission(host: EternalCompletionHost): Promise<void> {
  const expected = host.mission;
  if (!expected) return;
  let removed = false;
  await updateGoal(
    host.goalPath,
    (current) => {
      if (
        !current ||
        current.missionId !== expected.missionId ||
        current.setAt !== expected.setAt ||
        current.goalState === 'paused'
      )
        return current;
      removed = true;
      return null;
    },
    host.opts.events,
  );
  if (removed) host.opts.onEternalStop?.();
}
export async function markGoalCompleted(
  this: EternalCompletionHost,
  _action: { source: JournalEntry['source']; task: string; directive: string },
  _note: string,
): Promise<void> {
  return finishMission(this);
}
export async function clearGoalManually(this: EternalCompletionHost, note: string): Promise<void> {
  await finishMission(this);
  await this.appendIterationEntry({
    source: 'manual',
    task: 'goal cleared',
    status: 'success',
    note: note.slice(0, 240).replace(/[\uD800-\uDBFF]$/, ''),
  });
}

export async function consultBrainForDone(
  this: EternalCompletionHost,
  goal: GoalFile,
): Promise<boolean> {
  if (!this.opts.brain) return true; // No brain — trust the heuristic

  const deliverablesStatus = goal.deliverables?.length
    ? `\nDeliverables: ${goal.deliverables.length} total, progress ${goal.progress ?? 'unknown'}%`
    : '';
  const recentJournal = goal.journal
    .slice(-5)
    .map((e) => `  #${e.iteration} [${e.status}] ${e.task}`)
    .join('\n');

  try {
    const decision = await this.opts.brain.decide({
      id: `goal-done-${goal.iterations}`,
      sessionId: this.opts.agent.ctx.session?.id,
      source: 'system',
      question: `Brainstorm returned DONE ${this.consecutiveBrainstormDone}x. Is the goal truly complete?`,
      context: [
        `Goal: ${goal.goal}`,
        `Iterations: ${goal.iterations}`,
        `Progress: ${goal.progress ?? 'unknown'}%`,
        deliverablesStatus,
        recentJournal ? `\nRecent work:\n${recentJournal}` : '',
      ].join('\n'),
      risk: 'high',
      fallback: 'continue',
      // Structured verdict — completion is control-plane input, decided by
      // exact option id rather than sniffing prose for "done"/"complete".
      options: [
        {
          id: 'goal_complete',
          label: 'The goal is complete — stop the eternal run',
          consequence: 'The engine stops and the goal file is archived.',
          risk: 'high',
        },
        {
          id: 'keep_working',
          label: 'Not complete yet — keep working',
          consequence: 'The engine continues iterating on the goal.',
          risk: 'low',
        },
      ],
    });

    // Log the brain decision into the journal
    const summary = formatDecisionSummary(decision, {
      id: `goal-done-${goal.iterations}`,
      source: 'system',
      question: 'Is the goal complete?',
      risk: 'high',
      fallback: 'continue',
    });
    const rationale = 'rationale' in decision ? decision.rationale : undefined;
    await this.appendIterationEntry({
      source: 'brainstorm',
      task: summary,
      status: 'success',
      note: rationale,
    });

    if (decision.type === 'deny') {
      return false;
    }
    if (decision.type === 'answer') {
      // Exact option id only. An answer that names neither option (e.g. a
      // policy fallback "continue") conservatively keeps the run alive —
      // never stop on prose.
      return decision.optionId === 'goal_complete';
    }
    return false;
  } catch {
    return false;
  }
}
