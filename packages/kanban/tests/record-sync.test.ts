import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { RecordOp, RecordRequest } from '@wrongstack/persistence';
import { SqliteKanbanStorage } from '../src/server/sqlite-storage.js';
import { normalizeBoard } from '../src/storage.js';
import type { KanbanBoard } from '../src/types.js';

const projectId = 'proj_01JAAAAAAAAAAAAAAAAAAAAAAA';
let root: string;
let pathA: string;
let pathB: string;
let a: SqliteKanbanStorage;
let b: SqliteKanbanStorage;

const device = (
  replicaId: string,
  deviceRoot: string,
): Omit<RecordRequest, 'incoming' | 'initialize' | 'resolution'> => ({
  scope: 'a'.repeat(64),
  projectId,
  replicaId,
  root: deviceRoot,
});
const own = () => device('a'.repeat(32), pathA);
const peer = () => device('b'.repeat(32), pathB);

const now = () => new Date().toISOString();

const deliveryBoard = (): KanbanBoard =>
  normalizeBoard({
    id: 'board-1',
    title: 'Delivery',
    kind: 'project',
    columns: [
      { id: 'c1', title: 'Todo', order: 0 },
      { id: 'c2', title: 'Done', order: 1 },
      { id: 'c3', title: 'Blocked', order: 2 },
    ],
    tasks: [
      {
        id: 'task-1',
        title: 'First',
        columnId: 'c1',
        status: 'pending',
        priority: 'medium',
        order: 0,
        createdAt: now(),
        updatedAt: now(),
      },
    ],
    createdAt: now(),
    updatedAt: now(),
    version: 1,
  });

const taskPortable = (overrides: Record<string, unknown> = {}) => ({
  title: 'First',
  columnId: 'c1',
  status: 'pending',
  priority: 'medium',
  dependsOn: [] as string[],
  notes: [] as unknown[],
  ...overrides,
});

beforeEach(async () => {
  root = await fs.mkdtemp(path.join(os.tmpdir(), 'kanban-records-'));
  pathA = path.join(root, 'a');
  pathB = path.join(root, 'b');
  a = await SqliteKanbanStorage.open(pathA);
  b = await SqliteKanbanStorage.open(pathB);
});

afterEach(() => {
  a.close();
  b.close();
  return fs.rm(root, { recursive: true, force: true });
});

/** Enroll both devices, create the board on A and replicate it to B. */
async function replicate(): Promise<RecordOp[]> {
  // Enrollment must precede the first board write, or nothing is captured.
  await a.syncRecords({ ...own(), incoming: [], initialize: true });
  await a.writeBoard(deliveryBoard());
  const first = await a.syncRecords({ ...own(), incoming: [] });
  await b.syncRecords({ ...peer(), incoming: first.outgoing, initialize: true });
  return first.outgoing;
}

