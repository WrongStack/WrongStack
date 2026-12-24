import type { Specification, TaskGraph } from '@wrongstack/contracts/types';
import { DefaultTaskStore, TaskTracker } from '@wrongstack/core/tasking';
import { describe, expect, it } from 'vitest';
import { assertTaskGraphExecutionIntegrity } from '../src/requirement-coverage.js';
import { SddTaskDecomposer } from '../src/sdd-task-decomposer.js';
import { TaskGenerator } from '../src/task-generator.js';

function spec(blockedBy: Record<string, string[]> = {}): Specification {
  return {
    id: 'spec',
    title: 'Login',
    version: '0.1.0',
    status: 'approved',
    overview: 'Login',
    sections: [],
    requirements: ['REQ-1', 'REQ-2'].map((id) => ({
      id,
      type: 'functional' as const,
      priority: 'high' as const,
      description: `Build ${id}`,
      acceptanceCriteria: [],
      ...(blockedBy[id] ? { blockedBy: blockedBy[id] } : {}),
    })),
    createdAt: 1,
    updatedAt: 1,
  };
}

/** Titles of the tasks that can start now, finishing them for the next round. */
function rounds(tracker: TaskTracker, graph: TaskGraph): string[][] {
  const seen: string[][] = [];
  for (let round = 0; round < 10; round++) {
    const batch = new SddTaskDecomposer(tracker, graph, { parallelSlots: 16 }).nextBatch();
    if (!batch.tasks.length) break;
    seen.push(batch.tasks.map((task) => task.title).sort());
    for (const task of batch.tasks) tracker.updateNodeStatus(task.id, 'completed');
  }
  return seen;
}

// F3209: the graph had no edges, so a parallel run wrote the tests and the
// docs while the features they describe were still being built.
describe('order of generated tasks', () => {
  it('starts tests and docs after the implementation', async () => {
    const tracker = new TaskTracker({ store: new DefaultTaskStore() });
    const graph = await new TaskGenerator({ taskTracker: tracker }).generateFromSpec(spec());
    expect(rounds(tracker, graph)).toEqual([
      ['Build REQ-1', 'Build REQ-2'],
      ['Update Documentation', 'Write Tests'],
    ]);
  });

  it('starts a requirement after the ones that block it', async () => {
    const tracker = new TaskTracker({ store: new DefaultTaskStore() });
    const graph = await new TaskGenerator({ taskTracker: tracker }).generateFromSpec(
      spec({ 'REQ-1': [' REQ-2 ', 'REQ-1', 'REQ-unknown'] }),
    );
    expect(rounds(tracker, graph).slice(0, 2)).toEqual([['Build REQ-2'], ['Build REQ-1']]);
  });

  it('stays executable when requirements block each other', async () => {
    const tracker = new TaskTracker({ store: new DefaultTaskStore() });
    const graph = await new TaskGenerator({ taskTracker: tracker }).generateFromSpec(
      spec({ 'REQ-1': ['REQ-2'], 'REQ-2': ['REQ-1'] }),
    );
    expect(() => assertTaskGraphExecutionIntegrity(graph)).not.toThrow();
  });

  it('wires requirements added to a model-written graph', async () => {
    const tracker = new TaskTracker({ store: new DefaultTaskStore() });
    const graph = await tracker.createGraph('spec', 'Login');
    const own = tracker.addNode({
      title: 'Model task',
      description: '',
      type: 'feature',
      priority: 'high',
      status: 'pending',
      specRequirementId: 'REQ-1',
    });
    const [added] = new TaskGenerator({ taskTracker: tracker }).ensureRequirementCoverage(
      spec({ 'REQ-2': ['REQ-1'] }),
      graph,
    );
    expect(tracker.getBlockers(added!.id)).toEqual([own.id]);
  });
});
