import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { EternalAutonomyEngine } from '../../src/execution/eternal-autonomy.js';
import { emptyGoal, goalFilePath, loadGoal, saveGoal } from '../../src/storage/goal-store.js';
import { makeMockAgent } from './eternal-autonomy-fixture.js';

describe('EternalAutonomyEngine', () => {
  let tmp: string;
  let projectRoot: string;
  let goalPath: string;

  beforeEach(async () => {
    tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'wstack-eternal-'));
    projectRoot = tmp;
    goalPath = goalFilePath(projectRoot);
    // goalFilePath uses ~/.wrongstack so ensure that dir exists
    await fs.mkdir(path.dirname(goalPath), { recursive: true });
    await saveGoal(goalPath, emptyGoal('Make the project better'));
  });

  afterEach(async () => {
    await fs.rm(tmp, { recursive: true, force: true });
  });
  it('applies exponential backoff on transient (recoverable) failures', async () => {
    // Stub provider error: agent.run returns failed + recoverable=true.
    // The engine should treat it as transient — sleep before returning,
    // NOT bump consecutiveFailures. Without this, a rate-limit storm
    // burns the failure budget in seconds.
    let runCount = 0;
    const agent = makeMockAgent({
      todos: [{ id: 't1', content: 'do work', status: 'pending' }],
      runImpl: async () => {
        runCount++;
        return {
          status: 'failed',
          iterations: 1,
          error: {
            recoverable: true,
            describe: () => 'provider rate limited (429)',
          } as any,
        } as any;
      },
    });
    const engine = new EternalAutonomyEngine({
      agent,
      projectRoot,
      cycleGapMs: 0,
      noTaskCoolDownMs: 0,
      gitStatusReader: async () => '',
      // Tiny backoff so the test finishes within the default budget.
      transientBackoffBaseMs: 50,
      transientBackoffMaxMs: 200,
      // High failure budget so brainstorm doesn't fire — we want to
      // verify consecutiveFailures is NOT bumped by transients.
      failureBudget: 99,
    });

    const t0 = Date.now();
    await engine.runOneIteration(); // transient #1 → ~50 ms
    await engine.runOneIteration(); // transient #2 → ~100 ms
    await engine.runOneIteration(); // transient #3 → ~200 ms (capped)
    const elapsed = Date.now() - t0;
    expect(elapsed).toBeGreaterThanOrEqual(300);
    expect(runCount).toBe(3);
    // Journal still records the failures — backoff doesn't hide them.
    const after = await loadGoal(goalPath);
    expect(after?.journal.filter((e) => e.status === 'failure').length).toBe(3);
  });

  it('does NOT back off on permanent (non-recoverable) failures', async () => {
    const onStage = vi.fn();
    const agent = makeMockAgent({
      todos: [{ id: 't1', content: 'work', status: 'pending' }],
      runImpl: async () =>
        ({
          status: 'failed',
          iterations: 1,
          error: {
            recoverable: false,
            describe: () => 'auth error (401)',
          } as any,
        }) as any,
    });
    const engine = new EternalAutonomyEngine({
      agent,
      projectRoot,
      cycleGapMs: 0,
      noTaskCoolDownMs: 0,
      gitStatusReader: async () => '',
      transientBackoffBaseMs: 5_000, // huge — would dominate if applied
      failureBudget: 99,
      onStage,
    });

    expect(await engine.runOneIteration()).toBe(false);
    expect(agent.run).toHaveBeenCalledOnce();
    expect(onStage).not.toHaveBeenCalledWith(expect.objectContaining({ phase: 'sleep' }));
  });

  it('resets the transient backoff streak on a successful iteration', async () => {
    let runCount = 0;
    const agent = makeMockAgent({
      todos: [{ id: 't1', content: 'work', status: 'pending' }],
      runImpl: async () => {
        runCount++;
        if (runCount <= 2) {
          return {
            status: 'failed',
            iterations: 1,
            error: { recoverable: true, describe: () => 'transient' } as any,
          } as any;
        }
        return { status: 'done', iterations: 1, finalText: 'ok' };
      },
    });
    // Capture the engine's COMPUTED backoff via onStage('sleep') rather than
    // measuring wall-clock. Wall-clock around an iteration that performs real
    // fs I/O + a real backoff sleep is flaky under the full parallel suite
    // (event-loop congestion can push a 50ms backoff past a 400ms wall budget);
    // the emitted `ms` is the exact value the backoff logic chose, so asserting
    // on it is deterministic. cycleGapMs:1 keeps the success-path sleep tiny.
    const sleeps: number[] = [];
    const engine = new EternalAutonomyEngine({
      agent,
      projectRoot,
      noTaskCoolDownMs: 0,
      gitStatusReader: async () => '',
      transientBackoffBaseMs: 50,
      transientBackoffMaxMs: 1000,
      failureBudget: 99,
      cycleGapMs: 1,
      onStage: (s) => {
        if (s.phase === 'sleep') sleeps.push(s.ms);
      },
    });

    // Two transients (50ms, 100ms) then a success → resets streak.
    await engine.runOneIteration();
    await engine.runOneIteration();
    await engine.runOneIteration(); // success, streak resets

    // Now another transient: the backoff must restart at the base (50ms), NOT
    // the escalated 200ms it would be if the success hadn't reset the streak.
    // Swap in an always-failing agent without rebuilding the engine.
    (engine as any).opts.agent = makeMockAgent({
      todos: [{ id: 't2', content: 'work', status: 'pending' }],
      runImpl: async () =>
        ({
          status: 'failed',
          iterations: 1,
          error: { recoverable: true, describe: () => 'transient again' } as any,
        }) as any,
    });
    await engine.runOneIteration();

    // sleeps = [50 (transient #1), 100 (transient #2), 1 (success gap), 50 (reset backoff)]
    expect(sleeps[0]).toBe(50);
    expect(sleeps[1]).toBe(100);
    expect(sleeps.at(-1)).toBe(50);
  });

  it('passes autonomousContinue:true and a maxIterations cap to agent.run', async () => {
    const runCalls: Array<{ args: unknown; opts: any }> = [];
    const agent = makeMockAgent({
      todos: [{ id: 't1', content: 'work', status: 'pending' }],
      runImpl: async () => ({ status: 'done', iterations: 1, finalText: 'ok' }),
    });
    // Override run to capture opts (the helper's vi.fn already records but we want named access).
    (agent.run as any) = vi.fn(async (input: unknown, opts: any) => {
      runCalls.push({ args: input, opts });
      return { status: 'done', iterations: 1, finalText: 'ok' };
    });

    const engine = new EternalAutonomyEngine({
      agent,
      projectRoot,
      cycleGapMs: 0,
      noTaskCoolDownMs: 0,
      gitStatusReader: async () => '',
      iterationMaxAgentSteps: 25,
    });

    await engine.runOneIteration();
    expect(runCalls.length).toBe(1);
    expect(runCalls[0]!.opts.autonomousContinue).toBe(true);
    expect(runCalls[0]!.opts.maxIterations).toBe(25);
  });
});
