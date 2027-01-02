import { spawnSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { EventBus } from '@wrongstack/contracts/kernel/events';
import { DefaultTaskStore, TaskTracker } from '@wrongstack/core/tasking';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { buildBoardSnapshot } from '../src/board-types.js';
import { SddBoardStore } from '../src/sdd-board-store.js';
import { applySddReviewDecision, syncSddBoard } from '../src/sdd-lifecycle.js';
import { SddRunRegistry } from '../src/sdd-run-registry.js';
import { applySddControlCommand, startSddRun } from '../src/start-sdd-run.js';
import { TaskGraphStore } from '../src/task-graph-store.js';
import { decideReviewedTask, MAX_REVIEW_NOTE, reworkDirective } from '../src/task-review.js';

let dir: string;
beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sdd-review-'));
});
afterEach(() => fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 }));

const node = (title: string, status: 'pending' | 'review' | 'completed' | 'failed') => ({
  title,
  description: title,
  type: 'feature' as const,
  priority: 'medium' as const,
  status,
});

/** An ended run on disk: `a` waits for review, `b` is done. */
async function endedRun(other: 'completed' | 'failed' = 'completed') {
  const paths = {
    projectTaskGraphs: path.join(dir, 'graphs'),
    projectSddBoards: path.join(dir, 'boards'),
  };
  const store = new TaskGraphStore({ baseDir: paths.projectTaskGraphs });
  const tracker = new TaskTracker({ store });
  const graph = await tracker.createGraph('spec', 'Feature');
  const a = tracker.addNode({ ...node('A', 'review'), metadata: { reviewReason: 'judge down' } });
  tracker.addNode(node('B', other));
  await tracker.flushPersistence();
  const boards = new SddBoardStore({ baseDir: paths.projectSddBoards });
  const snapshot = buildBoardSnapshot(
    graph,
    { runId: 'run-1', status: 'review', startedAt: 1, wave: 0 },
    1,
  );
  await boards.saveSnapshot(snapshot);
  const decide = (decision: 'accept' | 'send_back', note?: string) =>
    applySddReviewDecision({
      projectRoot: dir,
      paths,
      runId: 'run-1',
      taskId: a.id,
      decision,
      note,
    });
  return { paths, store, graph, tracker, a, boards, snapshot, decide };
}

// Real files: on Windows each save starts a process that sets the permissions.
describe('a decision after the run ended', { timeout: 20_000 }, () => {
  it('shows the reason, and accepting finishes the plan on disk and on the board', async () => {
    const run = await endedRun();
    expect(run.snapshot.tasks[0]).toMatchObject({ status: 'review', reviewReason: 'judge down' });
    const result = await run.decide('accept');
    expect(result).toMatchObject({ ok: true, needsRun: false });
    expect(result.snapshot).toMatchObject({ status: 'completed', runId: 'run-1' });
    expect(result.snapshot?.tasks[0]).not.toHaveProperty('reviewReason');
    expect(result.snapshot?.feed?.[0]?.text).toContain('accepted by you');
    expect((await run.store.load(run.graph.id))?.nodes.get(run.a.id)?.status).toBe('completed');
    expect((await run.boards.load('run-1'))?.status).toBe('completed');
    // A second window that still shows the button is told so.
    expect(await run.decide('accept')).toMatchObject({
      ok: false,
      reason: expect.stringContaining('no longer waiting'),
    });
  });

  it('sending back keeps the note, reopens the plan and says that a run is needed', async () => {
    const run = await endedRun();
    const result = await run.decide('send_back', '  add tests  ');
    expect(result).toMatchObject({ ok: true, needsRun: true });
    expect(result.snapshot).toMatchObject({ status: 'stopped' });
    expect(result.snapshot?.tasks[0]).toMatchObject({ status: 'pending', reviewNote: 'add tests' });
  });

  it('keeps a failed plan failed', async () => {
    const run = await endedRun('failed');
    expect((await run.decide('accept')).snapshot?.status).toBe('failed');
  });

  it('refuses an unknown run or a lost graph', async () => {
    const run = await endedRun();
    const unknown = { projectRoot: dir, paths: run.paths, taskId: run.a.id } as const;
    expect(
      (await applySddReviewDecision({ ...unknown, runId: 'nope', decision: 'accept' })).ok,
    ).toBe(false);
    await run.store.delete(run.graph.id);
    expect((await applySddReviewDecision({ ...unknown, decision: 'accept' })).reason).toContain(
      'graph',
    );
  });

  it('takes over a "running" board only when its process is proven gone', async () => {
    const run = await endedRun();
    const host = os.hostname();
    const board = (owner?: { pid: number; host: string }) =>
      run.boards.saveSnapshot({ ...run.snapshot, status: 'running', updatedAt: Date.now(), owner });
    const gone = spawnSync(process.execPath, ['--version']).pid;
    for (const owner of [undefined, { pid: process.pid, host }, { pid: gone, host: 'elsewhere' }]) {
      await board(owner);
      expect(await run.decide('accept')).toMatchObject({ ok: false, live: true });
    }
    await board({ pid: gone, host });
    expect(await run.decide('accept')).toMatchObject({ ok: true });
  });

  it('a terminal change reaches the board of an ended run but never a live one', async () => {
    const run = await endedRun();
    decideReviewedTask(run.tracker, run.a.id, 'accept');
    const opts = { projectRoot: dir, paths: run.paths, runId: 'run-1' };
    expect((await syncSddBoard(opts, run.graph))?.status).toBe('completed');
    await run.boards.saveSnapshot({ ...run.snapshot, status: 'running' });
    expect(await syncSddBoard(opts, run.graph)).toBeUndefined();
    expect(await syncSddBoard({ ...opts, runId: undefined }, run.graph)).toBeUndefined();
  });
});

