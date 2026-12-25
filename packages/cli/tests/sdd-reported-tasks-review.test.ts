import { afterEach, describe, expect, it } from 'vitest';
import {
  autoDetectTaskCompletion,
  describeReportedTasks,
} from '../src/services/sdd/spec-detection.js';
import { sddState } from '../src/services/sdd/state.js';
import {
  acceptReviewedTasks,
  advanceToNextTask,
  reloadTaskGraph,
} from '../src/services/sdd/task-manager.js';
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

  it('waits even with a verdict left over from an earlier attempt', () => {
    const tracker = createMockTracker([['a', 'First']]);
    tracker.patchMetadata('a', { verificationState: 'passed' });
    autoDetectTaskCompletion('✅ First');
    expect(tracker.getNode('a')?.status).toBe('review');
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
    expect(describeReportedTasks(1, tracker.getProgress())).toContain('/sdd return <N>');
  });

  it('goes back with a note for the next attempt, and says what happens to merged code', () => {
    const tracker = createMockTracker([['a', 'First', 'review']]);
    tracker.patchMetadata('a', { mergedShas: ['abc'], reviewReason: 'unclear' });
    const { message } = executeSddTaskMutation('return', '1 :: add tests');
    expect(message).toContain('already merged and stays');
    expect(tracker.getNode('a')).toMatchObject({
      status: 'pending',
      metadata: { reviewNote: 'add tests' },
    });
    expect(executeSddTaskMutation('return', 'First').message).toContain('No task in review');
    expect(executeSddTaskMutation('return', '').message).toContain('Usage');
  });

  it('takes over a decision that another surface stored, but never an older file', async () => {
    const tracker = createMockTracker([['a', 'First', 'review']]);
    const graph = {
      id: 'g',
      specId: 's',
      title: 'g',
      nodes: new Map(tracker.getAllNodes().map((n) => [n.id, n])),
      edges: [],
      rootNodes: ['a'],
      createdAt: 1,
      updatedAt: 5,
    };
    tracker.setGraph(graph);
    sddState.setTaskTracker(tracker, graph);
    const stored = structuredClone(graph);
    stored.nodes.get('a')!.status = 'completed';
    sddState.setTaskStore({ loadGraph: async () => stored, saveGraph: async () => {} } as never);
    await reloadTaskGraph();
    expect(tracker.getNode('a')?.status).toBe('review');
    stored.updatedAt = 6;
    await reloadTaskGraph();
    expect(tracker.getNode('a')?.status).toBe('completed');
    expect(sddState.getTaskGraph()).toBe(graph);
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
