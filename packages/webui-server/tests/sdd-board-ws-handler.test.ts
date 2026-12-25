import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { EventBus } from '@wrongstack/contracts/kernel';
import type { TrustBoundary } from '@wrongstack/core/security';
import { TaskTracker } from '@wrongstack/core/tasking';
import { type SddBoardSnapshot, SddBoardStore, TaskGraphStore } from '@wrongstack/sdd';
import { afterEach, describe, expect, it } from 'vitest';
import { SddBoardWebSocketHandler } from '../src/index.js';

/** Minimal ws stub capturing sent JSON messages. */
function fakeWs() {
  const sent: Array<{ type: string; payload: unknown }> = [];
  return {
    readyState: 1,
    send: (data: string) => sent.push(JSON.parse(data)),
    on: () => {},
    sent,
  } as never;
}

const dirs: string[] = [];
async function tmpDir(): Promise<string> {
  const d = await fs.mkdtemp(path.join(os.tmpdir(), 'sdd-board-ws-'));
  dirs.push(d);
  return d;
}

afterEach(async () => {
  for (const d of dirs.splice(0))
    await fs.rm(d, { recursive: true, force: true }).catch(() => undefined);
});

function snapshot(over: Partial<SddBoardSnapshot> = {}): SddBoardSnapshot {
  return {
    runId: 'r1',
    graphId: 'g1',
    title: 'T',
    status: 'completed',
    startedAt: 0,
    updatedAt: 0,
    progress: {
      total: 1,
      completed: 1,
      failed: 0,
      inProgress: 0,
      pending: 0,
      blocked: 0,
      review: 0,
      percentComplete: 100,
      estimatedHours: 0,
      actualHours: 0,
    },
    wave: 0,
    tasks: [],
    columns: [],
    ...over,
  };
}

function lifecyclePaths(root: string, boardsDir: string) {
  return {
    projectRoot: root,
    controlTransport: 'legacy-file' as const,
    stateTransport: 'legacy-file' as const,
    paths: {
      projectSpecs: path.join(root, 'specs'),
      projectTaskGraphs: path.join(root, 'task-graphs'),
      projectSddSession: path.join(root, 'sdd-session.json'),
      projectSddBoards: boardsDir,
    },
  };
}

function trustBoundary(kind: 'allow' | 'deny'): TrustBoundary {
  return {
    evaluate: async () => ({ kind, reason: kind === 'allow' ? 'test allow' : 'test deny' }),
  };
}

async function readControl(boardsDir: string, runId: string): Promise<string> {
  return fs.readFile(path.join(boardsDir, `${runId}.control.jsonl`), 'utf8').catch(() => '');
}

