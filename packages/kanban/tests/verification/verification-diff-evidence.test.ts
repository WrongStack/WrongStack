/**
 * What the diff-based verifiers see in a real repository: work since the task
 * started, inside the project, whether or not it was committed.
 */
import { execFileSync } from 'node:child_process';
import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { addCheckToTask, assignTask, verifyTaskCompletion } from '../../src/index.js';
import type { KanbanBoard, KanbanCheck, KanbanTask } from '../../src/types.js';
import { createDefaultRegistry } from '../../src/verification/plugins/index.js';
import {
  type KanbanCriterionJudgeInput,
  setKanbanCriterionJudge,
} from '../../src/verification/plugins/system-one.js';
import { VerificationContext } from '../../src/verification/verification-context.js';
import { addTask, createBoard } from '../helpers/session-manager.js';

const roots: string[] = [];

afterEach(async () => {
  setKanbanCriterionJudge(undefined);
  for (const root of roots.splice(0)) {
    await fs.rm(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
  }
});

function git(root: string, ...args: string[]): void {
  execFileSync(
    'git',
    [
      '-c',
      'user.name=Kanban Test',
      '-c',
      'user.email=kanban@test.invalid',
      '-c',
      'core.autocrlf=false',
      ...args,
    ],
    { cwd: root, stdio: 'ignore', windowsHide: true },
  );
}

async function repository(files: Record<string, string>): Promise<string> {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'wstack-kanban-diff-'));
  roots.push(root);
  await write(root, files);
  git(root, 'init', '-q');
  git(root, 'add', '-A');
  git(root, 'commit', '-q', '-m', 'init');
  return root;
}

async function write(root: string, files: Record<string, string>): Promise<void> {
  for (const [name, text] of Object.entries(files)) {
    await fs.mkdir(path.dirname(path.join(root, name)), { recursive: true });
    await fs.writeFile(path.join(root, name), text);
  }
}

async function startTask(projectRoot: string): Promise<VerificationContext> {
  const board = {} as KanbanBoard;
  const task = { title: 'Add --json' } as KanbanTask;
  // As in production: the assignment takes the baseline, verification gets it.
  const snapshot = await new VerificationContext({ projectRoot, board, task }).captureSnapshot();
  return new VerificationContext({ projectRoot, board, task, snapshot });
}

const criterion = (type: string, notes?: string): KanbanCheck =>
  ({ id: 'c1', description: 'Adds a --json flag', type, status: 'pending', notes }) as KanbanCheck;

/** A judge that, like the real one, decides only from the diff it is shown. */
function judgeByDiff(): KanbanCriterionJudgeInput[] {
  const seen: KanbanCriterionJudgeInput[] = [];
  setKanbanCriterionJudge(() => async (input) => {
    seen.push(input);
    return { probability: input.diff.includes('+--json') ? 0.99 : 0.01 };
  });
  return seen;
}

describe('a project in a subfolder of its repository', () => {
  const files = { 'app/a.ts': 'one\n', 'lib/b.ts': 'b\n', 'top.ts': 't\n' };

  it('does not report the files outside it as deleted', async () => {
    const root = await repository(files);
    const context = await startTask(path.join(root, 'app'));

    expect(await context.diffSince()).toEqual([]);
    const result = await createDefaultRegistry().verify(criterion('git_diff'), context);
    expect(result.status).toBe('failed');
  });

  it('names a changed file by its path in the project', async () => {
    const root = await repository(files);
    const context = await startTask(path.join(root, 'app'));
    await write(root, { 'app/a.ts': 'one\ntwo\n' });

    expect(await context.diffSince()).toEqual([
      { path: 'a.ts', operation: 'modify', linesAdded: 1, linesRemoved: 0 },
    ]);
    const check = criterion('git_diff', JSON.stringify({ expectedFiles: ['a.ts'] }));
    expect((await createDefaultRegistry().verify(check, context)).status).toBe('passed');
    expect(await context.gitDiffForFiles(['a.ts'])).toContain('+two');
  });
});

describe('a project with a .temp_files folder', () => {
  it.each(['ignored by git', 'not ignored'])('gets a task baseline when it is %s', async (mode) => {
    const root = await repository({
      'a.ts': 'one\n',
      '.gitignore': mode === 'not ignored' ? '!.temp_files/\n' : '.temp_files/\n',
    });
    await write(root, { '.temp_files/before.log': 'x\n' });
    const context = await startTask(root);
    expect(context.taskBaselineTree).toMatch(/^[0-9a-f]{40,64}$/);

    await write(root, { 'a.ts': 'one\ntwo\n', '.temp_files/deep/after.log': 'x\n' });
    expect((await context.diffSince()).map((entry) => entry.path)).toEqual(['a.ts']);
  });
});