describe('Kanban record sync (ADR-61e8d248 acceptance)', () => {
  it('enrolls, replicates a board with tasks and redelivers idempotently', async () => {
    const outgoing = await replicate();
    expect(await b.listBoardIds()).toEqual(['board-1']);
    const copied = await b.readBoard('board-1');
    expect(copied?.title).toBe('Delivery');
    expect(copied?.tasks.map((task) => task.title)).toEqual(['First']);
    // Local ordinals: the sync never transports order numbers.
    expect(copied?.tasks[0]?.order).toBe(0);
    const again = await b.syncRecords({ ...peer(), incoming: outgoing });
    expect(again.waiting).toBe(0);
    expect((await b.readBoard('board-1'))?.tasks).toHaveLength(1);
  });

  it('merges independent title and priority edits on both devices', async () => {
    await replicate();
    const baseA = (await a.readBoard('board-1'))!;
    await a.writeBoard({
      ...baseA,
      tasks: baseA.tasks.map((task) => ({ ...task, title: 'Renamed on a', updatedAt: now() })),
    });
    const baseB = (await b.readBoard('board-1'))!;
    await b.writeBoard({
      ...baseB,
      tasks: baseB.tasks.map((task) => ({ ...task, priority: 'high', updatedAt: now() })),
    });
    const outA = await a.syncRecords({ ...own(), incoming: [] });
    const resB = await b.syncRecords({ ...peer(), incoming: outA.outgoing });
    expect(resB.conflicts).toBe(0);
    const mergedB = await b.readBoard('board-1');
    expect(mergedB?.tasks[0]?.title).toBe('Renamed on a');
    expect(mergedB?.tasks[0]?.priority).toBe('high');
    const resA = await a.syncRecords({ ...own(), incoming: resB.outgoing });
    expect(resA.conflicts).toBe(0);
    expect((await a.readBoard('board-1'))?.tasks[0]?.priority).toBe('high');
  });

  it('reports the same conflict set for concurrent column moves and converges after resolution', async () => {
    await replicate();
    const baseA = (await a.readBoard('board-1'))!;
    await a.writeBoard({
      ...baseA,
      tasks: baseA.tasks.map((task) => ({ ...task, columnId: 'c2', updatedAt: now() })),
    });
    const baseB = (await b.readBoard('board-1'))!;
    await b.writeBoard({
      ...baseB,
      tasks: baseB.tasks.map((task) => ({ ...task, columnId: 'c3', updatedAt: now() })),
    });
    const outA = await a.syncRecords({ ...own(), incoming: [] });
    const resB = await b.syncRecords({ ...peer(), incoming: outA.outgoing });
    expect(resB.conflicts).toBe(1);
    const resA = await a.syncRecords({ ...own(), incoming: resB.outgoing });
    expect(resA.conflicts).toBe(1);
    // ADR acceptance: the same conflict set forms on both devices.
    expect([...resA.resolutions[0]!.heads].sort()).toEqual([...resB.resolutions[0]!.heads].sort());
    const settled = await a.syncRecords({
      ...own(),
      incoming: [],
      resolution: {
        entityId: 'board-1::task-1',
        heads: resA.resolutions[0]!.heads,
        value: taskPortable({ columnId: 'c2' }),
      },
    });
    expect(settled.conflicts).toBe(0);
    await b.syncRecords({ ...peer(), incoming: settled.outgoing });
    expect((await b.readBoard('board-1'))?.tasks[0]?.columnId).toBe('c2');
    expect((await a.readBoard('board-1'))?.tasks[0]?.columnId).toBe('c2');
  });

  it('merges note additions from both devices by unique id', async () => {
    await replicate();
    const baseA = (await a.readBoard('board-1'))!;
    await a.writeBoard({
      ...baseA,
      tasks: baseA.tasks.map((task) => ({
        ...task,
        notes: [{ id: 'n1', author: 'a', content: 'from a', createdAt: now() }],
        updatedAt: now(),
      })),
    });
    const baseB = (await b.readBoard('board-1'))!;
    await b.writeBoard({
      ...baseB,
      tasks: baseB.tasks.map((task) => ({
        ...task,
        notes: [{ id: 'n2', author: 'b', content: 'from b', createdAt: now() }],
        updatedAt: now(),
      })),
    });
    const outA = await a.syncRecords({ ...own(), incoming: [] });
    const resB = await b.syncRecords({ ...peer(), incoming: outA.outgoing });
    expect(resB.conflicts).toBe(0);
    expect(
      (await b.readBoard('board-1'))?.tasks[0]?.notes?.map((note) => note.id).sort(),
    ).toEqual(['n1', 'n2']);
    const resA = await a.syncRecords({ ...own(), incoming: resB.outgoing });
    expect(resA.conflicts).toBe(0);
    expect(
      (await a.readBoard('board-1'))?.tasks[0]?.notes?.map((note) => note.id).sort(),
    ).toEqual(['n1', 'n2']);
  });

  it('propagates a board deletion as tombstones', async () => {
    await replicate();
    await a.deleteBoard('board-1');
    const outA = await a.syncRecords({ ...own(), incoming: [] });
    await b.syncRecords({ ...peer(), incoming: outA.outgoing });
    expect(await b.listBoardIds()).toEqual([]);
    expect(await a.listBoardIds()).toEqual([]);
  });

  it('rejects a request whose root does not match the owning store', async () => {
    await expect(
      a.syncRecords({ ...device('a'.repeat(32), 'D:\\other-root'), incoming: [], initialize: true }),
    ).rejects.toThrow(/Invalid record sync request/);
  });
});
