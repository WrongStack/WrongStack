import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { removeProjectFixtureDirectory } from './helpers/remove-fixture-directory.js';
import { addTask, createBoard, listReadyTasks, searchKanban } from './helpers/session-manager.js';

/**
 * `KanbanSearchInput` documents that session mirrors and archived boards are
 * excluded by default, and every other board-enumerating surface honours it —
 * `getKanbanOrchestrationSnapshot`, `getKanbanQueueHealth` and `claimReadyTask`
 * all resolve it through `resolveKindFilter`.
 *
 * `searchKanban` did not, so the search read side and the claim side disagreed:
 * `listReadyTasks` (built on `searchKanban`) listed ready cards on archived and
 * session-mirror boards that `counts.startable` excluded and `claimReadyTask`
 * would never hand out. Naming an explicit `boardId` stays a scope rather than a
 * kind query, exactly as it is on the other surfaces.
 */

let tmpDir: string;

beforeEach(async () => {
  tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'kanban-search-kind-'));
});

afterEach(async () => {
  await removeProjectFixtureDirectory(tmpDir, { maxRetries: 5, retryDelay: 25 });
});

async function fixture() {
  const live = await createBoard(tmpDir, { title: 'Live project board' });
  const archive = await createBoard(tmpDir, { title: 'Frozen board', kind: 'archive' });
  const mirror = await createBoard(tmpDir, { title: 'Session mirror', kind: 'session_mirror' });
  await addTask(tmpDir, live.id, { title: 'live card' });
  await addTask(tmpDir, archive.id, { title: 'archived card' });
  await addTask(tmpDir, mirror.id, { title: 'mirror card' });
  return { live, archive, mirror };
}

const titles = (results: ReadonlyArray<{ task: { title: string } }>): string[] =>
  results.map((result) => result.task.title).sort();

describe('searchKanban board-kind scope', () => {
  it('excludes session mirrors and archived boards by default', async () => {
    await fixture();
    expect(titles(await searchKanban(tmpDir))).toEqual(['live card']);
  });

  it('honours an explicit includeBoardKinds list', async () => {
    await fixture();
    expect(titles(await searchKanban(tmpDir, { includeBoardKinds: ['project'] }))).toEqual([
      'live card',
    ]);
    expect(titles(await searchKanban(tmpDir, { includeBoardKinds: ['session_mirror'] }))).toEqual([
      'mirror card',
    ]);
  });

  it('honours an explicit excludeBoardKinds list', async () => {
    await fixture();
    expect(titles(await searchKanban(tmpDir, { excludeBoardKinds: ['archive'] }))).toEqual([
      'live card',
      'mirror card',
    ]);
  });

  it('treats an explicit boardId as a scope, even for an archived board', async () => {
    const { archive, mirror } = await fixture();
    expect(titles(await searchKanban(tmpDir, { boardId: archive.id }))).toEqual(['archived card']);
    expect(titles(await searchKanban(tmpDir, { boardId: mirror.id }))).toEqual(['mirror card']);
  });

  it('keeps listReadyTasks on the same scope as claimReadyTask', async () => {
    const { archive } = await fixture();
    expect(titles(await listReadyTasks(tmpDir))).toEqual(['live card']);
    expect(titles(await listReadyTasks(tmpDir, { boardId: archive.id }))).toEqual([
      'archived card',
    ]);
  });
});
