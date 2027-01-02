import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { EventBus } from '@wrongstack/contracts/kernel/events';
import type { TaskNode } from '@wrongstack/contracts/types';
import type { AgentFactory } from '@wrongstack/coordination';
import { DefaultTaskStore } from '@wrongstack/core/tasking';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { SddBoardSnapshot } from '../src/board-types.js';
import { currentRunOwner } from '../src/run-owner.js';
import { SddBoardStore } from '../src/sdd-board-store.js';
import { applySddReviewDecision, sddRunLiveReason } from '../src/sdd-lifecycle.js';
import { SddParallelRun } from '../src/sdd-parallel-run.js';
import { SddRunRegistry } from '../src/sdd-run-registry.js';
import { parseSpecificationJSON } from '../src/spec-builder-parsing.js';
import { applySddControlCommand, startSddRun } from '../src/start-sdd-run.js';
import { TaskTracker } from '../src/task-tracker.js';

const SESSION = '2027-01-01/sess_01TEST00000000000000000000';
const done = { status: 'done', iterations: 1, toolCalls: 0, finalText: 'done' };
let dir: string;
beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sdd-integrity-'));
});
afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

const leader = () => ({ events: new EventBus(), run: async () => ({}) }) as never;
const workers = (run: (config: { model?: string; provider?: string }) => Promise<unknown>) =>
  (async (config: never) => {
    const events = new EventBus();
    return { events, agent: { events, run: () => run(config) } };
  }) as never as AgentFactory;
const gate = () => {
  let open!: () => void;
  const opened = new Promise<void>((resolve) => {
    open = resolve;
  });
  return { opened, open };
};
async function plan(titles: string[], extra: Partial<TaskNode> = {}) {
  const tracker = new TaskTracker({ store: new DefaultTaskStore() });
  const graph = await tracker.createGraph('spec', 'G');
  const tasks = titles.map((title) =>
    tracker.addNode({
      title,
      description: title,
      type: 'feature',
      priority: 'high',
      status: 'pending',
      ...extra,
    }),
  );
  return { tracker, graph, tasks };
}
const boards = () => new SddBoardStore({ baseDir: path.join(dir, 'boards') });
/** A board store that only remembers the last board. */
const memoryBoards = () => {
  const store = {
    last: undefined as SddBoardSnapshot | undefined,
    saveSnapshot: async (snapshot: SddBoardSnapshot) => {
      store.last = snapshot;
    },
    appendEvent: async () => {},
    drainControl: async () => [],
  };
  return store;
};
const start = (
  work: Pick<Awaited<ReturnType<typeof plan>>, 'tracker' | 'graph'>,
  subagentFactory: AgentFactory,
  over: Partial<Parameters<typeof startSddRun>[0]> = {},
) =>
  startSddRun({
    tracker: work.tracker,
    graph: work.graph,
    agent: leader(),
    projectRoot: dir,
    events: new EventBus(),
    sessionId: SESSION,
    boardStore: memoryBoards() as never,
    controlTransport: 'legacy-file',
    maxFailedRetrySweeps: 0,
    subagentFactory,
    ...over,
  });
/** A board of this boot: an older one cannot belong to a live process. */
const BOARD_TIME = Date.now();

const running = (over: Partial<SddBoardSnapshot>): SddBoardSnapshot =>
  ({
    runId: 'run',
    graphId: 'graph',
    title: 'G',
    status: 'running',
    updatedAt: BOARD_TIME,
    startedAt: 0,
    tasks: [],
    columns: [],
    progress: { total: 0, completed: 0, failed: 0 },
    ...over,
  }) as never;

describe('a run that is alive', () => {
  it('says "paused" on its board until it is resumed', async () => {
    const hold = gate();
    const started = gate();
    const registry = new SddRunRegistry();
    const store = memoryBoards();
    const run = start(
      await plan(['T1']),
      workers(async () => {
        started.open();
        await hold.opened;
        return done;
      }),
      { registry, boardStore: store as never },
    );
    await started.opened;
    registry.getActive()!.pause();
    await run.projector.drain();
    expect(store.last?.status).toBe('paused');
    registry.getActive()!.resume();
    await run.projector.drain();
    expect(store.last?.status).toBe('running');
    hold.open();
    await run.completion;
    expect(run.projector.snapshot().status).toBe('completed');
  });

  it('is not started a second time on the same graph, but can be started again later', async () => {
    const hold = gate();
    const started = gate();
    const work = await plan(['T1']);
    const factory = workers(async () => {
      started.open();
      await hold.opened;
      return done;
    });
    const first = start(work, factory);
    await started.opened;
    expect(() => start(work, factory)).toThrow(/already/);
    expect(work.tracker.getNode(work.tasks[0]!.id)?.status).toBe('in_progress');
    hold.open();
    await first.completion;
    await start(work, factory).completion;
  });

  it('keeps its worktrees however long it is silent, also behind a newer finished board', async () => {
    const live = (now: number) =>
      sddRunLiveReason({ projectRoot: dir, boardsDir: path.join(dir, 'boards'), now: () => now });
    const owner = currentRunOwner();
    await boards().saveSnapshot(running({ owner }));
    expect(await live(BOARD_TIME + 3_600_000)).toMatch(/live/);
    await boards().saveSnapshot(
      running({ runId: 'new', status: 'completed', updatedAt: BOARD_TIME + 1_000_000 }),
    );
    expect(await live(BOARD_TIME + 1_000_000)).toMatch(/live/);
    await boards().saveSnapshot(running({ owner, status: 'paused' }));
    expect(await live(BOARD_TIME + 8_200_000)).toMatch(/paused/);
    await boards().saveSnapshot(running({ owner: { ...owner, pid: 2_000_000_000 } }));
    expect(await live(BOARD_TIME + 1)).toBeUndefined();
  });

  it('gets a review that was answered on the board of an older run of the same graph', async () => {
    const work = await plan(['REVIEWED', 'LATER']);
    const [reviewed, later] = work.tasks;
    work.tracker.updateNodeStatus(reviewed!.id, 'review', 'judge was away');
    await boards().saveSnapshot(
      running({ runId: 'old', graphId: work.graph.id, status: 'completed' }),
    );
    const answer = () =>
      applySddReviewDecision({
        projectRoot: dir,
        paths: {
          projectTaskGraphs: path.join(dir, 'graphs'),
          projectSddBoards: path.join(dir, 'boards'),
        } as never,
        runId: 'old',
        taskId: reviewed!.id,
        decision: 'accept',
      });
    const hold = gate();
    const started = gate();
    const newer = start(
      work,
      workers(async () => {
        started.open();
        await hold.opened;
        return done;
      }),
      { boardStore: boards() },
    );
    await started.opened;
    newer.projector.refresh();
    await newer.projector.drain();
    expect(await answer()).toEqual({ ok: true, taskId: reviewed!.id, decision: 'accept' });
    hold.open();
    await newer.completion;
    expect([reviewed, later].map((task) => work.tracker.getNode(task!.id)?.status)).toEqual([
      'completed',
      'completed',
    ]);
  });
});

