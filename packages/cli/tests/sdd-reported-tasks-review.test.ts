import { afterEach, describe, expect, it } from 'vitest';
import {
  autoDetectTaskCompletion,
  describeReportedTasks,
} from '../src/services/sdd/spec-detection.js';
import { sddState } from '../src/services/sdd/state.js';
import { acceptReviewedTasks, advanceToNextTask } from '../src/services/sdd/task-manager.js';
import { executeSddTaskMutation } from '../src/slash-commands/sdd-task-mutations.js';
import { createMockTracker } from './helpers/sdd-test-helpers.js';

afterEach(() => {
  sddState.clearTaskState();
  sddState.setBuilder(null);
});

describe('a task the agent reports as finished', () => {
  it.each(['✅ Task: First', '✅ First', 'Completed: First', 'Task 1: done', '/sdd done 1'])(
    'waits for review after "%s"',
    (line) => {
      const tracker = createMockTracker([['a', 'First']]);
      expect(autoDetectTaskCompletion(line)).toBe(1);
      expect(tracker.getNode('a')?.status).toBe('review');
      expect(autoDetectTaskCompletion('✅ First')).toBe(0);
    },
  );

  it('is completed when a verification already passed', () => {
    const tracker = createMockTracker([['a', 'First']]);
    tracker.patchMetadata('a', { verificationState: 'passed' });
    autoDetectTaskCompletion('✅ First');
    expect(tracker.getNode('a')?.status).toBe('completed');
  });

  it('does not stop the tasks behind it, but does not finish the plan either', () => {
    const tracker = createMockTracker([
      ['a', 'First'],
      ['b', 'Second'],
      ['c', 'Third'],
    ]);
    let done = 0;
    sddState.setBuilder({ getPhase: () => 'executing', markDone: () => done++ } as never);
    tracker.addDependency('a', 'b');
    tracker.addDependency('b', 'c');
    expect(tracker.canStart('b')).toBe(false);
    for (const [title, next] of [
      ['First', 'b'],
      ['Second', 'c'],
    ] as const) {
      autoDetectTaskCompletion(`Completed: ${title}`);
      expect(advanceToNextTask()).toBe(true);
      expect(tracker.getNode(next)?.status).toBe('in_progress');
    }
    autoDetectTaskCompletion('Completed: Third');
    const progress = tracker.getProgress();
    expect(progress).toMatchObject({ review: 3, completed: 0, percentComplete: 0 });
    expect(done).toBe(0);
    expect(describeReportedTasks(1, progress)).toContain('/sdd done all');

    expect(executeSddTaskMutation('done', 'all').message).toContain('3 reviewed task(s) accepted');
    expect(tracker.getProgress().percentComplete).toBe(100);
    expect(done).toBe(1);
    expect(executeSddTaskMutation('done', 'all').message).toBe('No tasks in review.');
  });

  it('accepts nothing without a task list, and "all" leaves open tasks alone', () => {
    expect(acceptReviewedTasks()).toBe(0);
    const tracker = createMockTracker([
      ['a', 'First', 'review'],
      ['b', 'Second'],
    ]);
    executeSddTaskMutation('done', 'all');
    expect(tracker.getNode('b')?.status).toBe('pending');
    expect(describeReportedTasks(1, tracker.getProgress())).toBe(
      '✓ 1 task(s) completed! Progress: 1/2 (50%)',
    );
  });

  it('sent back for work, it holds its dependents again', () => {
    const tracker = createMockTracker([
      ['a', 'First', 'review'],
      ['b', 'Second'],
    ]);
    tracker.addDependency('a', 'b');
    advanceToNextTask();
    expect(tracker.getNode('b')?.status).toBe('in_progress');
    executeSddTaskMutation('skip', 'First');
    expect(tracker.getNode('b')?.status).toBe('blocked');
    autoDetectTaskCompletion('Completed: First');
    expect(tracker.getNode('b')?.status).toBe('pending');
  });
});
