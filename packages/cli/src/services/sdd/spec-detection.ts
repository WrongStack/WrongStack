import { isExplanatoryText } from '@wrongstack/sdd';
import { sortTasksForSddDisplay } from '../../slash-commands/sdd-format.js';
import { sddState } from './state.js';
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
 * Auto-detect task completion patterns in AI output and mark tasks.
 * Returns the number of tasks marked as completed.
 */
export function autoDetectTaskCompletion(aiOutput: string): number {
  const tracker = sddState.getTaskTracker();
  if (!tracker) return 0;
  // Resolve every line against the list the agent saw, even after status changes.
  const rows = sortTasksForSddDisplay(tracker.getAllNodes());
  let completed = 0;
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
    tracker.updateNodeStatus(match.id, 'completed');
    completed++;
  }
  if (completed > 0) sddState.syncExecutionPhase();
  return completed;
}
