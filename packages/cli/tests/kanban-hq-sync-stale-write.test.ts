/**
 * Regression (F4, kanban architecture report 2026-12-01): applying an HQ
 * snapshot decided "remote is newer" from a `readBoard` copy and then wrote the
 * remote board unconditionally. A local mutation committed between that read
 * and the write was silently overwritten (and a tombstone deleted it).
 *
 * The only seam is `readBoard`: it returns the copy the sync decides from and
 * then lets one concurrent local edit land, exactly the window in production.
 * Everything else — the sync, the storage write path — is real.
 */
import { createHash } from 'node:crypto';
import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import type { HqPublisher } from '@wrongstack/hq';
import type * as KanbanModule from '@wrongstack/kanban';
import { readBoard, writeBoard } from '@wrongstack/kanban';
import { createBoardObject } from '@wrongstack/kanban/test-support';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createKanbanHqSync } from '../src/kanban-hq-sync.js';

const race = vi.hoisted(() => ({
  /** Runs once, right after the next `readBoard` resolved its (now stale) copy. */
  afterNextRead: null as null | (() => Promise<void>),
}));

vi.mock('@wrongstack/kanban', async (importOriginal) => {
  const actual = await importOriginal<typeof KanbanModule>();
  return {
    ...actual,
    readBoard: async (projectRoot: string, boardRef: string) => {
      const board = await actual.readBoard(projectRoot, boardRef);
      const hook = race.afterNextRead;
      if (hook) {
        race.afterNextRead = null;
        await hook();
      }
      return board;
    },
  };
});

const POLICY = { rawContent: true, toolArgs: 'full', paths: 'full' } as const;
const roots: string[] = [];

afterEach(async () => {
  race.afterNextRead = null;
  await Promise.all(roots.splice(0).map((root) => fs.rm(root, { recursive: true, force: true })));
});

async function setup() {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'kanban-hq-cas-'));
  roots.push(root);
  const board = createBoardObject({ title: 'Original' });
  board.revision = 3;
  await writeBoard(root, board);
  const sync = createKanbanHqSync(root);
  const publishEvent = vi.fn();
  const publisher = { publishEvent, redactionPolicy: POLICY } as unknown as HqPublisher;
  await sync.attachPublisher(publisher);
  const projectId = createHash('sha256').update(root).digest('hex').slice(0, 12);
  /** The concurrent local edit: revision 4, committed after the sync's read. */
  const armLocalEdit = () => {
    race.afterNextRead = async () => {
      const current = (await readBoard(root, board.id))!;
      await writeBoard(root, { ...current, title: 'Local edit', revision: 4 });
    };
  };
  return { root, board, sync, projectId, armLocalEdit };
}

describe('Kanban HQ sync — compare-and-set against the board it decided from', () => {
  it('does not overwrite a local edit committed after the snapshot was compared', async () => {
    const { root, board, sync, projectId, armLocalEdit } = await setup();
    const future = new Date(Date.now() + 60_000).toISOString();
    armLocalEdit();
    await sync.handleRemote({
      projectId,
      generatedAt: future,
      boards: [
        {
          boardId: board.id,
          revision: 10,
          updatedAt: future,
          board: { ...board, title: 'Remote', revision: 10, updatedAt: future },
        },
      ],
      tombstones: [],
    } as unknown as Parameters<typeof sync.handleRemote>[0]);
    sync.stop();

    expect((await readBoard(root, board.id))?.title).toBe('Local edit');
  });

  it('does not delete a board a local edit touched after the tombstone was compared', async () => {
    const { root, board, sync, projectId, armLocalEdit } = await setup();
    const future = new Date(Date.now() + 60_000).toISOString();
    armLocalEdit();
    await sync.handleRemote({
      projectId,
      generatedAt: future,
      boards: [],
      tombstones: [{ boardId: board.id, revision: 10, deletedAt: future }],
    } as unknown as Parameters<typeof sync.handleRemote>[0]);
    sync.stop();

    expect((await readBoard(root, board.id))?.title).toBe('Local edit');
  });

  it('still applies a newer remote board when nothing moved locally', async () => {
    const { root, board, sync, projectId } = await setup();
    const future = new Date(Date.now() + 60_000).toISOString();
    await sync.handleRemote({
      projectId,
      generatedAt: future,
      boards: [
        {
          boardId: board.id,
          revision: 10,
          updatedAt: future,
          board: { ...board, title: 'Remote', revision: 10, updatedAt: future },
        },
      ],
      tombstones: [],
    } as unknown as Parameters<typeof sync.handleRemote>[0]);
    sync.stop();

    expect((await readBoard(root, board.id))?.title).toBe('Remote');
  });
});
