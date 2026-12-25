import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createBoardFromTaskGraph, syncBoardFromTaskGraph } from '../src/index.js';
import { writeBoard } from '../src/storage.js';
import type { TaskGraph, TaskNode } from '../src/types/task-graph.js';

/** Session todo, task and plan lists have no times: their nodes carry a position. */
const graph = (status: TaskNode['status'], updatedAt = 3): TaskGraph =>
  ({
    id: 'todo:s1',
    specId: 'todo:s1',
    title: 'Session todos',
    nodes: new Map([
      [
        't1',
        {
          id: 't1',
          title: 'Write the parser',
          description: '',
          type: 'chore',
          priority: 'medium',
          status,
          createdAt: 3,
          updatedAt,
        },
      ],
    ]),
    edges: [],
    rootNodes: ['t1'],
    createdAt: 0,
    updatedAt: 0,
  }) as unknown as TaskGraph;

const START = Date.parse('2026-12-25T10:00:00.000Z');
const at = (minutes: number) => new Date(START + minutes * 60_000).toISOString();

let root: string;
beforeEach(async () => {
  root = await fs.mkdtemp(path.join(os.tmpdir(), 'kanban-dates-'));
  vi.useFakeTimers({ toFake: ['Date'], now: START });
});
afterEach(async () => {
  vi.useRealTimers();
  await fs.rm(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
});

describe('dates of cards mirrored from a list without times', () => {
  async function sync(boardId: string, minute: number, next: TaskGraph) {
    vi.setSystemTime(START + minute * 60_000);
    const result = await syncBoardFromTaskGraph(root, boardId, next, {
      sourceSystem: 'session-todo',
    });
    return result!.board.tasks[0]!;
  }

  it('dates a change with the moment it was made, not with the position', async () => {
    const { board } = await createBoardFromTaskGraph(root, graph('pending'), {
      sourceSystem: 'session-todo',
    });
    const done = await sync(board.id, 5, graph('completed'));
    expect(done.updatedAt).toBe(at(5));
    expect(done.completedAt).toBe(at(5));
  });

  it('leaves the date of an unchanged card alone', async () => {
    const { board } = await createBoardFromTaskGraph(root, graph('pending'), {
      sourceSystem: 'session-todo',
    });
    await sync(board.id, 5, graph('in_progress'));
    expect((await sync(board.id, 9, graph('in_progress'))).updatedAt).toBe(at(5));
  });

  it('repairs a card that already has a date in 1970', async () => {
    const { board } = await createBoardFromTaskGraph(root, graph('pending'), {
      sourceSystem: 'session-todo',
    });
    await sync(board.id, 5, graph('completed'));
    const stored = (await syncBoardFromTaskGraph(root, board.id, graph('completed'), {
      sourceSystem: 'session-todo',
    }))!.board;
    stored.tasks[0]!.updatedAt = '1970-01-01T00:00:00.003Z';
    await writeBoard(root, stored);
    expect((await sync(board.id, 60, graph('completed'))).updatedAt).toBe(at(5));
  });

  it('keeps the real times of a graph that has them', async () => {
    const { board } = await createBoardFromTaskGraph(root, graph('pending'), {
      sourceSystem: 'session-todo',
    });
    const real = Date.parse('2026-11-01T08:00:00.000Z');
    expect((await sync(board.id, 5, graph('in_progress', real))).updatedAt).toBe(
      '2026-11-01T08:00:00.000Z',
    );
  });
});
