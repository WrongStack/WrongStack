import { afterEach, describe, expect, it } from 'vitest';
import { approveTaskList, runApprovedTasks } from '../src/services/sdd/parallel-run.js';
import { sddState } from '../src/services/sdd/state.js';
import { createMockTracker } from './helpers/sdd-test-helpers.js';

afterEach(() => {
  sddState.clearTaskState();
  sddState.setBuilder(null);
});

function session(start: string) {
  const phases = [start];
  sddState.setBuilder({
    getPhase: () => phases.at(-1),
    approve: () => phases.push('executing'),
    markDone: () => phases.push('done'),
  } as never);
  return phases;
}

describe('phase of an SDD session around a parallel run', () => {
  it('ends when every task is accepted', async () => {
    const tracker = createMockTracker([['a', 'First']]);
    const phases = session('task_review');
    const message = await runApprovedTasks(async () => {
      approveTaskList();
      expect(phases).toEqual(['task_review', 'executing']);
      tracker.updateNodeStatus('a', 'completed');
      return 'ran';
    });
    expect(message).toBe('ran');
    expect(phases).toEqual(['task_review', 'executing', 'done']);
  });

  it('stays open while a task is left, also when the run throws', async () => {
    createMockTracker([['a', 'First']]);
    const phases = session('task_review');
    await expect(
      runApprovedTasks(async () => {
        approveTaskList();
        throw new Error('boom');
      }),
    ).rejects.toThrow('boom');
    expect(phases).toEqual(['task_review', 'executing']);
  });

  it('approves nothing before there is a task list', async () => {
    const phases = session('task_review');
    approveTaskList();
    expect(phases).toEqual(['task_review']);
  });
});
