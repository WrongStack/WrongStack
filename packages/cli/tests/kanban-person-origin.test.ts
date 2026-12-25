/**
 * `/kanban` is typed by a person: its Done and its waiver outrank an agent's.
 * The same writes through the kanban tool never do, whatever the input says.
 */
import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import type { Context } from '@wrongstack/core/agent';
import {
  addGoalMetricToTask,
  addTask,
  assignTask,
  createBoard,
  getTask,
  reconcileKanbanBoard,
  updateTaskAssignment,
} from '@wrongstack/kanban';
import { kanbanTool } from '@wrongstack/tools/kanban';
import { afterEach, beforeEach, expect, it } from 'vitest';
import type { SlashCommandContext } from '../src/slash-commands/command-context.js';
import { buildKanbanCommand } from '../src/slash-commands/kanban.js';

const SESSION = '2026-08-26/sess_01TESTKANBANPERSON000000';
const CONTEXT = { sessionId: SESSION };
let root: string;
let boardId: string;
let taskId: string;
let metricId: string;

beforeEach(async () => {
  root = await fs.mkdtemp(path.join(os.tmpdir(), 'kanban-origin-'));
  boardId = (await createBoard(root, { title: 'Plain' }, CONTEXT)).id;
  taskId = (await addTask(root, boardId, { title: 'Work' }, CONTEXT))!.task.id;
  const metric = { name: 'errors', target: 5, current: 9 };
  const board = await addGoalMetricToTask(root, boardId, taskId, metric, CONTEXT);
  metricId = board!.tasks[0]!.goalMetrics![0]!.id;
  await assignTask(root, boardId, taskId, { agentId: 'worker' }, CONTEXT);
  await updateTaskAssignment(root, boardId, taskId, { status: 'running', leaseId: 'l' }, CONTEXT);
});
afterEach(() => fs.rm(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 }));

const read = async () => (await getTask(root, boardId, taskId))!;
const slash = (args: string) =>
  buildKanbanCommand({
    projectRoot: root,
    onPanelOpen: { current: null },
    context: { eventSessionId: () => SESSION },
  } as unknown as SlashCommandContext).run!(args);
const tool = (input: Record<string, unknown>) =>
  kanbanTool.execute(
    { boardId, taskId, origin: 'person', actor: 'cli-operator', ...input } as never,
    {
      projectRoot: root,
      cwd: root,
      agentId: 'cli-operator',
      meta: {},
      eventSessionId: () => SESSION,
    } as unknown as Context,
    { signal: AbortSignal.timeout(30_000) } as never,
  );

it('/kanban marks a Done and a waiver as a person’s', async () => {
  await slash(`task metric set ${boardId} ${taskId} ${metricId} 9 waived`);
  await slash(`task done ${boardId} ${taskId}`);
  await reconcileKanbanBoard(root, boardId, CONTEXT);
  const task = await read();
  expect(task.status).toBe('completed');
  expect(task.goalMetrics?.[0]).toMatchObject({ status: 'waived', waivedBy: 'person' });
  await expect(tool({ action: 'heartbeat_assignment', expectedLeaseId: 'l' })).rejects.toThrow(
    'a person marked this task done',
  );
});

it('the kanban tool cannot, even when its input claims it', async () => {
  await tool({
    action: 'update_goal_metric',
    metricId,
    metricStatus: 'waived',
    waivedBy: 'person',
  });
  await tool({ action: 'update_task', status: 'completed' });
  await reconcileKanbanBoard(root, boardId, CONTEXT);
  const task = await read();
  expect(task.status).toBe('in_progress');
  expect(task.goalMetrics?.[0]?.status).toBe('waived');
  expect(task.goalMetrics?.[0]?.waivedBy).toBeUndefined();
});

it.each([
  ['documented', (verb: string) => `${verb} ${boardId}`],
  ['board first', (verb: string) => `${boardId} ${verb}`],
])('metric and check take the %s order', async (_name, order) => {
  await slash(`task metric ${order('add')} ${taskId} latency 5`);
  await slash(`task check ${order('add')} ${taskId} it builds`);
  const task = await read();
  expect(task.goalMetrics?.map((metric) => metric.name)).toEqual(['errors', 'latency']);
  expect(task.successCriteria?.map((check) => check.description)).toEqual(['it builds']);
});
