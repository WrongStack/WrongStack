/** The three WebUI routes a person's Done or waiver goes through say so in code. */
import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import {
  addGoalMetricToTask,
  addTask,
  assignTask,
  createBoard,
  getTask,
  reconcileKanbanBoard,
  updateTaskAssignment,
} from '@wrongstack/kanban';
import { afterEach, beforeEach, expect, it } from 'vitest';
import type { WebSocket } from 'ws';
import { handleKanbanRoute } from '../src/server/kanban-routes.js';

const CONTEXT = { sessionId: 'sess-person-origin' };
let root: string;
let boardId: string;
let taskId: string;

beforeEach(async () => {
  root = await fs.mkdtemp(path.join(os.tmpdir(), 'webui-kanban-origin-'));
  boardId = (await createBoard(root, { title: 'Plain' }, CONTEXT)).id;
  taskId = (await addTask(root, boardId, { title: 'Work' }, CONTEXT))!.task.id;
  await assignTask(root, boardId, taskId, { agentId: 'worker' }, CONTEXT);
  await updateTaskAssignment(root, boardId, taskId, { status: 'running', leaseId: 'l' }, CONTEXT);
});
afterEach(() => fs.rm(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 }));

async function send(type: string, payload: Record<string, unknown>): Promise<void> {
  const sent: { payload: { success?: boolean; error?: string } }[] = [];
  const ws = { readyState: 1, send: (raw: string) => sent.push(JSON.parse(raw)) };
  await handleKanbanRoute(
    ws as unknown as WebSocket,
    { type, payload: { boardId, taskId, ...payload } } as never,
    { projectRoot: root, broadcast: () => {}, requestSessionId: CONTEXT.sessionId } as never,
  );
  expect(sent[0]?.payload.error).toBeUndefined();
}

it.each([
  ['kanban.task.update', { status: 'completed' }],
  ['kanban.task.move', { columnId: 'done' }],
])('%s keeps a person’s Done', async (type, payload) => {
  await send(type, payload);
  await reconcileKanbanBoard(root, boardId, CONTEXT);
  expect((await getTask(root, boardId, taskId))?.status).toBe('completed');
});

it('kanban.task.metric.update records a person’s waiver', async () => {
  const board = await addGoalMetricToTask(root, boardId, taskId, { name: 'errors' }, CONTEXT);
  const metricId = board!.tasks[0]!.goalMetrics![0]!.id;
  await send('kanban.task.metric.update', { metricId, status: 'waived' });
  expect((await getTask(root, boardId, taskId))?.goalMetrics?.[0]?.waivedBy).toBe('person');
});