describe('task settings and budgets', () => {
  const runOf = (
    work: Pick<Awaited<ReturnType<typeof plan>>, 'tracker' | 'graph'>,
    subagentFactory?: AgentFactory,
    over: object = {},
  ) =>
    new SddParallelRun({
      tracker: work.tracker,
      graph: work.graph,
      agent: leader(),
      projectRoot: dir,
      sessionId: SESSION,
      events: new EventBus(),
      parallelSlots: 1,
      subagentFactory,
      ...over,
    });

  it('goes back to the default model and provider together', async () => {
    const used: unknown[] = [];
    const work = await plan(['T1']);
    const run = runOf(
      work,
      workers(async ({ model, provider }) => {
        used.push({ model, provider });
        return done;
      }),
      { defaultModel: 'default-model', defaultProvider: 'default-provider' },
    );
    const taskId = work.tasks[0]!.id;
    const set = (payload: object) =>
      applySddControlCommand(run, { type: 'set_task_model', payload: { taskId, ...payload } });
    set({ model: 'x', provider: 'provider-x' });
    set({ model: 'y' });
    expect(work.tracker.getNode(taskId)?.metadata).toMatchObject({
      model: 'y',
      provider: 'provider-x',
    });
    set({});
    await run.run();
    expect(used).toEqual([{ model: 'default-model', provider: 'default-provider' }]);
  });

  it('finishes the retry sweeps it is configured to make', async () => {
    let attempts = 0;
    const fail = workers(async () => {
      attempts++;
      throw new Error('provider down');
    });
    const work = await plan(['1', '2', '3', '4', '5', '6']);
    const { finalProgress } = await runOf(work, fail).run();
    // Six tasks, four attempts each, and one sweep that repeats all of it.
    expect({ attempts, failed: finalProgress.failed, pending: finalProgress.pending }).toEqual({
      attempts: 48,
      failed: 6,
      pending: 0,
    });
    attempts = 0;
    await runOf(await plan(['1', '2', '3']), fail, { maxTotalWaves: 5 }).run();
    expect(attempts).toBe(5);
  });

  it('keeps the last task of a requirement after a split', async () => {
    const work = await plan(['Encrypt'], { specRequirementId: 'REQ-1' });
    work.graph.requiredRequirementIds = ['REQ-1'];
    const run = runOf(work);
    const leaves = run.splitTask(work.tasks[0]!.id, [
      { title: 'a', description: 'a' },
      { title: 'b', description: 'b' },
    ]);
    expect(leaves.map((id) => work.tracker.getNode(id)?.specRequirementId)).toEqual([
      'REQ-1',
      'REQ-1',
    ]);
    expect(leaves.map((id) => run.deleteTask(id))).toEqual([true, false]);
    expect(work.tracker.getProgress().percentComplete).toBeLessThan(100);
  });
});

it('gives every requirement its own id', () => {
  const ids = (given: unknown[]) =>
    parseSpecificationJSON(
      JSON.stringify({
        title: 'S',
        overview: 'o',
        requirements: given.map((id) => ({
          ...(id === undefined ? {} : { id }),
          description: 'd',
        })),
      }),
      'S',
      SESSION,
    ).requirements.map((requirement) => requirement.id);
  expect(ids(['REQ-1', 'AUTH-2'])).toEqual(['REQ-1', 'AUTH-2']);
  expect(ids([undefined, undefined])).toEqual(['REQ-1', 'REQ-2']);
  expect(ids(['REQ-2', undefined])).toEqual(['REQ-2', 'REQ-1']);
  expect(ids([undefined, 'REQ-1'])).toEqual(['REQ-2', 'REQ-1']);
  expect(ids(['A', 'A', ' ', ' B '])).toEqual(['A', 'REQ-1', 'REQ-2', 'B']);
});
