import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { removeProjectFixtureDirectory } from './helpers/remove-fixture-directory.js';
import { addTask, createBoard, reserveKanbanDispatch } from './helpers/session-manager.js';

let tmpDir: string;
beforeEach(async () => {
  tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'kanban-column-'));
});
afterEach(async () => {
  await removeProjectFixtureDirectory(tmpDir, { maxRetries: 5, retryDelay: 25 });
});

// Default board columns: backlog, todo, in-progress, review, done.
describe('reserveKanbanDispatch columnId', () => {
  it('claims only ready tasks in the requested column', async () => {
    const board = await createBoard(tmpDir, { title: 'Queues' });
    await addTask(tmpDir, board.id, {
      title: 'Other',
      description: 'x',
      status: 'ready',
      columnId: 'todo',
      priority: 'critical',
    });
    await addTask(tmpDir, board.id, {
      title: 'Queued',
      description: 'y',
      status: 'ready',
      columnId: 'backlog',
    });

    const first = await reserveKanbanDispatch(tmpDir, { boardId: board.id, columnId: 'backlog' });
    expect(first?.task.title).toBe('Queued');
    // The only ready task left is in another column: this queue is empty.
    expect(
      await reserveKanbanDispatch(tmpDir, { boardId: board.id, columnId: 'backlog' }),
    ).toBeNull();
    // Without the filter the other column's task is still claimable.
    expect((await reserveKanbanDispatch(tmpDir, { boardId: board.id }))?.task.title).toBe('Other');
  });

  it('refuses a pinned task that sits in another column', async () => {
    const board = await createBoard(tmpDir, { title: 'Pinned' });
    const added = await addTask(tmpDir, board.id, {
      title: 'T',
      description: 'z',
      status: 'ready',
      columnId: 'todo',
    });
    const taskId = added?.task.id as string;
    expect(
      await reserveKanbanDispatch(tmpDir, { boardId: board.id, taskId, columnId: 'backlog' }),
    ).toBeNull();
    expect(
      (await reserveKanbanDispatch(tmpDir, { boardId: board.id, taskId, columnId: 'todo' }))?.task
        .id,
    ).toBe(taskId);
  });
});
