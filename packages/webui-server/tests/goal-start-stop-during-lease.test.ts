/**
 * A stop that lands while `goal.start` is still acquiring its run lease must end
 * the start there: the planner (a full LLM turn) never runs, no planning board is
 * saved, and the lease the start acquired is released exactly once.
 */
import { expect, it, vi } from 'vitest';
import { startGoalRun } from '../src/server/goal-run.js';
import { handleStart, handleStop } from '../src/server/goal-ws-run-controls.js';

function host(goalId?: string) {
  let grant!: (release: () => Promise<void>) => void;
  const lease = new Promise<() => Promise<void>>((resolve) => {
    grant = resolve;
  });
  const leaseRelease = vi.fn(async () => {});
  const planPhases = vi.fn(async () => []);
  const save = vi.fn(async () => {});
  const value: any = {
    goalId,
    startInFlight: false,
    runStatus: 'idle',
    orchestrator: null,
    runPromise: null,
    setupPromise: null,
    stopping: false,
    graph: null,
    abort: null,
    assessAbort: null,
    releaseRunLease: null,
    projectRoot: undefined,
    logger: { info() {}, warn() {}, error() {}, debug() {} },
    context: { session: { id: 'session-1' } },
    store: {
      acquireRunLease: () => lease,
      acquireGoalRunLease: () => lease,
    },
    planPhases,
    broadcast: vi.fn(),
    broadcastState: vi.fn(),
    stopBroadcast: vi.fn(),
    persistence: { save },
    releaseActiveRunLease: async () => {
      const owner = value.releaseRunLease;
      value.releaseRunLease = null;
      await owner?.();
    },
  };
  value.startRun = (payload?: Record<string, unknown>) => startGoalRun(value, payload);
  return {
    value,
    grant: (release = leaseRelease) => grant(release),
    leaseRelease,
    planPhases,
    save,
  };
}

for (const goalId of [undefined, 'goal-a']) {
  it(`never plans a ${goalId ? 'per-Goal' : 'root'} start stopped while acquiring its lease`, async () => {
    const h = host(goalId);
    const start = handleStart(h.value, { goal: 'Plan me' });
    h.value.setupPromise = start;
    const stop = handleStop(h.value);
    h.grant();
    await Promise.all([start, stop]);

    expect(h.planPhases).not.toHaveBeenCalled();
    expect(h.save).not.toHaveBeenCalled();
    expect(h.value.graph).toBeNull();
    expect(h.value.runStatus).toBe('stopped');
    expect(h.leaseRelease).toHaveBeenCalledTimes(1);
    const stopped = h.value.broadcast.mock.calls.filter(
      ([msg]: [{ type: string }]) => msg.type === 'goal.stopped',
    );
    expect(stopped).toHaveLength(1);
  });
}
