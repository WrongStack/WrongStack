// `/kanban` against a real Kanban service and real Goal files: a mocked store
// would not notice that SDD and Goal keep their runs outside the boards.
import { type ChildProcess, spawn, spawnSync } from 'node:child_process';
import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { WstackPaths } from '@wrongstack/core/utils';
import { type PhaseGraph, PhaseStore } from '@wrongstack/goal';
import {
  closeKanbanServerConnections,
  createBoard,
  getKanbanServerConnection,
  kanbanWorkflowId,
  listBoards,
  writeKanbanWorkflowState,
} from '@wrongstack/kanban';
import { currentRunOwner, type SddBoardSnapshot } from '@wrongstack/sdd';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { SlashCommandContext } from '../src/slash-commands/command-context.js';
import { buildKanbanCommand } from '../src/slash-commands/kanban.js';

let projectRoot: string;
let goalsDir: string;
let service: ChildProcess;

beforeEach(async () => {
  projectRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'wstack-kanban-runs-'));
  goalsDir = path.join(projectRoot, 'goals');
  vi.stubEnv('WRONGSTACK_KANBAN_FORCE_IPC', '1');
  // The sources have no built service beside them that the client could start.
  const server = fileURLToPath(new URL('../../kanban/dist/project-server.js', import.meta.url));
  service = spawn(process.execPath, [server, '--project-root', projectRoot], {
    stdio: 'ignore',
    windowsHide: true,
  });
});

afterEach(async () => {
  const connection = await getKanbanServerConnection(projectRoot);
  await connection?.request('shutdown', {}).catch(() => undefined);
  await closeKanbanServerConnections();
  // Windows keeps the folder busy until the service has really gone.
  const closed = new Promise((resolve) => service.once('close', resolve));
  if (service.exitCode === null && service.signalCode === null) {
    service.kill();
    await closed;
  }
  vi.unstubAllEnvs();
  await fs.rm(projectRoot, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
});

async function listed(): Promise<string> {
  const command = buildKanbanCommand({
    projectRoot,
    paths: { projectAutophase: goalsDir } as WstackPaths,
  } as SlashCommandContext);
  const result = await command.run('', undefined as never);
  // biome-ignore lint/suspicious/noControlCharactersInRegex: strips colour codes.
  return (result?.message ?? '').replace(/\u001b\[[0-9;]*m/g, '');
}

function sddRun(runId: string, extra: Partial<SddBoardSnapshot> = {}): Promise<unknown> {
  const statuses = ['completed', 'review', 'pending'];
  return writeKanbanWorkflowState(projectRoot, kanbanWorkflowId('sdd', runId), {
    runId,
    graphId: `graph-of-${runId}`,
    title: `Title of ${runId}`,
    status: 'running',
    owner: currentRunOwner(),
    startedAt: 1,
    updatedAt: Date.now(),
    tasks: statuses.map((status, i) => ({ id: `t${i}`, status })),
    ...extra,
  });
}

function goalRun(id: string): Promise<void> {
  const graph = {
    id,
    title: `Title of ${id}`,
    description: '',
    phases: new Map(),
    rootPhaseIds: [],
    activePhaseIds: [],
    completedPhaseIds: [],
    failedPhaseIds: [],
    autonomous: true,
    stopOnComplete: true,
    startedAt: 1,
    createdAt: 1,
    updatedAt: 3,
  } as unknown as PhaseGraph;
  return new PhaseStore({ baseDir: goalsDir }).save(graph);
}

const line = (text: string, part: string) => text.split('\n').find((l) => l.includes(part));

it('lists SDD and Goal runs that have no board, and writes no copy of them', async () => {
  await sddRun('run-live');
  await goalRun('goal-1');

  const text = await listed();

  expect(line(text, 'Title of run-live')).toContain(
    'running · 1/3 tasks · 1 waiting for your review',
  );
  expect(line(text, 'Title of goal-1')).toContain('stopped · 0/0 tasks · /goals goal-1');
  expect(await listBoards(projectRoot)).toEqual([]);
});

it('does not list a run a second time when it has a board', async () => {
  await sddRun('run-a');
  await goalRun('goal-a');
  await createBoard(projectRoot, { title: 'SDD board', tags: ['sdd', 'run:run-a'] });
  await createBoard(projectRoot, { title: 'Goal board', tags: ['goal', 'graph:goal-a'] });

  const text = await listed();

  expect(text).toContain('SDD board');
  expect(text).toContain('Goal board');
  expect(text).not.toContain('Title of');
  expect(text).not.toContain('SDD and Goal runs');
});

it('says that a run is interrupted when its process is gone', async () => {
  const gone = spawnSync(process.execPath, ['-e', '']).pid;
  await sddRun('run-dead', { owner: { ...currentRunOwner(), pid: gone } });

  expect(line(await listed(), 'Title of run-dead')).toContain('interrupted');
});

it('puts unfinished runs first and says how many it left out', async () => {
  await Promise.all(
    Array.from({ length: 11 }, (_, i) =>
      sddRun(`done-${i}`, { status: 'completed', updatedAt: 100 + i }),
    ),
  );
  await sddRun('run-open', { status: 'review', updatedAt: 5 });

  const text = await listed();

  expect(text.indexOf('run-open')).toBeLessThan(text.indexOf('done-10'));
  expect(text).toContain('SDD and Goal runs (12)');
  expect(text).toContain('+2 more');
});
