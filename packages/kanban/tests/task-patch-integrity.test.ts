import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  assignTask,
  createManagedLifecyclePolicy,
  getBoard,
  getKanbanOrchestrationSnapshot,
  getKanbanQueueHealth,
  recoverStaleTaskAssignments,
  transitionTask,
  updateTaskAssignment,
} from '../src/index.js';
import {
  addTask,
  createBoard,
  mergeTasks,
  moveTask,
  updateTask,
} from './helpers/session-manager.js';

let root: string;

beforeEach(async () => {
  root = await fs.mkdtemp(path.join(os.tmpdir(), 'wstack-kanban-patch-'));
});

afterEach(async () => {
  await fs.rm(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
});

async function task(boardId: string, taskId: string) {
  return (await getBoard(root, boardId))?.tasks.find((entry) => entry.id === taskId);
}

describe('moving a card within its column', () => {
  it('keeps the status of a managed card', async () => {
    const board = await createBoard(root, {
      title: 'Managed',
      lifecycle: createManagedLifecyclePolicy(),
    });
    const card = await addTask(root, board.id, {
      title: 'Card',
      description: 'Work',
      assignee: 'me',
      successCriteria: [{ id: 'c1', description: 'works', type: 'manual', status: 'pending' }],
    });
    const id = card!.task.id;
    await transitionTask(root, board.id, id, {
      to: 'todo',
      actor: 'me',
      sessionId: 's1',
      comment: 'ready',
    });

    await moveTask(root, board.id, id, 'todo', 0);
    expect((await task(board.id, id))?.status).toBe('ready');
  });

  it('keeps a blocked card blocked', async () => {
    const board = await createBoard(root, { title: 'Plain' });
    const card = await addTask(root, board.id, { title: 'Card' });
    const id = card!.task.id;
    await updateTask(root, board.id, id, { status: 'blocked' });
    const columnId = (await task(board.id, id))!.columnId;

    await moveTask(root, board.id, id, columnId, 0);
    expect((await task(board.id, id))?.status).toBe('blocked');
  });

  it('does not bring an archived card back', async () => {
    const board = await createBoard(root, {
      title: 'Managed',
      lifecycle: createManagedLifecyclePolicy(),
    });
    const first = await addTask(root, board.id, { title: 'One', description: 'Work' });
    const second = await addTask(root, board.id, { title: 'Two', description: 'Work' });
    const id = first!.task.id;
    await mergeTasks(root, board.id, {
      taskIds: [id, second!.task.id],
      title: 'Both',
      description: 'Work',
      closeSourceTasks: true,
    });
    expect((await task(board.id, id))?.status).toBe('archived');

    await moveTask(root, board.id, id, 'backlog', 0);
    expect((await task(board.id, id))?.status).toBe('archived');
  });
});

describe('saving a card with the status it already has', () => {
  it.each(['managed', 'plain'])('leaves it in its column on a %s board', async (mode) => {
    const board = await createBoard(root, {
      title: 'Board',
      ...(mode === 'managed' ? { lifecycle: createManagedLifecyclePolicy() } : {}),
    });
    const card = await addTask(root, board.id, {
      title: 'Card',
      description: 'Work',
      columnId: 'backlog',
    });
    const id = card!.task.id;
    expect(card!.task).toMatchObject({ columnId: 'backlog', status: 'pending' });

    await updateTask(root, board.id, id, { title: 'Renamed', status: 'pending' });
    expect(await task(board.id, id)).toMatchObject({ title: 'Renamed', columnId: 'backlog' });
  });
});

describe('recovering stale assignments', () => {
  const session = { sessionId: 's1' };
  const later = () => new Date(Date.now() + 3_600_000).toISOString();
  const running = () => ({
    agentId: 'worker',
    status: 'running' as const,
    leaseId: 'lease',
    claimedAt: new Date().toISOString(),
    heartbeatAt: new Date().toISOString(),
    leaseExpiresAt: new Date(Date.now() + 60_000).toISOString(),
  });

  it.each(['retry', 'release', 'fail'] as const)(
    'leaves an accepted managed card alone (%s)',
    async (mode) => {
      const board = await createBoard(root, {
        title: 'Managed',
        lifecycle: createManagedLifecyclePolicy(),
      });
      const card = await addTask(root, board.id, {
        title: 'Card',
        description: 'Work',
        assignee: 'me',
        successCriteria: [{ id: 'c1', description: 'works', type: 'manual', status: 'pending' }],
      });
      const id = card!.task.id;
      const step = { actor: 'me', sessionId: 's1', comment: 'next', action: 'accepted' };
      await transitionTask(root, board.id, id, { ...step, to: 'todo' });
      await assignTask(root, board.id, id, running(), session);
      await transitionTask(root, board.id, id, { ...step, to: 'running' });
      // A worker may report its result while its assignment still says running.
      await updateTaskAssignment(root, board.id, id, { lastResult: 'built' }, session);
      await transitionTask(root, board.id, id, { ...step, to: 'review' });
      await transitionTask(root, board.id, id, {
        ...step,
        to: 'done',
        tickChecks: [{ checkId: 'c1', checkStatus: 'passed' }],
      });
      const accepted = await task(board.id, id);
      expect(accepted?.completedAt).toBeDefined();

      const now = later();
      const health = await getKanbanQueueHealth(root, { boardId: board.id, now });
      expect(health.staleAssignments.count).toBe(0);
      expect(health.counts).toMatchObject({ running: 0, completed: 1 });
      const snapshot = await getKanbanOrchestrationSnapshot(root, { boardId: board.id });
      expect(snapshot.running).toEqual([]);
      expect(snapshot.completed).toHaveLength(1);
      expect(await recoverStaleTaskAssignments(root, board.id, { mode, now }, session)).toBeNull();
      expect(await task(board.id, id)).toEqual(accepted);
    },
  );

  it('does not bring an archived card back', async () => {
    const board = await createBoard(root, { title: 'Plain' });
    const id = (await addTask(root, board.id, { title: 'Card' }))!.task.id;
    await assignTask(root, board.id, id, running(), session);
    await updateTask(root, board.id, id, { status: 'archived' });

    await recoverStaleTaskAssignments(root, board.id, { mode: 'retry', now: later() }, session);
    expect((await task(board.id, id))?.status).toBe('archived');
  });
});

describe('child tasks', () => {
  it('refuses a card as its own child or as a child of its descendant', async () => {
    const board = await createBoard(root, { title: 'Plain' });
    const parent = (await addTask(root, board.id, { title: 'Parent' }))!.task.id;
    const child = (await addTask(root, board.id, { title: 'Child' }))!.task.id;

    await expect(
      updateTask(root, board.id, parent, { childTaskIds: [parent], atomic: true }),
    ).rejects.toThrow('own child');
    await updateTask(root, board.id, parent, { childTaskIds: [child], atomic: true });
    await expect(
      updateTask(root, board.id, child, { childTaskIds: [parent], atomic: true }),
    ).rejects.toThrow('cycle');
    expect((await task(board.id, child))?.childTaskIds).toBeUndefined();
  });

  it('refuses a cycle in new cards too', async () => {
    const board = await createBoard(root, { title: 'Plain' });
    await expect(
      addTask(root, board.id, { id: 'x', title: 'X', childTaskIds: ['x'] }),
    ).rejects.toThrow('own child');
    await expect(
      createBoard(root, {
        title: 'Two',
        tasks: [
          { id: 'p', title: 'P', childTaskIds: ['q'] },
          { id: 'q', title: 'Q', childTaskIds: ['p'] },
        ],
      }),
    ).rejects.toThrow('cycle');
  });
});
