import { TaskTracker } from '@wrongstack/core/tasking';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { PhaseGraphBuilder } from '../src/phase-graph-builder.js';
import { PhaseOrchestrator } from '../src/phase-orchestrator.js';
import type { PhaseGraph } from '../src/types.js';

// A batch size below 1 used to slice empty batches forever. That loop only
// awaits already-settled promises, so it never yields to timers: a vitest
// timeout could not end it. Each test bounds the spin through a dependency
// the loop calls every iteration and fails fast instead of hanging.
const SPIN_LIMIT = 500;

async function graphWithTasks(count: number): Promise<PhaseGraph> {
  return new PhaseGraphBuilder({
    title: 'Concurrency limits',
    phases: [
      {
        name: 'P1',
        description: '',
        priority: 'high',
        estimateHours: 1,
        parallelizable: false,
        taskTemplates: Array.from({ length: count }, (_, i) => ({
          title: `T${i + 1}`,
          description: '',
          type: 'feature' as const,
          priority: 'high' as const,
          estimateHours: 1,
        })),
      },
    ],
  }).build();
}

/** Throws once the task loop re-reads the phase's tasks more often than any real run needs. */
function guardTaskLoop(): void {
  const original = TaskTracker.prototype.getAllNodes;
  let calls = 0;
  vi.spyOn(TaskTracker.prototype, 'getAllNodes').mockImplementation(function (
    this: TaskTracker,
    ...args: Parameters<TaskTracker['getAllNodes']>
  ) {
    if (++calls > SPIN_LIMIT) throw new Error('task loop never ran a task');
    return original.apply(this, args);
  });
}

/** Event bus whose autonomous ticks stop a scheduler that never starts a phase. */
function tickGuardedEvents() {
  let ticks = 0;
  return {
    emit: (event: string) => {
      if (event === 'autonomous.tick' && ++ticks > SPIN_LIMIT) {
        throw new Error('phase loop never started a phase');
      }
    },
    on: () => () => {},
    off: () => {},
    once: () => () => {},
    onAny: () => () => {},
    offAny: () => {},
    setLogger: () => {},
    emitAsync: async () => [],
    waitFor: async () => undefined,
  } as never;
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('PhaseOrchestrator concurrency limits', () => {
  it.each([0, -1, Number.NaN, 0.5])(
    'runs every task when maxConcurrentTasks is %s',
    async (limit) => {
      guardTaskLoop();
      const graph = await graphWithTasks(2);
      const ran: string[] = [];
      const orch = new PhaseOrchestrator({
        graph,
        ctx: { executeTask: async (task) => void ran.push(task.title) },
        autonomous: false,
        maxConcurrentTasks: limit,
      });
      await orch.start();
      expect(ran.sort()).toEqual(['T1', 'T2']);
      expect(Array.from(graph.phases.values())[0]?.status).toBe('completed');
      expect(graph.completedAt).toBeDefined();
    },
  );

  it.each([0, -1, Number.NaN, 0.5])(
    'starts the phase when maxConcurrentPhases is %s',
    async (limit) => {
      const graph = await graphWithTasks(1);
      let ran = 0;
      const orch = new PhaseOrchestrator({
        graph,
        ctx: { executeTask: async () => void ran++ },
        events: tickGuardedEvents(),
        autonomous: true,
        maxConcurrentPhases: limit,
      });
      await orch.start();
      expect(ran).toBe(1);
      expect(Array.from(graph.phases.values())[0]?.status).toBe('completed');
    },
  );

  it('keeps a valid task limit: at most two of three tasks run at once', async () => {
    const graph = await graphWithTasks(3);
    let active = 0;
    let peak = 0;
    const orch = new PhaseOrchestrator({
      graph,
      ctx: {
        executeTask: async () => {
          active++;
          peak = Math.max(peak, active);
          await new Promise((resolve) => setTimeout(resolve, 5));
          active--;
        },
      },
      autonomous: false,
      maxConcurrentTasks: 2.9,
    });
    await orch.start();
    expect(peak).toBe(2);
    expect(Array.from(graph.phases.values())[0]?.status).toBe('completed');
  });
});
