import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import type { RecordOp, RecordRequest } from '@wrongstack/persistence';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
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

  it("drops a person's Done when a peer reopens the card", async () => {
    await replicate();
    const at = now();
    const done = (await b.readBoard('board-1'))!;
    await b.writeBoard({
      ...done,
      tasks: done.tasks.map((task) => ({
        ...task,
        status: 'completed' as const,
        columnId: 'c2',
        completedAt: at,
        doneByPersonAt: at,
      })),
      revision: (done.revision ?? 0) + 1,
    });
    const sent = await b.syncRecords({ ...peer(), incoming: [] });
    await a.syncRecords({ ...own(), incoming: sent.outgoing });
    const reopened = (await a.readBoard('board-1'))!;
    expect(reopened.tasks[0]?.status).toBe('completed');
    await a.writeBoard({
      ...reopened,
      tasks: reopened.tasks.map((task) => ({ ...task, status: 'ready' as const, columnId: 'c1' })),
      revision: (reopened.revision ?? 0) + 1,
    });
    const back = await a.syncRecords({ ...own(), incoming: [] });
    await b.syncRecords({ ...peer(), incoming: back.outgoing });
    const task = (await b.readBoard('board-1'))?.tasks[0];
    expect(task?.status).toBe('ready');
    expect(task?.doneByPersonAt).toBeUndefined();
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
    expect((await b.readBoard('board-1'))?.tasks[0]?.notes?.map((note) => note.id).sort()).toEqual([
      'n1',
      'n2',
    ]);
    const resA = await a.syncRecords({ ...own(), incoming: resB.outgoing });
    expect(resA.conflicts).toBe(0);
    expect((await a.readBoard('board-1'))?.tasks[0]?.notes?.map((note) => note.id).sort()).toEqual([
      'n1',
      'n2',
    ]);
  });

  it('keeps local-only board policy when a peer edits the board scaffolding', async () => {
    await replicate();
    const boundary: KanbanBoard['boundary'] = {
      enabled: true,
      enforcement: 'block',
      shellAccess: 'block',
      allow: [],
      deny: [{ kind: 'directory', path: 'secrets', access: 'read_write' }],
    };
    await b.mutateBoard('board-1', (board) => {
      board.boundary = boundary;
      board.completionGate = { enforcement: 'strict' };
      board.retention = { mode: 'keep' };
      board.tags = ['local'];
      board.columns[0]!.wipLimit = 5;
      board.columns[0]!.color = '#2563eb';
    });
    await a.mutateBoard('board-1', (board) => {
      board.title = 'Renamed on a';
      board.columns[0]!.title = 'Backlog';
      board.columns.push({ id: 'c4', title: 'Review', order: 3 });
    });
    const outA = await a.syncRecords({ ...own(), incoming: [] });
    const resB = await b.syncRecords({ ...peer(), incoming: outA.outgoing });

    const board = (await b.readBoard('board-1'))!;
    expect(board.title).toBe('Renamed on a');
    expect(board.columns.map((column) => column.title)).toEqual([
      'Backlog',
      'Done',
      'Blocked',
      'Review',
    ]);
    expect(board.boundary).toEqual(boundary);
    expect(board.completionGate).toEqual({ enforcement: 'strict' });
    expect(board.retention).toEqual({ mode: 'keep' });
    expect(board.tags).toEqual(['local']);
    expect(board.columns[0]).toMatchObject({ wipLimit: 5, color: '#2563eb' });
    expect(board.columns[3]).toEqual({ id: 'c4', title: 'Review', order: 3 });
    expect(board.tasks.map((task) => task.id)).toEqual(['task-1']);
    // Local policy stays local: nothing about it is published back.
    expect(resB.outgoing).toEqual([]);
  });

  it('clears board and column descriptions a peer removed', async () => {
    await replicate();
    await a.mutateBoard('board-1', (board) => {
      board.description = 'Temporary';
      board.columns[0]!.description = 'Temporary column';
    });
    const added = await a.syncRecords({ ...own(), incoming: [] });
    await b.syncRecords({ ...peer(), incoming: added.outgoing });
    expect((await b.readBoard('board-1'))?.description).toBe('Temporary');
    expect((await b.readBoard('board-1'))?.columns[0]?.description).toBe('Temporary column');

    await a.syncRecords({ ...own(), incoming: added.outgoing });
    await a.mutateBoard('board-1', (board) => {
      delete board.description;
      delete board.columns[0]!.description;
    });
    const removed = await a.syncRecords({ ...own(), incoming: [] });
    await b.syncRecords({ ...peer(), incoming: removed.outgoing });
    const board = (await b.readBoard('board-1'))!;
    expect(board).not.toHaveProperty('description');
    expect(board.columns[0]).not.toHaveProperty('description');
  });

  it('clears a card description and type a peer removed (F3705)', async () => {
    await replicate();
    await a.mutateBoard('board-1', (board) => {
      board.tasks[0]!.description = 'Temporary';
      board.tasks[0]!.type = 'bugfix';
    });
    const added = await a.syncRecords({ ...own(), incoming: [] });
    await b.syncRecords({ ...peer(), incoming: added.outgoing });
    expect((await b.readBoard('board-1'))?.tasks[0]).toMatchObject({
      description: 'Temporary',
      type: 'bugfix',
    });

    await a.mutateBoard('board-1', (board) => {
      delete board.tasks[0]!.description;
      delete board.tasks[0]!.type;
    });
    const removed = await a.syncRecords({ ...own(), incoming: [] });
    await b.syncRecords({ ...peer(), incoming: removed.outgoing });
    const task = (await b.readBoard('board-1'))!.tasks[0]!;
    expect(task.description).toBeUndefined();
    expect(task.type).toBeUndefined();
  });

  it("keeps a note's author and date when a peer edits the card (F3706)", async () => {
    await replicate();
    const createdAt = '2026-02-02T00:00:00.000Z';
    await b.mutateBoard('board-1', (board) => {
      board.tasks[0]!.notes = [{ id: 'n1', author: 'ayse', content: 'checked', createdAt }];
    });
    const noted = await b.syncRecords({ ...peer(), incoming: [] });
    await a.syncRecords({ ...own(), incoming: noted.outgoing });
    await a.mutateBoard('board-1', (board) => {
      board.tasks[0]!.title = 'Renamed by a peer';
      board.tasks[0]!.notes![0]!.content = 'checked twice';
    });
    const renamed = await a.syncRecords({ ...own(), incoming: [] });
    await b.syncRecords({ ...peer(), incoming: renamed.outgoing });
    const task = (await b.readBoard('board-1'))!.tasks[0]!;
    expect(task.title).toBe('Renamed by a peer');
    expect(task.notes).toEqual([{ id: 'n1', author: 'ayse', content: 'checked twice', createdAt }]);
  });

  it('propagates a board deletion as tombstones', async () => {
    await replicate();
    await a.deleteBoard('board-1');
    const outA = await a.syncRecords({ ...own(), incoming: [] });
    await b.syncRecords({ ...peer(), incoming: outA.outgoing });
    expect(await b.listBoardIds()).toEqual([]);
    expect(await a.listBoardIds()).toEqual([]);
  });

  it('holds a card for review when its board was deleted here, without blocking other records', async () => {
    await replicate();
    await a.deleteBoard('board-1');
    await a.syncRecords({ ...own(), incoming: [] });
    await b.mutateBoard('board-1', (board) => {
      board.tasks.push({ ...board.tasks[0]!, id: 'task-2', title: 'Added on b' });
    });
    await b.writeBoard({ ...deliveryBoard(), id: 'board-2' });
    const outB = await b.syncRecords({ ...peer(), incoming: [] });

    const held = await a.syncRecords({ ...own(), incoming: outB.outgoing });
    expect(held.reviews).toBe(1);
    expect(held.resolutions.map((entry) => entry.entityId)).toEqual(['board-1::task-2']);
    // The deleted board stays deleted; the unrelated board still arrives.
    expect(await a.listBoardIds()).toEqual(['board-2']);

    // Redelivery is idempotent, and a later edit of the held card stays held.
    expect((await a.syncRecords({ ...own(), incoming: outB.outgoing })).reviews).toBe(1);
    await b.syncRecords({ ...peer(), incoming: outB.outgoing });
    await b.mutateBoard('board-1', (board) => {
      board.tasks.find((task) => task.id === 'task-2')!.title = 'Edited on b';
    });
    const later = await b.syncRecords({ ...peer(), incoming: [] });
    const stillHeld = await a.syncRecords({ ...own(), incoming: later.outgoing });
    expect(stillHeld.reviews).toBe(1);

    const settled = await a.syncRecords({
      ...own(),
      incoming: [],
      resolution: { ...stillHeld.resolutions[0]!, value: null },
    });
    expect(settled.reviews).toBe(0);
    expect(await a.listBoardIds()).toEqual(['board-2']);
  });

  it('rejects a request whose root does not match the owning store', async () => {
    await expect(
      a.syncRecords({
        ...device('a'.repeat(32), 'D:\\other-root'),
        incoming: [],
        initialize: true,
      }),
    ).rejects.toThrow(/Invalid record sync request/);
  });
});
