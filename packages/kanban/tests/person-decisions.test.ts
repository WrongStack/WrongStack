/**
 * A person's Done and a person's waiver outrank what workers and the
 * deterministic supervisor report afterwards. An agent's do not.
 */
import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  addCheckToTask,
  addGoalMetricToTask,
  addTask,
  assignTask,
  createBoard,
  finalizeTaskCompletion,
  getTask,
  heartbeatTaskAssignment,
  moveTask,
  reconcileKanbanBoard,
  recoverStaleTaskAssignments,
  updateGoalMetricOnTask,
  updateTask,
  updateTaskAssignment,
  upsertContractNode,
  verifyTaskCompletion,
} from '../src/manager.js';
import type { KanbanAgentRunStatus, KanbanEventContext } from '../src/types.js';
import { taskInputFingerprint } from '../src/verification/task-inputs.js';

const AGENT: KanbanEventContext = { sessionId: 's', actor: 'webui' };
const PERSON: KanbanEventContext = { sessionId: 's', actor: 'webui', origin: 'person' };
const LEASE = 'lease-1';

let root: string;
beforeEach(async () => {
  root = await fs.mkdtemp(path.join(os.tmpdir(), 'kanban-person-'));
});
afterEach(async () => {
  await fs.rm(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
});

async function runningCard() {
  const board = await createBoard(root, { title: 'Plain' }, AGENT);
  const { task } = (await addTask(root, board.id, { title: 'Work' }, AGENT))!;
  await assignTask(root, board.id, task.id, { agentId: 'worker', name: 'worker' }, AGENT);
  const past = new Date(Date.now() - 3_600_000).toISOString();
  await updateTaskAssignment(
    root,
    board.id,
    task.id,
    {
      status: 'running',
      leaseId: LEASE,
      claimedAt: past,
      heartbeatAt: past,
      leaseExpiresAt: past,
      lastResult: 'half way',
    },
    AGENT,
  );
  return { boardId: board.id, taskId: task.id };
}
const read = async (ids: { boardId: string; taskId: string }) =>
  (await getTask(root, ids.boardId, ids.taskId))!;
const done = (ids: { boardId: string; taskId: string }, context: KanbanEventContext) =>
  updateTask(root, ids.boardId, ids.taskId, { status: 'completed' }, context);

describe('a card a person marked done', () => {
  it('stays done through reconciliation and closes the assignment', async () => {
    const ids = await runningCard();
    await done(ids, PERSON);
    await reconcileKanbanBoard(root, ids.boardId, AGENT);
    const task = await read(ids);
    expect(task).toMatchObject({ status: 'completed', columnId: 'done', assignedAgent: 'worker' });
    expect(task.assignment).toMatchObject({ status: 'assigned', lastResult: 'half way' });
    expect(task.assignment?.leaseId).toBeUndefined();
    expect(task.assignment?.agentId).toBeUndefined();
  });

  it('counts a move to the Done column as well', async () => {
    const ids = await runningCard();
    await moveTask(root, ids.boardId, ids.taskId, 'done', undefined, PERSON);
    await reconcileKanbanBoard(root, ids.boardId, AGENT);
    expect((await read(ids)).status).toBe('completed');
  });

  it.each(['retry', 'release', 'fail'] as const)('is left alone by recovery (%s)', async (mode) => {
    const ids = await runningCard();
    await done(ids, PERSON);
    await recoverStaleTaskAssignments(root, ids.boardId, { mode }, AGENT);
    expect((await read(ids)).status).toBe('completed');
  });

  it.each([
    ['running', LEASE],
    ['running', undefined],
    ['completed', LEASE],
    ['completed', undefined],
    ['failed', undefined],
    ['queued', undefined],
  ] as [KanbanAgentRunStatus, string | undefined][])(
    'refuses a late %s report (lease %s)',
    async (status, expectedLeaseId) => {
      const ids = await runningCard();
      await done(ids, PERSON);
      const report = await updateTaskAssignment(
        root,
        ids.boardId,
        ids.taskId,
        { status },
        { ...AGENT, ...(expectedLeaseId ? { expectedLeaseId } : {}) },
      );
      expect(report).toBeNull();
      expect((await read(ids)).status).toBe('completed');
    },
  );

  it('tells the worker at its next heartbeat that the lease is over', async () => {
    const ids = await runningCard();
    await done(ids, PERSON);
    for (const input of [{ expectedLeaseId: LEASE }, {}]) {
      expect(await heartbeatTaskAssignment(root, ids.boardId, ids.taskId, input, AGENT)).toBeNull();
    }
  });

  it('is not sent back to review by the completion gate', async () => {
    const ids = await runningCard();
    await addCheckToTask(
      root,
      ids.boardId,
      ids.taskId,
      { description: 'proof', type: 'file_exists', notes: 'missing.txt' },
      AGENT,
    );
    await done(ids, PERSON);
    await finalizeTaskCompletion(root, ids.boardId, ids.taskId, {
      eventContext: AGENT,
      enforcement: 'strict',
    });
    expect((await read(ids)).status).toBe('completed');
  });

  it('can be reopened, and the mark does not come back with an agent Done', async () => {
    const ids = await runningCard();
    await done(ids, PERSON);
    await updateTask(root, ids.boardId, ids.taskId, { status: 'ready' }, PERSON);
    await reconcileKanbanBoard(root, ids.boardId, AGENT);
    expect((await read(ids)).status).toBe('ready');
    await updateTaskAssignment(root, ids.boardId, ids.taskId, { status: 'running' }, AGENT);
    await new Promise((resolve) => setTimeout(resolve, 5));
    await done(ids, AGENT);
    await reconcileKanbanBoard(root, ids.boardId, AGENT);
    expect((await read(ids)).status).toBe('in_progress');
  });

  it('is not assigned again by an agent', async () => {
    const ids = await runningCard();
    await done(ids, PERSON);
    const again = { agentId: 'next', status: 'queued' as const };
    await expect(assignTask(root, ids.boardId, ids.taskId, again, AGENT)).rejects.toThrow(
      'A person marked this task done',
    );
    expect((await read(ids)).status).toBe('completed');
  });

  it('loses the mark when it is reopened, so an old completion time cannot revive it', async () => {
    const ids = await runningCard();
    await done(ids, PERSON);
    expect((await read(ids)).doneByPersonAt).toBeDefined();
    await updateTask(root, ids.boardId, ids.taskId, { status: 'ready' }, PERSON);
    expect((await read(ids)).doneByPersonAt).toBeUndefined();
  });

  it('goes back to work when a person assigns it again', async () => {
    const ids = await runningCard();
    await done(ids, PERSON);
    await assignTask(root, ids.boardId, ids.taskId, { agentId: 'next', status: 'queued' }, PERSON);
    await reconcileKanbanBoard(root, ids.boardId, AGENT);
    expect((await read(ids)).status).toBe('ready');
  });
});

describe('a card an agent marked done', () => {
  it('still follows its running assignment', async () => {
    const ids = await runningCard();
    await done(ids, AGENT);
    await reconcileKanbanBoard(root, ids.boardId, AGENT);
    expect((await read(ids)).status).toBe('in_progress');
  });

  it('is not taken over by a person who only saves it', async () => {
    const ids = await runningCard();
    await done(ids, AGENT);
    await updateTask(
      root,
      ids.boardId,
      ids.taskId,
      { title: 'Work 2', status: 'completed' },
      PERSON,
    );
    await reconcileKanbanBoard(root, ids.boardId, AGENT);
    expect((await read(ids)).status).toBe('in_progress');
  });
});

describe('a waived metric', () => {
  async function metricCard() {
    const board = await createBoard(root, { title: 'Plain' }, AGENT);
    const { task } = (await addTask(root, board.id, { title: 'Fast' }, AGENT))!;
    await addCheckToTask(root, board.id, task.id, { description: 'metric', type: 'metric' }, AGENT);
    const updated = await addGoalMetricToTask(
      root,
      board.id,
      task.id,
      { name: 'errors', target: 5, current: 9, direction: 'at_most' },
      AGENT,
    );
    const metricId = updated!.tasks[0]!.goalMetrics![0]!.id;
    return { boardId: board.id, taskId: task.id, metricId };
  }
  type Ids = Awaited<ReturnType<typeof metricCard>>;
  const patch = (
    ids: Ids,
    input: Parameters<typeof updateGoalMetricOnTask>[4],
    context: KanbanEventContext,
  ) => updateGoalMetricOnTask(root, ids.boardId, ids.taskId, ids.metricId, input, context);
  const verify = async (ids: Ids) =>
    (await verifyTaskCompletion(root, ids.boardId, ids.taskId))!.report;

  it('passes the check when a person waived it, and says so', async () => {
    const ids = await metricCard();
    await patch(ids, { status: 'waived' }, PERSON);
    const report = await verify(ids);
    expect(report.verdict).toBe('passed');
    expect(report.checks[0]?.evidence).toMatchObject({
      metrics: [{ met: false, waived: true }],
      met: 0,
      missed: 0,
    });
  });

  it('does not pass when an agent waived it', async () => {
    const ids = await metricCard();
    await patch(ids, { status: 'waived' }, AGENT);
    expect((await verify(ids)).verdict).toBe('failed');
  });

  it.each([
    ['sets the status', { status: 'waived' }],
    ['changes the target', { target: 1 }],
    ['renames it', { name: 'latency' }],
  ] as const)('is withdrawn when an agent %s', async (_name, input) => {
    const ids = await metricCard();
    await patch(ids, { status: 'waived' }, PERSON);
    await patch(ids, input, AGENT);
    expect((await verify(ids)).verdict).toBe('failed');
  });

  it('is kept when an agent only reports a new value', async () => {
    const ids = await metricCard();
    await patch(ids, { status: 'waived' }, PERSON);
    await patch(ids, { current: 8 }, AGENT);
    expect((await verify(ids)).verdict).toBe('passed');
  });

  it('withdraws a passed report together with the waiver', async () => {
    const ids = await metricCard();
    await patch(ids, { status: 'waived' }, PERSON);
    await verify(ids);
    const passed = taskInputFingerprint(await read(ids));
    await patch(ids, { status: 'pending' }, AGENT);
    expect(taskInputFingerprint(await read(ids))).not.toBe(passed);
  });

  it('counts when a person adds the metric waived', async () => {
    const ids = await metricCard();
    await patch(ids, { status: 'waived' }, PERSON);
    const metric = { name: 'latency', status: 'waived' as const, target: 10, current: 9 };
    await addGoalMetricToTask(root, ids.boardId, ids.taskId, metric, PERSON);
    expect((await verify(ids)).verdict).toBe('passed');
    await addGoalMetricToTask(root, ids.boardId, ids.taskId, metric, AGENT);
    expect((await verify(ids)).verdict).toBe('failed');
  });

  it('is not adopted when a person only records a value', async () => {
    const ids = await metricCard();
    await patch(ids, { status: 'waived' }, AGENT);
    await patch(ids, { status: 'waived', current: 8 }, PERSON);
    expect((await verify(ids)).verdict).toBe('failed');
  });

  it('cannot be written through a task or a new card', async () => {
    const ids = await metricCard();
    const forged = {
      id: ids.metricId,
      name: 'errors',
      status: 'waived' as const,
      target: 5,
      current: 9,
      direction: 'at_most' as const,
      waivedBy: 'person' as const,
    };
    await updateTask(root, ids.boardId, ids.taskId, { goalMetrics: [forged] }, AGENT);
    expect((await verify(ids)).verdict).toBe('failed');
    const added = await addTask(
      root,
      ids.boardId,
      {
        title: 'Forged',
        goalMetrics: [forged],
        successCriteria: [{ id: 'c', description: 'm', type: 'metric', status: 'pending' }],
      },
      AGENT,
    );
    expect((await verify({ ...ids, taskId: added!.task.id })).verdict).toBe('failed');
  });

  it('survives a task edit that sends the same metric back', async () => {
    const ids = await metricCard();
    await patch(ids, { status: 'waived' }, PERSON);
    const { goalMetrics } = await read(ids);
    await updateTask(root, ids.boardId, ids.taskId, { goalMetrics: goalMetrics! }, AGENT);
    expect((await verify(ids)).verdict).toBe('passed');
  });
});

describe('a waived contract node', () => {
  const waiver = { actor: 'Lead', reason: 'Later', at: new Date().toISOString() };
  async function waivedNode() {
    const board = await createBoard(root, { title: 'Plain' }, AGENT);
    const { task } = (await addTask(root, board.id, { title: 'Work' }, AGENT))!;
    const input = { taskId: task.id, kind: 'guardrail' as const, title: 'Keep the old path' };
    const { node } = (await upsertContractNode(
      root,
      board.id,
      { ...input, state: 'waived', waiver },
      PERSON,
    ))!;
    const write = (patch: object, context: KanbanEventContext) =>
      upsertContractNode(root, board.id, { ...input, id: node.id, ...patch }, context);
    return { input, boardId: board.id, write };
  }

  it('can be waived only by a person', async () => {
    const { boardId, input } = await waivedNode();
    await expect(
      upsertContractNode(root, boardId, { ...input, state: 'waived', waiver }, AGENT),
    ).rejects.toThrow('Only a person can waive');
  });

  it.each([
    ['extends the waiver', { waiver: { ...waiver, expiresAt: '2099-01-01T00:00:00.000Z' } }],
    ['renames the node', { title: 'Something else' }],
    ['changes its kind', { kind: 'risk' }],
    ['lowers its enforcement', { enforcement: 'informational' }],
  ])('is not reused when an agent %s', async (_name, patch) => {
    const { write } = await waivedNode();
    await expect(write(patch, AGENT)).rejects.toThrow('Only a person can waive');
    expect((await write(patch, PERSON))?.node.state).toBe('waived');
  });

  it('lets an agent add a description or end the waiver', async () => {
    const { write } = await waivedNode();
    expect((await write({ description: 'See ADR 12' }, AGENT))?.node.state).toBe('waived');
    expect((await write({ state: 'active' }, AGENT))?.node.state).toBe('active');
  });
});
