import type { EventBus } from '@wrongstack/contracts/kernel';
import type { Specification, TaskGraph, TaskNode } from '@wrongstack/contracts/types';
import type { TaskTracker } from '@wrongstack/core/tasking';
import { describe, expect, it } from 'vitest';
import { AutoExecutor } from '../src/auto-executor.js';

function makeFixture() {
  const task = {
    id: 't1',
    title: 'Task 1',
    description: 'desc',
    type: 'feature',
    status: 'pending',
    priority: 'medium',
    createdAt: 1,
    updatedAt: 1,
  } as unknown as TaskNode;
  const graph = {
    id: 'g1',
    specId: 's1',
    title: 'Graph',
    nodes: new Map([['t1', task]]),
    edges: [],
    rootNodes: ['t1'],
    createdAt: 1,
    updatedAt: 1,
  } as unknown as TaskGraph;
  const spec = {
    id: 's1',
    title: 'Spec',
    requirements: [],
  } as unknown as Specification;
  const tracker = {
    updateNodeStatus: (id: string, status: TaskNode['status']) => {
      const node = graph.nodes.get(id);
      if (node) node.status = status;
    },
  } as unknown as TaskTracker;
  const events = { emit: () => {}, on: () => () => {} } as unknown as EventBus;
  return { graph, spec, tracker, events };
}

describe('AutoExecutor stop() retry gating', () => {
  it('does not start retry attempts after stop() is called mid-task', async () => {
    const { graph, spec, tracker, events } = makeFixture();
    let calls = 0;
    let enteredResolve!: () => void;
    const entered = new Promise<void>((resolve) => {
      enteredResolve = resolve;
    });
    let release!: () => void;

    const executor = new AutoExecutor({
      tracker,
      events,
      maxRetries: 3,
      executeTask: async () => {
        calls++;
        if (calls === 1) {
          enteredResolve();
          await new Promise<void>((resolve) => {
            release = resolve;
          });
          throw new Error('stopped mid-flight');
        }
        return { success: false, retry: true };
      },
    });

    const runPromise = executor.execute(graph, spec);
    await entered;
    executor.stop();
    release();
    const summary = await runPromise;

    expect(calls).toBe(1);
    expect(summary.failed).toBe(1);
  });
});
