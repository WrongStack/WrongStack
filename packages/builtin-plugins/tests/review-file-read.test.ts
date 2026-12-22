import { execFileSync } from 'node:child_process';
import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { EventBus } from '@wrongstack/contracts/kernel/events';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { snapshotChangedFilesWithMetaIfRepo } from '../src/auto-review-git.js';
import { runReviewCommand } from '../src/review-command.js';
import { readReviewFile } from '../src/review-file-read.js';

let base: string;
let repo: string;

beforeEach(async () => {
  base = await fs.mkdtemp(path.join(os.tmpdir(), 'review-read-'));
  repo = path.join(base, 'repo');
  await fs.mkdir(path.join(base, 'private'), { recursive: true });
  await fs.mkdir(repo);
  await fs.writeFile(path.join(base, 'private', 'key.ts'), 'PRIVATE');
  await fs.writeFile(path.join(repo, 'real.ts'), 'export const a = 1;');
});
afterEach(async () => {
  await fs.rm(base, { recursive: true, force: true });
});

/** Windows needs a privilege for file links; directory junctions need none. */
async function tryFileLink(target: string, link: string): Promise<boolean> {
  try {
    await fs.symlink(target, link, 'file');
    return true;
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'EPERM') return false;
    throw err;
  }
}

it('reads a regular project file', async () => {
  expect(await readReviewFile(repo, 'real.ts')).toBe('export const a = 1;');
});

it('refuses paths that lead outside the project', async () => {
  await fs.symlink(path.join(base, 'private'), path.join(repo, 'linked'), 'junction');
  await expect(readReviewFile(repo, 'linked/key.ts')).rejects.toThrow('outside the project');
  await expect(readReviewFile(repo, '../private/key.ts')).rejects.toThrow('outside the project');
});

it('refuses a symlink that stays in the project', async (ctx) => {
  await fs.writeFile(path.join(repo, '.env'), 'TOKEN=private');
  if (!(await tryFileLink(path.join(repo, '.env'), path.join(repo, 'a.ts')))) ctx.skip();
  await expect(readReviewFile(repo, 'a.ts')).rejects.toThrow('symbolic link');
});

it('leaves linked files out of manual and automatic reviews', async (ctx) => {
  execFileSync('git', ['init', '-q'], { cwd: repo });
  if (!(await tryFileLink(path.join(base, 'private', 'key.ts'), path.join(repo, 'leak.ts')))) {
    ctx.skip();
  }
  // Automatic reviews ignore untracked files.
  execFileSync('git', ['-c', 'core.symlinks=true', 'add', '-A'], { cwd: repo });
  const events = new EventBus();
  const emitCustom = vi.fn();
  await runReviewCommand(
    '',
    { cwd: repo, provider: { id: 'p' }, model: 'm', messages: [], todos: [] } as never,
    { events, emitCustom },
  );
  const snapshot = await snapshotChangedFilesWithMetaIfRepo(repo);

  expect(emitCustom).toHaveBeenCalledWith(
    'chimera.review_needed',
    expect.objectContaining({ files: [expect.objectContaining({ path: 'real.ts' })] }),
  );
  expect(snapshot?.snapshots.map((s) => s.path)).toEqual(['real.ts']);
  expect(JSON.stringify([emitCustom.mock.calls, snapshot])).not.toContain('PRIVATE');

  await fs.rm(path.join(repo, 'real.ts'));
  const ctxArg = { cwd: repo, provider: { id: 'p' }, model: 'm', messages: [], todos: [] } as never;
  const onlyLink = await runReviewCommand('', ctxArg, { events, emitCustom });
  expect(onlyLink.message).toContain('Symbolic links are skipped');
});