describe('the diff a System One judge decides from', () => {
  it('holds work that was committed', async () => {
    const root = await repository({ 'a.ts': 'one\n' });
    const context = await startTask(root);
    judgeByDiff();
    await write(root, { 'a.ts': 'one\n--json\n' });
    git(root, 'commit', '-q', '-a', '-m', 'work');

    const result = await createDefaultRegistry().verify(criterion('agent'), context);
    expect(result.status).toBe('passed');
  });

  it('holds a new, untracked file', async () => {
    const root = await repository({ 'a.ts': 'one\n' });
    const context = await startTask(root);
    judgeByDiff();
    await write(root, { 'new [1].ts': '--json\n' });

    const result = await createDefaultRegistry().verify(criterion('agent'), context);
    expect(result.status).toBe('passed');
  });

  it('leaves out changes that were there before the task started', async () => {
    const root = await repository({ 'a.ts': 'one\n', 'other.ts': 'x\n' });
    await write(root, { 'other.ts': 'x\n--json\n' });
    const context = await startTask(root);
    const seen = judgeByDiff();

    const idle = await createDefaultRegistry().verify(criterion('agent'), context);
    expect(idle.status).toBe('skipped');
    expect(seen).toEqual([]);

    await write(root, { 'a.ts': 'one\ntwo\n' });
    const result = await createDefaultRegistry().verify(criterion('agent'), context);
    expect(result.status).toBe('failed');
    expect(seen[0]?.changedFiles).toEqual(['a.ts']);
  });

  it('does not fail a criterion when only part of the work was shown', async () => {
    const root = await repository({ 'a.ts': 'one\n', 'z.ts': 'x\n' });
    const context = await startTask(root);
    judgeByDiff();
    await write(root, { 'a.ts': 'line of text\n'.repeat(3_000), 'z.ts': '--json\n' });

    const result = await createDefaultRegistry().verify(criterion('agent'), context);
    expect(result.status).toBe('skipped');
  });

  it('is the working tree against HEAD for a task that has no baseline', async () => {
    const root = await repository({ 'a.ts': 'one\n' });
    judgeByDiff();
    await write(root, { 'a.ts': 'one\n--json\n' });
    const context = new VerificationContext({
      projectRoot: root,
      board: {} as KanbanBoard,
      task: { title: 'Add --json' } as KanbanTask,
    });
    // The completion protocol captures one when verification begins.
    await context.captureSnapshot();

    const result = await createDefaultRegistry().verify(criterion('agent'), context);
    expect(result.status).toBe('passed');
  });

  it('is the work of an assigned task, without older files or board state', async () => {
    const root = await repository({ 'a.ts': 'one\n' });
    await write(root, { 'older.txt': '--json\n' });
    const seen = judgeByDiff();
    const board = await createBoard(root, { title: 'Judge' });
    const added = await addTask(root, board.id, { title: 'Add --json' });
    const taskId = added!.task.id;
    const session = { sessionId: 'diff-evidence' };
    await addCheckToTask(
      root,
      board.id,
      taskId,
      { description: 'Adds a --json flag', type: 'agent' },
      session,
    );
    await assignTask(root, board.id, taskId, { agentId: 'worker', status: 'running' }, session);

    const idle = await verifyTaskCompletion(root, board.id, taskId);
    expect(idle.report.checks[0]?.status).toBe('skipped');
    expect(seen).toEqual([]);

    await write(root, { 'a.ts': 'one\n--json\n' });
    git(root, 'commit', '-q', '-m', 'work', 'a.ts');
    const done = await verifyTaskCompletion(root, board.id, taskId);
    expect(done.report.checks[0]?.status).toBe('passed');
    expect(seen[0]?.changedFiles).toEqual(['a.ts']);
    expect(seen[0]?.diff).not.toContain('.wrongstack');
  });

  it('leaves board state out for a task without a baseline', async () => {
    const root = await repository({ 'a.ts': 'one\n' });
    const seen = judgeByDiff();
    await write(root, { 'a.ts': 'one\n--json\n', '.wrongstack/kanbans/b.json': '{}\n' });
    const context = new VerificationContext({
      projectRoot: root,
      board: {} as KanbanBoard,
      task: { title: 'Add --json' } as KanbanTask,
    });
    await createDefaultRegistry().verify(criterion('agent'), context);
    expect(seen[0]?.changedFiles).toEqual(['a.ts']);
  });

  it('stays open when the diff cannot be read', async () => {
    const root = await repository({ 'a.ts': 'one\n' });
    const context = await startTask(root);
    judgeByDiff();
    context.diffSince = async () => {
      throw new Error('git is gone');
    };

    const result = await createDefaultRegistry().verify(criterion('agent'), context);
    expect(result.status).toBe('skipped');
  });
});