describe('SddBoardWebSocketHandler — lifecycle', () => {
  it('drops retained clients and the latest snapshot on dispose', async () => {
    const root = await tmpDir();
    const handler = new SddBoardWebSocketHandler(path.join(root, 'sdd-boards'));
    handler.addClient(fakeWs());
    const internal = handler as unknown as {
      clients: Set<unknown>;
      latest: SddBoardSnapshot | null;
    };
    internal.latest = snapshot();

    handler.dispose();
    expect(internal.clients.size).toBe(0);
    expect(internal.latest).toBeNull();
  });

  it('polls standalone board storage only while clients are connected', async () => {
    const root = await tmpDir();
    const listeners = new Map<string, () => void>();
    const ws = {
      readyState: 1,
      send: () => undefined,
      on: (event: string, listener: () => void) => listeners.set(event, listener),
    } as never;
    const handler = new SddBoardWebSocketHandler(path.join(root, 'sdd-boards'));
    const internal = handler as unknown as { poll: ReturnType<typeof setInterval> | null };

    expect(internal.poll).toBeNull();
    handler.addClient(ws);
    expect(internal.poll).not.toBeNull();
    listeners.get('close')?.();
    expect(internal.poll).toBeNull();
    handler.dispose();
  });

  it('applies cleanup_worktrees from disk and broadcasts a lifecycle_result', async () => {
    const root = await tmpDir();
    const boardsDir = path.join(root, 'sdd-boards');
    const handler = new SddBoardWebSocketHandler(
      boardsDir,
      undefined,
      lifecyclePaths(root, boardsDir),
    );
    const ws = fakeWs();
    handler.addClient(ws);

    await handler.handleMessage({ type: 'sdd.board.cleanup_worktrees' });

    const res = (
      ws as unknown as { sent: Array<{ type: string; payload: { op: string; ok: boolean } }> }
    ).sent.find((m) => m.type === 'sdd.board.lifecycle_result');
    expect(res?.payload).toMatchObject({ op: 'cleanup_worktrees', ok: true });
    handler.dispose();
  });

  it('destroy clears the board and pushes an empty snapshot', async () => {
    const root = await tmpDir();
    const boardsDir = path.join(root, 'sdd-boards');
    await fs.mkdir(lifecyclePaths(root, boardsDir).paths.projectSpecs, { recursive: true });
    const handler = new SddBoardWebSocketHandler(
      boardsDir,
      undefined,
      lifecyclePaths(root, boardsDir),
    );
    const ws = fakeWs();
    handler.addClient(ws);

    await handler.handleMessage({ type: 'sdd.board.destroy', payload: {} });

    const sent = (ws as unknown as { sent: Array<{ type: string; payload: unknown }> }).sent;
    expect(sent.find((m) => m.type === 'sdd.board.lifecycle_result')?.payload).toMatchObject({
      op: 'destroy',
      ok: true,
    });
    // A cleared board is broadcast as a null snapshot.
    expect(sent.some((m) => m.type === 'sdd.board.snapshot' && m.payload === null)).toBe(true);
    handler.dispose();
  });

  it('refuses a lifecycle op while the run is still active', async () => {
    const root = await tmpDir();
    const boardsDir = path.join(root, 'sdd-boards');
    const events = new EventBus();
    const handler = new SddBoardWebSocketHandler(
      boardsDir,
      events,
      lifecyclePaths(root, boardsDir),
    );
    const ws = fakeWs();
    handler.addClient(ws);
    // Make the handler believe a run is live.
    events.emit('sdd.board.snapshot', {
      runId: 'r1',
      snapshot: snapshot({ status: 'running' }),
    } as never);

    await handler.handleMessage({ type: 'sdd.board.rollback' });

    const res = (
      ws as unknown as {
        sent: Array<{ type: string; payload: { op: string; ok: boolean; reason?: string } }>;
      }
    ).sent.find((m) => m.type === 'sdd.board.lifecycle_result');
    expect(res?.payload.ok).toBe(false);
    expect(res?.payload.reason).toMatch(/stop the run first/i);
    handler.dispose();
  });

  // The guard read only the in-memory cache, which a run driven by another
  // process never fills (and standalone fills only on the first poll): the
  // Destroy flow's deadline then wiped a live run's artifacts.
  it('refuses while a durably-recorded run is live even with nothing cached', async () => {
    const root = await tmpDir();
    const boardsDir = path.join(root, 'sdd-boards');
    const specsDir = lifecyclePaths(root, boardsDir).paths.projectSpecs;
    await fs.mkdir(specsDir, { recursive: true });
    const { SddBoardStore } = await import('@wrongstack/sdd');
    await new SddBoardStore({ baseDir: boardsDir }).saveSnapshot(
      snapshot({ runId: 'other-process', status: 'running', updatedAt: Date.now() }),
    );
    const handler = new SddBoardWebSocketHandler(
      boardsDir,
      new EventBus(),
      lifecyclePaths(root, boardsDir),
    );
    const ws = fakeWs();
    handler.addClient(ws);

    await handler.handleMessage({ type: 'sdd.board.destroy', payload: {} });

    const sent = (ws as unknown as { sent: Array<{ type: string; payload: unknown }> }).sent;
    expect(sent.find((m) => m.type === 'sdd.board.lifecycle_result')?.payload).toMatchObject({
      op: 'destroy',
      ok: false,
      reason: expect.stringMatching(/stop the run first/i),
    });
    await expect(fs.stat(specsDir)).resolves.toBeTruthy();
    handler.dispose();
  });

  it('is not blocked by finished runs on disk', async () => {
    const root = await tmpDir();
    const boardsDir = path.join(root, 'sdd-boards');
    const { SddBoardStore } = await import('@wrongstack/sdd');
    const store = new SddBoardStore({ baseDir: boardsDir });
    await store.saveSnapshot(snapshot({ runId: 'done', status: 'completed', updatedAt: 1 }));
    await store.saveSnapshot(snapshot({ runId: 'halted', status: 'stopped', updatedAt: 2 }));
    const handler = new SddBoardWebSocketHandler(
      boardsDir,
      undefined,
      lifecyclePaths(root, boardsDir),
    );
    const ws = fakeWs();
    handler.addClient(ws);

    await handler.handleMessage({ type: 'sdd.board.cleanup_worktrees' });

    const sent = (ws as unknown as { sent: Array<{ type: string; payload: unknown }> }).sent;
    expect(sent.find((m) => m.type === 'sdd.board.lifecycle_result')?.payload).toMatchObject({
      op: 'cleanup_worktrees',
      ok: true,
    });
    handler.dispose();
  });

  it('fails closed when the run state cannot be read', async () => {
    const root = await tmpDir();
    const boardsDir = path.join(root, 'sdd-boards');
    const handler = new SddBoardWebSocketHandler(
      boardsDir,
      undefined,
      lifecyclePaths(root, boardsDir),
    );
    (handler as unknown as { listBoardEntries: () => Promise<never> }).listBoardEntries =
      async () => {
        throw new Error('daemon unavailable');
      };
    const ws = fakeWs();
    handler.addClient(ws);

    await handler.handleMessage({ type: 'sdd.board.rollback' });

    const sent = (ws as unknown as { sent: Array<{ type: string; payload: unknown }> }).sent;
    expect(sent.find((m) => m.type === 'sdd.board.lifecycle_result')?.payload).toMatchObject({
      op: 'rollback',
      ok: false,
      reason: expect.stringMatching(/unavailable/i),
    });
    handler.dispose();
  });

  it('authorizes non-empty verification commands before appending control', async () => {
    const root = await tmpDir();
    const boardsDir = path.join(root, 'sdd-boards');
    const handler = new SddBoardWebSocketHandler(
      boardsDir,
      undefined,
      lifecyclePaths(root, boardsDir),
      { trustBoundary: trustBoundary('allow') },
    );

    await handler.handleMessage({
      type: 'sdd.board.set_task_verification',
      payload: { runId: 'r1', taskId: 't1', verificationCommand: 'pnpm test' },
    });

    expect(await readControl(boardsDir, 'r1')).toContain('pnpm test');
  });

  it.each([
    ['denied by the trust boundary', trustBoundary('deny'), 'pnpm test'],
    ['missing security dependencies', undefined, 'pnpm test'],
    ['a non-string command', trustBoundary('allow'), 42],
    ['an oversized command', trustBoundary('allow'), 'x'.repeat(8_193)],
  ])('does not append verification control when %s', async (_label, boundary, command) => {
    const root = await tmpDir();
    const boardsDir = path.join(root, 'sdd-boards');
    const handler = new SddBoardWebSocketHandler(
      boardsDir,
      undefined,
      lifecyclePaths(root, boardsDir),
      boundary ? { trustBoundary: boundary } : undefined,
    );

    await handler.handleMessage({
      type: 'sdd.board.set_task_verification',
      payload: { runId: 'r1', taskId: 't1', verificationCommand: command },
    });

    expect(await readControl(boardsDir, 'r1')).toBe('');
  });

  it.each([undefined, '', 'x'.repeat(8_192)])(
    'preserves valid verification-control values %#',
    async (verificationCommand) => {
      const root = await tmpDir();
      const boardsDir = path.join(root, 'sdd-boards');
      const handler = new SddBoardWebSocketHandler(
        boardsDir,
        undefined,
        lifecyclePaths(root, boardsDir),
        { trustBoundary: trustBoundary('allow') },
      );

      await handler.handleMessage({
        type: 'sdd.board.set_task_verification',
        payload: { runId: 'r1', taskId: 't1', verificationCommand },
      });

      expect(await readControl(boardsDir, 'r1')).not.toBe('');
    },
  );

  it('authorizes command-bearing split criteria before appending control', async () => {
    const root = await tmpDir();
    const boardsDir = path.join(root, 'sdd-boards');
    const handler = new SddBoardWebSocketHandler(
      boardsDir,
      undefined,
      lifecyclePaths(root, boardsDir),
      { trustBoundary: trustBoundary('allow') },
    );

    await handler.handleMessage({
      type: 'sdd.board.split_task',
      payload: {
        runId: 'r1',
        taskId: 't1',
        subtasks: [{ title: 'child', description: 'work', successCriterion: 'run: pnpm test' }],
      },
    });

    expect(await readControl(boardsDir, 'r1')).toContain('run: pnpm test');
  });

  it.each([
    ['denied by the trust boundary', trustBoundary('deny'), 'run: pnpm test'],
    ['missing security dependencies', undefined, '$ pnpm test'],
    ['a non-string criterion', trustBoundary('allow'), 42],
    ['an oversized command', trustBoundary('allow'), `run: ${'x'.repeat(8_193)}`],
  ])(
    'does not append split control when a verification command is %s',
    async (_label, boundary, criterion) => {
      const root = await tmpDir();
      const boardsDir = path.join(root, 'sdd-boards');
      const handler = new SddBoardWebSocketHandler(
        boardsDir,
        undefined,
        lifecyclePaths(root, boardsDir),
        boundary ? { trustBoundary: boundary } : undefined,
      );

      await handler.handleMessage({
        type: 'sdd.board.split_task',
        payload: {
          runId: 'r1',
          taskId: 't1',
          subtasks: [{ title: 'child', description: 'work', successCriterion: criterion }],
        },
      });

      expect(await readControl(boardsDir, 'r1')).toBe('');
    },
  );
});

