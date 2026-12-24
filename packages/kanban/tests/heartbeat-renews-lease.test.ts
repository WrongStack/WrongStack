import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, beforeEach, expect, it } from 'vitest';
import {
  addTask,
  assignTask,
  createBoard,
  heartbeatTaskAssignment,
  recoverStaleTaskAssignments,
  updateTaskAssignment,
} from './helpers/session-manager.js';

let tmpDir: string;

beforeEach(async () => {
  tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'kanban-renew-'));
});

afterEach(async () => {
  await fs.rm(tmpDir, { recursive: true, force: true }).catch(() => undefined);
});

async function runningTask(lease: Record<string, string>) {
  const board = await createBoard(tmpDir, { title: 'Board' });
  const task = await addTask(tmpDir, board.id, { title: 'Task' });
  await assignTask(tmpDir, board.id, task!.task.id, { agentId: 'worker' });
  await updateTaskAssignment(tmpDir, board.id, task!.task.id, {
    status: 'running',
    leaseId: 'lease-1',
    ...lease,
  });
  return { boardId: board.id, taskId: task!.task.id };
}

const FIFTEEN_MINUTES = {
  claimedAt: '2026-07-11T12:00:00.000Z',
  heartbeatAt: '2026-07-11T12:00:00.000Z',
  leaseExpiresAt: '2026-07-11T12:15:00.000Z',
};

// "Heartbeat or lose the lease": a heartbeat that named no new expiry moved
// only `heartbeatAt`, so the live worker was still recovered when the first
// lease ran out.
it('renews the lease for its own length when a heartbeat names no expiry', async () => {
  const { boardId, taskId } = await runningTask(FIFTEEN_MINUTES);

  for (const heartbeatAt of ['2026-07-11T12:14:00.000Z', '2026-07-11T12:28:00.000Z']) {
    await heartbeatTaskAssignment(tmpDir, boardId, taskId, {
      heartbeatAt,
      expectedLeaseId: 'lease-1',
    });
  }

  expect(
    await recoverStaleTaskAssignments(tmpDir, boardId, { now: '2026-07-11T12:42:00.000Z' }),
  ).toBeNull();
  const stale = await recoverStaleTaskAssignments(tmpDir, boardId, {
    now: '2026-07-11T12:43:00.000Z',
  });
  expect(stale?.tasks.map((task) => task.id)).toEqual([taskId]);
});

it('never shortens a lease and keeps an expiry the caller names', async () => {
  const { boardId, taskId } = await runningTask(FIFTEEN_MINUTES);

  const late = await heartbeatTaskAssignment(tmpDir, boardId, taskId, {
    heartbeatAt: '2026-07-11T11:50:00.000Z',
  });
  expect(late?.tasks[0]?.assignment?.leaseExpiresAt).toBe('2026-07-11T12:15:00.000Z');

  const named = await heartbeatTaskAssignment(tmpDir, boardId, taskId, {
    leaseExpiresAt: '2026-07-11T12:05:00.000Z',
  });
  expect(named?.tasks[0]?.assignment?.leaseExpiresAt).toBe('2026-07-11T12:05:00.000Z');
});

it('gives no expiry to an assignment that never had one', async () => {
  const { boardId, taskId } = await runningTask({});
  const board = await heartbeatTaskAssignment(tmpDir, boardId, taskId, {});
  expect(board?.tasks[0]?.assignment?.heartbeatAt).toBeTruthy();
  expect(board?.tasks[0]?.assignment?.leaseExpiresAt).toBeUndefined();
});
