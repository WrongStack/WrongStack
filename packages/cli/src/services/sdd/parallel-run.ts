import { sddState } from './state.js';

/**
 * Starting the workers is the approval of the task list. Call it when they
 * really start: after a refusal the session must still wait in its review.
 */
export function approveTaskList(): void {
  const builder = sddState.getBuilder();
  if (!sddState.getTaskTracker() || builder?.getPhase() !== 'task_review') return;
  builder.approve();
  sddState.setPhaseStartTime(Date.now());
}

/**
 * Run the task list with workers. An accepted list ends the session; without
 * this it stayed in "Task Review" at 100% and asked for `/sdd approve`.
 */
export async function runApprovedTasks(run: () => Promise<string>): Promise<string> {
  try {
    return await run();
  } finally {
    sddState.syncExecutionPhase();
  }
}
