/**
 * Run time counts toward a Goal's `maxMinutes` budget across resumes. A user stop
 * takes ownership of the run (clears host.orchestrator) before the run settles, so
 * the time spent in the task the stop interrupted must still reach the saved usage.
 */
import type { PhaseGraph } from '@wrongstack/goal';
import { afterEach, expect, it, vi } from 'vitest';
import { type GoalRunHost, startGoalRun } from '../src/server/goal-run.js';
import { type GoalWsRunControlsHost, handleStop } from '../src/server/goal-ws-run-controls.js';

const MINUTE = 60_000;
let clock = 1_000_000;

afterEach(() => {
  vi.restoreAllMocks();
});

function host() {
  const savedElapsed: number[] = [];
  let taskStarted!: () => void;
  const started = new Promise<void>((resolve) => {
    taskStarted = resolve;
  });
  const value = {
    goalId: undefined,
    abort: null,
    assessAbort: null,
    planPhases: async () => [],
    stopping: false,
    startInFlight: false,
    setupPromise: null,
    broadcast: () => {},
    runStatus: 'idle',
    logger: { info: () => {}, warn: () => {}, error: () => {}, debug: () => {} },
    graph: null,
    worktrees: null,
    runBase: null,
    events: undefined,
    projectRoot: undefined,
    context: { session: { id: 'session-1' } },
    // Snapshot at save time: the graph object keeps mutating afterwards.
    persistence: {
      save: async (graph: PhaseGraph) => void savedElapsed.push(graph.budgetUsage?.elapsedMs ?? -1),
    },
    runRepairPhase: async () => {},
    // A long task that runs until the stop aborts it.
    executeTaskWithAgent: (_task: unknown, _phase: string, _env: unknown, signal?: AbortSignal) =>
      new Promise((_resolve, reject) => {
        taskStarted();
        signal?.addEventListener('abort', () => reject(new Error('aborted')));
      }),
    runChimeraReview: async () => {},
    persistDetached: () => {},
    broadcastState: () => {},
    orchestrator: null,
    startBroadcast: () => {},
    runPromise: null,
    stopBroadcast: () => {},
    // The run holds its lease, so a stop persists the graph.
    releaseRunLease: async () => {},
    releaseActiveRunLease: async () => {},
  };
  return {
    runHost: value as unknown as GoalRunHost,
    controlsHost: value as unknown as GoalWsRunControlsHost,
    savedElapsed,
    started,
  };
}

it('a user stop saves the run time of the task it interrupted', async () => {
  vi.spyOn(Date, 'now').mockImplementation(() => clock);
  const h = host();
  await startGoalRun(h.runHost, {
    goal: 'Timed goal',
    verifyTasks: false,
    worktrees: false,
    budget: { maxMinutes: 60 },
    phases: [
      {
        name: 'Only phase',
        description: 'd',
        priority: 'medium',
        estimateHours: 1,
        parallelizable: false,
        taskTemplates: [
          {
            title: 'Long task',
            description: 'runs until stopped',
            type: 'feature',
            priority: 'medium',
            estimateHours: 1,
          },
        ],
      },
    ],
  });
  await h.started;
  clock += 25 * MINUTE;

  await handleStop(h.controlsHost);

  const graph = h.runHost.graph!;
  expect(graph.runState).toBe('stopped');
  expect(graph.budgetUsage?.elapsedMs).toBe(25 * MINUTE);
  // The stop's own save must carry it, or a resume restarts the clock.
  expect(h.savedElapsed.at(-1)).toBe(25 * MINUTE);
});
