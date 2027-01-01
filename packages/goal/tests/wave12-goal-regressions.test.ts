import { describe, expect, it } from 'vitest';
import { GoalExecution } from '../src/goal-execution.js';

describe('Wave 12B goal regressions (F1170)', () => {
  it('F1170: synchronous throw in price() does not poison pricing chain', async () => {
    let capturedExecuteTask!: (...args: unknown[]) => Promise<unknown>;
    class FakeOrchestrator {
      constructor(opts: { ctx: { executeTask: (...args: unknown[]) => Promise<unknown> } }) {
        capturedExecuteTask = opts.ctx.executeTask;
      }
      start = async () => {};
      stop = () => {};
    }
    const graph = {
      id: 'g1',
      runState: 'idle',
      budget: { maxCostUsd: 10 },
      phases: [],
      failedPhaseIds: [],
    } as never;
    const exec = new GoalExecution(
      FakeOrchestrator as never,
      graph,
      { ctx: { executeTask: async () => ({ status: 'passed' }) } } as never,
      () => {
        throw new Error('sync pricing boom');
      },
    );
    exec.report({ inputTokens: 10, outputTokens: 5 } as never, 'gpt-5' as never);
    // Should NOT reject with 'sync pricing boom' (poisoned chain); instead it records 1 unpriced response
    await expect(capturedExecuteTask('p1', 't1', {}, undefined)).rejects.toThrow(
      /cost of 1 provider responses is unknown/,
    );
  });
});