describe('SddBoardWebSocketHandler — answering a task in review', () => {
  async function fixture(status: SddBoardSnapshot['status']) {
    const root = await tmpDir();
    const boardsDir = path.join(root, 'sdd-boards');
    const lifecycle = lifecyclePaths(root, boardsDir);
    const store = new TaskGraphStore({ baseDir: lifecycle.paths.projectTaskGraphs });
    const tracker = new TaskTracker({ store });
    const graph = await tracker.createGraph('spec', 'T');
    const task = tracker.addNode({
      title: 'A',
      description: 'A',
      type: 'feature',
      priority: 'medium',
      status: 'review',
    });
    await tracker.flushPersistence();
    await new SddBoardStore({ baseDir: boardsDir }).saveSnapshot(
      snapshot({ graphId: graph.id, status }),
    );
    const published: SddBoardSnapshot[] = [];
    const handler = new SddBoardWebSocketHandler(boardsDir, undefined, {
      ...lifecycle,
      publish: (s) => published.push(s),
      unreadReviewMs: 50,
    });
    const ws = fakeWs();
    handler.addClient(ws);
    const { sent } = ws as unknown as { sent: Array<{ type: string; payload: any }> };
    const results = () => sent.filter((m) => m.type === 'sdd.board.review_result');
    const send = (action: string, payload: Record<string, unknown> = {}) =>
      handler.handleMessage({
        type: `sdd.board.${action}`,
        payload: { runId: 'r1', taskId: task.id, ...payload },
      });
    const stored = async () => (await store.load(graph.id))?.nodes.get(task.id);
    return { boardsDir, handler, published, results, send, sent, stored, task };
  }

  it('changes the stored plan of an ended run and shows the new board', async () => {
    const f = await fixture('review');
    // Two windows at once: one decision counts, the other is told.
    await Promise.all([f.send('accept_task'), f.send('send_back_task', { note: 'x' })]);
    expect(f.results().map((m) => m.payload.ok)).toEqual([true, false]);
    expect((await f.stored())?.status).toBe('completed');
    expect(f.published.map((s) => s.status)).toEqual(['completed']);
    expect(f.sent.filter((m) => m.type === 'sdd.board.snapshot').at(-1)?.payload.status).toBe(
      'completed',
    );
    f.handler.dispose();
  });

  it('sends back with the note and says that a new run is needed', async () => {
    const f = await fixture('review');
    await f.send('send_back_task', { note: 'add tests' });
    expect(f.results()[0]?.payload).toMatchObject({ ok: true, needsRun: true });
    expect(await f.stored()).toMatchObject({
      status: 'pending',
      metadata: { reviewNote: 'add tests' },
    });
    f.handler.dispose();
  });

  it('leaves the plan of a live run to the run', async () => {
    const f = await fixture('running');
    await f.send('accept_task');
    expect(await readControl(f.boardsDir, 'r1')).toContain('"accept_task"');
    // The run reads its queue.
    expect(await new SddBoardStore({ baseDir: f.boardsDir }).drainControl('r1')).toHaveLength(1);
    await new Promise((resolve) => setTimeout(resolve, 200));
    expect((await f.stored())?.status).toBe('review');
    expect(f.published).toEqual([]);
    f.handler.dispose();
  });

  it('applies the answer itself when a crashed run left its board on "running"', async () => {
    const f = await fixture('running');
    await f.send('accept_task');
    await expect.poll(() => f.published.length, { timeout: 4_000 }).toBe(1);
    expect(f.published[0]?.status).toBe('completed');
    expect((await f.stored())?.status).toBe('completed');
    expect(await readControl(f.boardsDir, 'r1')).not.toContain('accept_task');
    f.handler.dispose();
  });

  it('refuses an unknown run and a missing task', async () => {
    const f = await fixture('review');
    await f.send('accept_task', { runId: 'other' });
    await f.send('accept_task', { taskId: undefined });
    expect(f.results().map((m) => m.payload.ok)).toEqual([false, false]);
    expect((await f.stored())?.status).toBe('review');
    f.handler.dispose();
  });
});