describe('a run with a task nobody could judge', () => {
  async function run(
    work: (attempt: number) => { review?: string },
    beforeEnd: () => Promise<void> = async () => {},
  ) {
    const tracker = new TaskTracker({ store: new DefaultTaskStore() });
    const graph = await tracker.createGraph('spec', 'Feature');
    const first = tracker.addNode(node('first', 'pending'));
    const next = tracker.addNode(node('next', 'pending'));
    tracker.addDependency(first.id, next.id);
    const events = new EventBus();
    const reviews: string[] = [];
    events.on('sdd.task.review', (e) => reviews.push(e.taskId));
    const prompts: string[] = [];
    let attempt = 0;
    const boards = new SddBoardStore({ baseDir: path.join(dir, 'boards') });
    const start = (over: { controlDrainMs?: number } = {}) =>
      startSddRun({
        ...over,
        tracker,
        graph,
        agent: { events, run: async () => ({}) } as never,
        projectRoot: dir,
        events,
        sessionId: 'tab',
        controlTransport: 'legacy-file',
        subagentFactory: (async () => ({
          agent: {
            run: async (input: unknown) => {
              prompts.push(JSON.stringify(input));
              return { status: 'done', iterations: 1, finalText: 'done' };
            },
          },
          events: new EventBus(),
        })) as never,
        boardStore: boards,
        registry: new SddRunRegistry(),
        verifyTask: async ({ task }) => {
          if (task.id === first.id) return { ok: true, ...work(attempt++) };
          await beforeEnd();
          return { ok: true };
        },
      });
    return { tracker, first, next, start, reviews, prompts, boards };
  }

  it('finishes the rest, ends as "review" and not as done or failed', async () => {
    const r = await run(() => ({ review: 'judge down' }));
    const handle = r.start();
    const result = await handle.completion;
    expect(result).toMatchObject({ totalCompleted: 1, totalFailed: 0, deadlocked: false });
    expect(r.tracker.getNode(r.first.id)).toMatchObject({
      status: 'review',
      metadata: { reviewReason: 'judge down' },
    });
    expect(r.tracker.getNode(r.next.id)?.status).toBe('completed');
    expect(r.reviews).toEqual([r.first.id]);
    expect(handle.projector.snapshot().status).toBe('review');
  });

  it('gives the note of the user to the next attempt', async () => {
    const r = await run((attempt) => (attempt === 0 ? { review: 'unclear' } : {}));
    const first = r.start();
    await first.completion;
    applySddControlCommand(first.run, {
      type: 'send_back_task',
      payload: { taskId: r.first.id, note: 'use the shared parser' },
    });
    expect(r.tracker.getNode(r.first.id)?.status).toBe('pending');
    const second = r.start();
    await second.completion;
    expect(r.prompts.at(-1)).toContain('use the shared parser');
    expect(second.projector.snapshot().status).toBe('completed');
  });

  it('counts an answer that was queued while the run was ending, but no steering', async () => {
    let handle: ReturnType<typeof startSddRun>;
    const r = await run(
      () => ({ review: 'unclear' }),
      async () => {
        const queue = (type: string, taskId: string) =>
          r.boards.appendControl(handle.runId, { ts: 1, type, payload: { taskId } });
        await queue('accept_task', r.first.id);
        await queue('retry', r.next.id);
      },
    );
    handle = r.start({ controlDrainMs: 60_000 });
    await handle.completion;
    expect(r.tracker.getNode(r.first.id)?.status).toBe('completed');
    expect(r.tracker.getNode(r.next.id)?.status).toBe('completed');
    expect((await r.boards.load(handle.runId))?.status).toBe('completed');
  });

  it('accepts through the command queue of a live run, once', async () => {
    const r = await run(() => ({ review: 'unclear' }));
    const handle = r.start();
    await handle.completion;
    applySddControlCommand(handle.run, { type: 'accept_task', payload: { taskId: r.first.id } });
    expect(r.tracker.getNode(r.first.id)?.status).toBe('completed');
    expect(handle.run.decideReview(r.first.id, 'send_back')).toBe(false);
  });
});

it('tells the worker about merged code and bounds the note', async () => {
  const tracker = new TaskTracker({ store: new DefaultTaskStore() });
  await tracker.createGraph('spec', 'g');
  const task = tracker.addNode({ ...node('A', 'review'), metadata: { mergedShas: ['abc123'] } });
  expect(decideReviewedTask(tracker, task.id, 'send_back', 'x'.repeat(9_000))).toBe(true);
  const directive = reworkDirective(tracker.getNode(task.id)!).join('\n');
  expect(directive).toContain('already merged (abc123)');
  expect(directive.length).toBeLessThan(MAX_REVIEW_NOTE + 400);
  expect(reworkDirective({ metadata: {} })).toEqual([]);
});
