/**
 * System One criterion judging over real IPC (F1, kanban architecture report
 * 2026-12-01).
 *
 * `verifyTaskCompletion` is a `domainCall`: it runs inside the spawned project
 * daemon. The criterion judge is installed by the HOST
 * (`runtime/src/container.ts` → `setKanbanCriterionJudge`), in the host's own
 * process. Before the fix the daemon never saw it, so every `agent` criterion
 * verified through the daemon reported "no verifier plugin" no matter what the
 * host had configured. The daemon stays LLM-free: it asks the calling host to
 * judge, over the same connection, and judges nothing itself.
 *
 * Drives the public API against a spawned `dist/project-server.js` with
 * `WRONGSTACK_KANBAN_FORCE_IPC=1`; the judge is installed in this (client)
 * process only. Modelled on `companion-policy-ipc.test.ts`.
 */
import { type ChildProcess, execFileSync, spawn } from 'node:child_process';
import * as fs from 'node:fs/promises';
import * as net from 'node:net';
import * as os from 'node:os';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import {
  addCheckToTask,
  closeKanbanServerConnections,
  type KanbanCriterionJudgeInput,
  kanbanProjectServerEndpoint,
  setKanbanCriterionJudge,
  verifyTaskCompletion,
} from '../../src/index.js';
import { addTask, createBoard } from '../helpers/session-manager.js';

const distServer = fileURLToPath(new URL('../../dist/project-server.js', import.meta.url));
const roots: string[] = [];
const children: ChildProcess[] = [];
const CRITERION = 'The status command accepts a --json flag';

afterEach(async () => {
  setKanbanCriterionJudge(undefined);
  closeKanbanServerConnections();
  delete process.env['WRONGSTACK_KANBAN_FORCE_IPC'];
  for (const child of children.splice(0)) {
    if (child.exitCode === null && child.signalCode === null) {
      const exited = new Promise<void>((resolve) => child.once('exit', () => resolve()));
      child.kill();
      // The daemon holds the SQLite file open; Windows refuses to remove the
      // fixture directory until the process is gone.
      await Promise.race([exited, new Promise((resolve) => setTimeout(resolve, 10_000))]);
    }
  }
  for (const root of roots.splice(0)) {
    await fs.rm(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
  }
});

describe('System One criterion judge across the daemon boundary', () => {
  it('judges an agent criterion with the judge installed in the calling host', async () => {
    const { root, boardId, taskId } = await projectWithAgentCriterion('judge-ipc');
    const seen: KanbanCriterionJudgeInput[] = [];
    setKanbanCriterionJudge(() => async (input) => {
      seen.push(input);
      return { probability: 0.97, model: 'judge-ipc-test' };
    });

    const result = await verifyTaskCompletion(root, boardId, taskId);
    const check = result.report.checks.find((c) => c.description === CRITERION);

    expect(check?.status).toBe('passed');
    expect(check?.evidence).toMatchObject({ verifier: 'system-one', model: 'judge-ipc-test' });
    expect(seen).toHaveLength(1);
    expect(seen[0]?.criterion).toBe(CRITERION);
    expect(seen[0]?.changedFiles).toContain('src/status.ts');
    expect(seen[0]?.diff).toContain('--json');
  }, 60_000);

  it('leaves the criterion open when the calling host has no judge (control)', async () => {
    const { root, boardId, taskId } = await projectWithAgentCriterion('judge-ipc-none');

    const result = await verifyTaskCompletion(root, boardId, taskId);
    const check = result.report.checks.find((c) => c.description === CRITERION);

    expect(check?.status).toBe('skipped');
  }, 60_000);

  it('treats a judge that throws as no judgment, not as a failed criterion', async () => {
    const { root, boardId, taskId } = await projectWithAgentCriterion('judge-ipc-throw');
    setKanbanCriterionJudge(() => async () => {
      throw new Error('judge host resting');
    });

    const result = await verifyTaskCompletion(root, boardId, taskId);
    const check = result.report.checks.find((c) => c.description === CRITERION);

    expect(check?.status).toBe('skipped');
  }, 60_000);
});

async function projectWithAgentCriterion(label: string) {
  process.env['WRONGSTACK_KANBAN_FORCE_IPC'] = '1';
  const root = await fs.mkdtemp(path.join(os.tmpdir(), `wstack-kanban-${label}-`));
  roots.push(root);
  // A real working tree with one committed file and an uncommitted change,
  // so the verification context has a diff to hand the judge.
  const git = (...args: string[]) =>
    execFileSync(
      'git',
      ['-c', 'user.name=Kanban Test', '-c', 'user.email=kanban@test.invalid', ...args],
      { cwd: root, stdio: 'ignore', windowsHide: true },
    );
  await fs.mkdir(path.join(root, 'src'), { recursive: true });
  await fs.writeFile(path.join(root, 'src', 'status.ts'), 'export const flags = [];\n');
  git('init', '-q');
  git('add', '.');
  git('commit', '-q', '-m', 'init');
  await fs.writeFile(path.join(root, 'src', 'status.ts'), "export const flags = ['--json'];\n");

  startDaemon(root);
  await waitForEndpoint(kanbanProjectServerEndpoint(root));

  const board = await createBoard(root, { title: 'Judge IPC' });
  const added = await addTask(root, board.id, { title: 'Add --json' });
  const taskId = added!.task.id;
  await addCheckToTask(
    root,
    board.id,
    taskId,
    { description: CRITERION, type: 'agent' },
    { sessionId: 'judge-ipc-session' },
  );
  return { root, boardId: board.id, taskId };
}

function startDaemon(projectRoot: string): ChildProcess {
  const child = spawn(process.execPath, [distServer, '--project-root', projectRoot], {
    env: {
      ...process.env,
      WRONGSTACK_KANBAN_FORCE_IPC: '1',
      WRONGSTACK_KANBAN_SERVER_IDLE_MS: '30000',
    },
    stdio: 'ignore',
    windowsHide: true,
  });
  children.push(child);
  return child;
}

async function waitForEndpoint(endpoint: string): Promise<void> {
  const deadline = Date.now() + 30_000;
  for (;;) {
    const connected = await new Promise<boolean>((resolve) => {
      const socket = net.createConnection(endpoint);
      socket.once('connect', () => {
        socket.destroy();
        resolve(true);
      });
      socket.once('error', () => resolve(false));
    });
    if (connected) return;
    if (Date.now() >= deadline) throw new Error(`Kanban endpoint did not open: ${endpoint}`);
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
}
