import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  addTask,
  assignTask,
  createBoard,
  getBoard,
  updateTaskAssignment,
} from '@wrongstack/kanban/test-support';
import { expect, it } from 'vitest';
import type { WebSocket } from 'ws';
import { handleKanbanRoute } from '../src/server/kanban-routes.js';

it('locates real cards by exact card or run IDs without writing presence', async () => {
  const projectRoot = await mkdtemp(join(tmpdir(), 'wrongstack-campus-task-'));
  try {
    const active = await createBoard(projectRoot, { title: 'Release' });
    const other = await createBoard(projectRoot, { title: 'Migration', kind: 'session_mirror' });
    const wanted = (await addTask(projectRoot, active.id, {
      title: 'Review checkout changes',
      description: 'Verify the payment retries.',
      priority: 'high',
    }))!.task;
    const unrelated = (await addTask(projectRoot, other.id, { title: wanted.title }))!.task;
    await assignTask(projectRoot, active.id, wanted.id, { name: 'Ada' });
    await updateTaskAssignment(projectRoot, active.id, wanted.id, { runTaskId: 'live-run-42' });
    const before = await getBoard(projectRoot, active.id);

    const read = async (taskId: string, boardId?: string) => {
      const sent: { type: string; payload: unknown }[] = [];
      const ws = {
        readyState: 1,
        send: (frame: string) => sent.push(JSON.parse(frame)),
      } as unknown as WebSocket;
      const type = 'kanban.task.locate';
      expect(
        await handleKanbanRoute(
          ws,
          {
            type,
            payload: { taskId, boardId, requestId: 'campus-card' },
          },
          { projectRoot },
        ),
      ).toBe(true);
      expect(sent).toHaveLength(1);
      return sent[0]?.payload;
    };

    const located = {
      success: true,
      requestId: 'campus-card',
      data: {
        kind: 'found',
        boardTitle: 'Release',
        task: {
          title: wanted.title,
          description: wanted.description,
          status: wanted.status,
          priority: 'high',
          assignee: 'Ada',
          assignedAgent: 'Ada',
        },
      },
    };
    expect(await read(wanted.id)).toEqual(located);
    expect(await read('live-run-42')).toEqual(located);
    expect(await read(wanted.title)).toMatchObject({ data: { kind: 'missing' } });
    expect(await read(wanted.id, other.id)).toMatchObject({ data: { kind: 'missing' } });
    expect(await getBoard(projectRoot, active.id)).toEqual(before);

    await assignTask(projectRoot, other.id, unrelated.id, { name: 'Hopper' });
    await updateTaskAssignment(projectRoot, other.id, unrelated.id, { runTaskId: 'live-run-42' });
    expect(await read('live-run-42')).toMatchObject({ data: { kind: 'ambiguous' } });
    expect(await read('live-run-42', active.id)).toEqual(located);
  } finally {
    await rm(projectRoot, { recursive: true, force: true });
  }
});
