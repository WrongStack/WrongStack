import { sddState } from './state.js';

/**
 * Run the task list with workers, and keep the session's phase in step: starting
 * it is the approval of the list, and an accepted list ends the session. Without
 * this a finished session stayed in "Task Review" and asked for `/sdd approve`.
 */
export async function runApprovedTasks(run: () => Promise<string>): Promise<string> {
  const builder = sddState.getBuilder();
  if (sddState.getTaskTracker() && builder?.getPhase() === 'task_review') {
    builder.approve();
    sddState.setPhaseStartTime(Date.now());
  }
  try {
    return await run();
  } finally {
    sddState.syncExecutionPhase();
  }
}
