import { type PhaseGraph, PhaseStore } from '@wrongstack/goal';
import { describe, expect, it, vi } from 'vitest';
import {
  type GoalWsRunControlsHost,
  handleClear,
  handleResumeGraph,
  handleRevert,
  handleStop,
} from '../src/server/goal-ws-run-controls.js';

/**
 * A stop that reaches a finished run (a late /goal stop, or the stop that
 * Revert runs first) must not relabel it. The lifecycle table already keeps
 * the graph's runState; the host status and the broadcast must agree with it,
 * or the board reads "stopped" and offers Resume for a finished Goal.
 */
type Status = GoalWsRunControlsHost['runStatus'];

function makeHost(runStatus: Status, opts: { lease?: boolean } = {}) {
  const graph = {
    id: 'g1',
    title: 'The goal',
    runState: runStatus === 'idle' ? undefined : runStatus,
  } as PhaseGraph;
  const save = vi.fn(async () => undefined);
  const host = {
    logger: { warn: vi.fn() },
    startInFlight: false,
    orchestrator: null,
    stopping: false,
    runPromise: null,
    setupPromise: null,
    runStatus,
    releaseRunLease: opts.lease ? vi.fn(async () => undefined) : null,
    graph,
    abort: null,
    assessAbort: null,
    worktrees: null,
    runBase: null,
    projectRoot: '/proj',
    usedNicknames: new Set<string>(),
    broadcast: vi.fn(),
    broadcastState: vi.fn(),
    buildState: vi.fn(() => ({ graphId: null })),
    stopBroadcast: vi.fn(),
    releaseActiveRunLease: vi.fn(async () => undefined),
    persistence: { save },
  } as unknown as GoalWsRunControlsHost;
  host.handleStop = () => handleStop(host);
  const sent = () => vi.mocked(host.broadcast).mock.calls.map(([message]) => message.type);
  return { host, graph, save, sent };
}

describe('handleResumeGraph after acquiring the lease', () => {
  it.each(['revision', 'branch'])('refuses a changed %s and releases ownership', async (field) => {
    const { host, graph, save } = makeHost('stopped');
    graph.revision = 2;
    graph.workspace = { dir: 'checkout', branch: 'goal/build', baseBranch: 'main' };
    const latest = structuredClone(graph);
    if (field === 'revision') latest.revision = 3;
    else latest.workspace = { ...graph.workspace, branch: 'goal/other' };
    const release = vi.fn(async () => undefined);
    host.store = new PhaseStore({ baseDir: 'unused' });
    const acquire = vi.spyOn(host.store, 'acquireGoalRunLease').mockResolvedValue(release);
    const load = vi.spyOn(host.store, 'load').mockResolvedValue(latest);
    host.startRun = vi.fn();

    await handleResumeGraph(host, graph.id);

    expect(acquire).toHaveBeenCalledBefore(load);
    expect(host.broadcast).toHaveBeenCalledWith({
      type: 'goal.error',
      payload: { message: 'Goal resume failed: Goal revision conflict: reload before resuming.' },
    });
    expect(host.graph).toBe(graph);
    expect(host.runStatus).toBe('stopped');
    expect(host.startRun).not.toHaveBeenCalled();
    expect(save).not.toHaveBeenCalled();
    expect(release).toHaveBeenCalledOnce();
  });
});

describe('handleStop on a finished Goal run', () => {
  for (const status of ['completed', 'failed'] as const) {
    it(`keeps a ${status} run ${status} and answers with its state, not goal.stopped`, async () => {
      const { host, graph, save, sent } = makeHost(status);
      await handleStop(host);

      expect(host.runStatus).toBe(status);
      expect(graph.runState).toBe(status);
      expect(sent()).not.toContain('goal.stopped');
      expect(host.broadcastState).toHaveBeenCalledTimes(1);
      expect(save).not.toHaveBeenCalled();
      expect(host.releaseActiveRunLease).toHaveBeenCalledTimes(1);
    });
  }

  it('a Revert with no git baseline leaves a completed run completed', async () => {
    const { host, sent } = makeHost('completed');
    await handleRevert(host);

    expect(host.runStatus).toBe('completed');
    expect(sent()).toEqual(['goal.reverted']);
  });

  it('still stops a live run: stopped status, persisted state and goal.stopped (control)', async () => {
    const { host, graph, save, sent } = makeHost('running', { lease: true });
    await handleStop(host);

    expect(host.runStatus).toBe('stopped');
    expect(graph.runState).toBe('stopped');
    expect(save).toHaveBeenCalledWith(graph);
    expect(sent()).toContain('goal.stopped');
  });

  it('clears a completed board to idle without a spurious goal.stopped', async () => {
    const { host, sent } = makeHost('completed');
    await handleClear(host);

    expect(host.runStatus).toBe('idle');
    expect(host.graph).toBeNull();
    expect(sent()).toEqual(['goal.cleared', 'goal.state']);
  });
});
