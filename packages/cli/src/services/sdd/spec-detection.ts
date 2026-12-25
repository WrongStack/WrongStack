import type { TaskProgress } from '@wrongstack/contracts/types';
import { isExplanatoryText } from '@wrongstack/sdd';
import { sddState } from './state.js';
import { sortTasksForSddDisplay } from './task-display.js';
import { matchTaskNode } from './task-manager.js';

export { isExplanatoryText };

/**
 * Parse a spec from AI output text and save it to the active session.
 * Returns true if a spec was found and saved.
 */
export async function trySaveSpecFromAIOutput(aiOutput: string): Promise<boolean> {
  const builder = sddState.getBuilder();
  if (!builder || builder.getPhase() === 'executing' || builder.getPhase() === 'done') return false;
  const spec = builder.tryParseSpecFromOutput(aiOutput);
  if (!spec) return false;
  await sddState.flushTaskWrites();
  if (sddState.getBuilder() !== builder) return false;
  sddState.setTaskTracker(null);
  builder.setSpec(spec);
  await builder.saveSession();
  return true;
}

/**
 * Try to save implementation plan from AI output during implementation phase.
 * Returns true if a plan was saved.
 */
export function trySaveImplementationPlan(aiOutput: string): boolean {
  const builder = sddState.getBuilder();
  if (!builder) return false;
  const session = builder.getSession();
  if (session.phase !== 'implementation') return false;

  const current = session.implementation ?? '';

  const jsonMatch = aiOutput.match(/```json\s*\[/);
  if (jsonMatch?.index && jsonMatch.index > 0) {
    const plan = aiOutput.substring(0, jsonMatch.index).trim();
    if (plan.length > 50 && plan !== current && !isExplanatoryText(plan)) {
      builder.setImplementation(plan);
      return true;
    }
  }

  if (
    aiOutput.length > 100 &&
    !aiOutput.includes('```json') &&
    aiOutput !== current &&
    !isExplanatoryText(aiOutput)
  ) {
    builder.setImplementation(aiOutput.trim());
    return true;
  }

  return false;
}

/**
 * Auto-detect task completion reports in AI output. Nothing has checked the
 * work at this point, so the task goes to review; `/sdd done` by the user, or a
 * verification that already passed, completes it.
 * Returns the number of tasks reported as finished.
 */
export function autoDetectTaskCompletion(aiOutput: string): number {
  const tracker = sddState.getTaskTracker();
  if (!tracker) return 0;
  // Resolve every line against the list the agent saw, even after status changes.
  const rows = sortTasksForSddDisplay(tracker.getAllNodes());
  let reported = 0;
  let fence: string | undefined;
  for (const line of aiOutput.split('\n')) {
    const text = line.trim();
    const marker = text.match(/^(`{3,}|~{3,})/)?.[1];
    if (marker) {
      if (!fence) fence = marker;
      else if (text === marker && marker.startsWith(fence)) fence = undefined;
      continue;
    }
    if (fence) continue;
    const target =
      text.match(/^\/sdd\s+done\s+(.+)$/i)?.[1] ??
      text.match(/^Task\s+(\d+)\s*:\s*(?:complete|done|finished)[.!]?$/i)?.[1];
    const title = text.match(
      /^(?:✅\s*(?:Task:\s*)?|(?:Completed|Done|Finished)\s*:\s*)(.+)$/i,
    )?.[1];
    const match = target
      ? matchTaskNode(rows, target)
      : title
        ? rows.find((n) => n.title.toLowerCase() === title.trim().toLowerCase())
        : undefined;
    if (!match || !['pending', 'in_progress'].includes(match.status) || !tracker.canStart(match.id))
      continue;
    const verified = match.metadata?.['verificationState'] === 'passed';
    tracker.updateNodeStatus(
      match.id,
      verified ? 'completed' : 'review',
      verified ? undefined : 'reported finished by the agent, not verified',
    );
    reported++;
  }
  if (reported > 0) sddState.syncExecutionPhase();
  return reported;
}

/** What to tell the user after {@link autoDetectTaskCompletion} found reports. */
export function describeReportedTasks(reported: number, progress: TaskProgress): string {
  const summary = `Progress: ${progress.completed}/${progress.total} (${progress.percentComplete}%)`;
  if (progress.review === 0) return `✓ ${reported} task(s) completed! ${summary}`;
  const open = progress.pending + progress.inProgress + progress.blocked;
  return [
    `👁 ${reported} task(s) reported finished, not verified yet. ${progress.review} in review · ${summary}`,
    open === 0
      ? '  No open task is left. Check the work, then accept it with /sdd done all (or /sdd done <N>).'
      : '  Accept with /sdd done <N>, or send back with /sdd skip <N>.',
  ].join('\n');
}
