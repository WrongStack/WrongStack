import { afterEach, expect, it, vi } from 'vitest';
import { PhaseGraphBuilder } from '../src/phase-graph-builder.js';
import { PhaseOrchestrator } from '../src/phase-orchestrator.js';

afterEach(() => vi.useRealTimers());

it.each([false, true])('honors or cancels an inter-phase delay (stop: %s)', async (stop) => {
  vi.useFakeTimers();
  const phaseDelayMs = 60_000;
  const graph = await new PhaseGraphBuilder({
    title: 'Two phases',
    phases: ['First', 'Second'].map((name) => ({
      name,
      description: '',
      priority: 'high',
      estimateHours: 1,
      parallelizable: false,
      taskTemplates: [
        { title: name, description: '', type: 'chore', priority: 'high', estimateHours: 1 },
      ],
    })),
  }).build();
  const executed: string[] = [];
  const orchestrator = new PhaseOrchestrator({
    graph,
    phaseDelayMs,
    taskTimeoutMs: 0,
    ctx: {
      executeTask: async (task) => {
        executed.push(task.title);
      },
    },
  });
  let settled = false;
  const run = orchestrator.start().then(() => {
    settled = true;
  });
  await vi.advanceTimersByTimeAsync(1);
  expect(executed).toEqual(['First']);
  expect(settled).toBe(false);
  if (stop) orchestrator.stop();
  await vi.advanceTimersByTimeAsync(0);
  const settledBeforeDelay = settled;
  const timersBeforeDelay = vi.getTimerCount();
  await vi.runAllTimersAsync();
  await run;
  expect(executed).toEqual(stop ? ['First'] : ['First', 'Second']);
  expect(settledBeforeDelay, 'stop must settle the run without waiting for the phase timer').toBe(
    stop,
  );
  expect(timersBeforeDelay).toBe(stop ? 0 : 1);
});
