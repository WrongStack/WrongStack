import { EventBus } from '@wrongstack/contracts/kernel';
import { describe, expect, it, vi } from 'vitest';
import { PhaseGraphBuilder, PhaseOrchestrator } from '../src/index.js';

const phase = (name: string) => ({
  name,
  description: '',
  priority: 'high' as const,
  estimateHours: 1,
  parallelizable: false,
  taskTemplates: [
    {
      title: name,
      description: '',
      type: 'chore' as const,
      priority: 'high' as const,
      estimateHours: 1,
    },
  ],
});

function deferred() {
  let resolve!: () => void;
  const promise = new Promise<void>((r) => {
    resolve = r;
  });
  return { promise, resolve };
}

function terminalOf(events: EventBus): Promise<string> {
  const bus = events as unknown as { on(e: string, h: () => void): void };
  return new Promise((resolve) => {
    bus.on('graph.completed', () => resolve('completed'));
    bus.on('graph.failed', () => resolve('failed'));
  });
}

describe('board edits during a live run', () => {
  it('runs a task requeued while the final merged-tree verification is in flight', async () => {
    const graph = await new PhaseGraphBuilder({
      title: 'Verify',
      phases: [phase('Alpha')],
    }).build();
    const [alpha] = [...graph.phases.values()];
    const task = [...alpha!.taskGraph.nodes.values()][0]!;
    const events = new EventBus();
    const terminal = terminalOf(events);
    const verifying = deferred();
    const releaseVerify = deferred();
    const executed: string[] = [];
    let verifyCalls = 0;
    const orch = new PhaseOrchestrator({
      graph,
      events,
      ctx: {
        executeTask: async (t) => {
          executed.push(t.title);
        },
        verifyGoal: async () => {
          verifyCalls++;
          if (verifyCalls === 1) {
            verifying.resolve();
            await releaseVerify.promise;
          }
          return { ok: true };
        },
      },
    });

    const run = orch.start();
    await verifying.promise;
    expect(orch.requeueTask(task.id)).toBe(true);
    releaseVerify.resolve();
    await run;

    await expect(terminal).resolves.toBe('completed');
    expect(executed).toEqual(['Alpha', 'Alpha']);
    expect(task.status).toBe('completed');
    expect(alpha!.status).toBe('completed');
    expect(verifyCalls).toBe(2);
  });

  it('refuses to requeue a task its worker is still executing', async () => {
    const graph = await new PhaseGraphBuilder({ title: 'Busy', phases: [phase('Alpha')] }).build();
    const [alpha] = [...graph.phases.values()];
    const task = [...alpha!.taskGraph.nodes.values()][0]!;
    const events = new EventBus();
    const terminal = terminalOf(events);
    const release = deferred();
    let runs = 0;
    const orch = new PhaseOrchestrator({
      graph,
      events,
      ctx: {
        executeTask: async () => {
          runs++;
          if (runs === 1) await release.promise;
        },
      },
    });

    const run = orch.start();
    await vi.waitFor(() => expect(task.status).toBe('in_progress'));
    const requeued = orch.requeueTask(task.id);
    release.resolve();
    await run;

    await expect(terminal).resolves.toBe('completed');
    // Accepting it reported success, but the worker's completion overwrote the
    // pending status, so the requested re-run silently never happened.
    expect(requeued).toBe(false);
    expect(runs).toBe(1);
    expect(task.status).toBe('completed');
  });

  it('reassigning a running task only relabels it', async () => {
    const graph = await new PhaseGraphBuilder({
      title: 'Assign',
      phases: [phase('Alpha')],
    }).build();
    const [alpha] = [...graph.phases.values()];
    const task = [...alpha!.taskGraph.nodes.values()][0]!;
    const events = new EventBus();
    const terminal = terminalOf(events);
    const release = deferred();
    let runs = 0;
    const orch = new PhaseOrchestrator({
      graph,
      events,
      ctx: {
        executeTask: async () => {
          runs++;
          await release.promise;
        },
      },
    });

    const run = orch.start();
    await vi.waitFor(() => expect(task.status).toBe('in_progress'));
    expect(orch.setTaskAssignee(task.id, undefined, 'curie')).toBe(true);
    expect(task.status).toBe('in_progress');
    release.resolve();
    await run;

    await expect(terminal).resolves.toBe('completed');
    expect(task.assignee).toBe('curie');
    expect(runs).toBe(1);
  });
});
