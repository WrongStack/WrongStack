import { execFileSync, spawn } from 'node:child_process';
import { once } from 'node:events';
import { existsSync } from 'node:fs';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { EventBus } from '@wrongstack/contracts/kernel/events';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { defaultRun } from '../src/worktree-git.js';
import { WorktreeManager } from '../src/worktree-manager.js';
import { GIT_ENV, makeRepo } from './manager-fixtures.js';

let root: string;
let wm: WorktreeManager;
function git(dir: string, ...args: string[]) {
  return execFileSync('git', args, {
    cwd: dir,
    env: GIT_ENV,
    encoding: 'utf8',
    timeout: 15_000,
  }).trim();
}
const head = (dir: string) => git(dir, 'rev-parse', 'HEAD');
async function worker(name = 'work.txt') {
  const h = await wm.allocate(name);
  await writeFile(join(h.dir, name), 'worker');
  expect((await wm.commitAll(h, 'worker')).committed).toBe(true);
  return h;
}

beforeEach(async () => {
  root = await makeRepo();
  wm = new WorktreeManager({ projectRoot: root });
});
afterEach(async () => {
  await rm(root, { force: true, recursive: true, maxRetries: 5 });
});

describe('isolated integration', () => {
  it('rejects a failed check before changing the destination and releases the candidate', async () => {
    const h = await worker();
    const before = head(root);
    const inventory = git(root, 'worktree', 'list', '--porcelain');
    const verify = vi.fn(async ({ cwd }: { cwd: string }) => {
      expect(cwd).not.toBe(root);
      expect(cwd).not.toBe(h.dir);
      expect(git(cwd, 'branch', '--show-current')).toBe('');
      expect(await readFile(join(cwd, 'work.txt'), 'utf8')).toBe('worker');
      expect(existsSync(join(root, 'work.txt'))).toBe(false);
      return { ok: false, reason: 'integration regressed' };
    });
    const result = await wm.merge(h, { verify });
    expect(result).toMatchObject({ ok: false, stderr: 'integration regressed' });
    expect(verify).toHaveBeenCalledOnce();
    expect(head(root)).toBe(before);
    expect(git(root, 'worktree', 'list', '--porcelain')).toBe(inventory);
    expect(h.status).toBe('failed');
    await wm.release(h);
    expect(existsSync(h.dir)).toBe(true);
  }, 60_000);

  it('resolves and verifies conflicts away from the destination before publishing', async ({
    onTestFailed,
  }) => {
    // Record milestones before awaiting work: a timeout can leave merge() pending.
    const start = performance.now();
    const phases = new Map<string, number>();
    const mark = (phase: string) => {
      if (!phases.has(phase)) phases.set(phase, Math.round(performance.now() - start));
    };
    onTestFailed(() => {
      mark('failure');
      process.stderr.write(
        `[worktree] conflict milestones (ms): ${JSON.stringify(Object.fromEntries(phases))}\n`,
      );
    });
    // Preserve the real runner and checkout checks. Never log Git arguments.
    class TimedManager extends WorktreeManager {
      protected override defaultRun(args: string[], cwd: string, indexFile?: string) {
        if (args[0] === 'worktree' && args.includes('--detach')) mark('candidate');
        if (args.includes('merge')) mark('merge');
        if (args.includes('--git-common-dir') && phases.has('verify')) mark('lock');
        if (args[0] === 'symbolic-ref' && phases.has('lock')) mark('revalidate');
        if (args.includes('--git-path')) mark('publish');
        if (args[0] === 'worktree' && args[1] === 'remove') mark('cleanup');
        return super.defaultRun(args, cwd, indexFile);
      }
    }
    wm = new TimedManager({ projectRoot: root });
    mark('worker');
    const h = await worker('seed.txt');
    mark('destination');
    await writeFile(join(root, 'seed.txt'), 'operator');
    git(root, 'commit', '-qam', 'operator');
    const before = head(root);
    let candidate = '';
    mark('prepare');
    const result = await wm.merge(h, {
      resolve: async ({ cwd }) => {
        mark('resolve');
        candidate = cwd;
        expect(await readFile(join(root, 'seed.txt'), 'utf8')).toBe('operator');
        await writeFile(join(cwd, 'seed.txt'), 'resolved');
        mark('stage');
        return true;
      },
      verify: async ({ cwd, resolved }) => {
        mark('verify');
        expect(resolved).toBe(true);
        expect(cwd).toBe(candidate);
        expect(head(root)).toBe(before);
        expect(h.status).toBe('merging');
        expect(await readFile(join(cwd, 'seed.txt'), 'utf8')).toBe('resolved');
        return { ok: true };
      },
    });
    mark('returned');
    expect(candidate).not.toBe(root);
    expect(result).toMatchObject({ ok: true, resolved: true });
    expect(await readFile(join(root, 'seed.txt'), 'utf8')).toBe('resolved');
    expect(existsSync(candidate)).toBe(false);
  }, 60_000);

  it.each(['source', 'destination', 'candidate', 'operator edit'])(
    'blocks %s drift during verification',
    async (where) => {
      const h = await worker();
      let expected = head(root);
      const result = await wm.merge(h, {
        verify: async ({ cwd }) => {
          if (where === 'operator edit') await writeFile(join(root, 'seed.txt'), 'precious');
          else
            git(
              where === 'source' ? h.dir : where === 'candidate' ? cwd : root,
              'commit',
              '-qm',
              'advanced',
              '--allow-empty',
            );
          expected = head(root);
          return { ok: true };
        },
      });
      expect(result.ok).toBe(false);
      expect(head(root)).toBe(expected);
      expect(existsSync(join(root, 'work.txt'))).toBe(false);
      if (where === 'operator edit')
        expect(await readFile(join(root, 'seed.txt'), 'utf8')).toBe('precious');
    },
    60_000,
  );

  it.each(['source only', 'source and destination'])(
    'never retries a changed worker revision when the base retry budget is available (%s)',
    async (drift) => {
      const events = new EventBus();
      const merged = vi.fn();
      events.on('worktree.merged', merged);
      wm = new WorktreeManager({ projectRoot: root, events });
      const h = await worker();
      let destination = head(root);
      const verify = vi.fn(async () => {
        await writeFile(join(h.dir, 'work.txt'), 'new worker revision');
        git(h.dir, 'commit', '-qam', 'new worker revision');
        if (drift === 'source and destination') {
          git(root, 'commit', '-qm', 'advance base', '--allow-empty');
          destination = head(root);
        }
        return { ok: true };
      });

      const result = await wm.merge(h, { retryMovedBase: 1, verify });
      expect(verify).toHaveBeenCalledOnce();
      expect(result.ok).toBe(false);
      expect(result.baseMoved).not.toBe(true);
      expect(merged).not.toHaveBeenCalled();
      expect(head(root)).toBe(destination);
      expect(existsSync(join(root, 'work.txt'))).toBe(false);
      await wm.release(h);
      expect(git(h.dir, 'show', 'HEAD:work.txt')).toBe('new worker revision');
    },
    60_000,
  );

  it('checks the work again, on the new base, when only the destination moved', async () => {
    const h = await worker();
    const bases: string[] = [];
    const commit = (name: string) => {
      git(root, 'commit', '-qm', name, '--allow-empty');
      return head(root);
    };
    const first = head(root);
    let second = '';
    const result = await wm.merge(h, {
      retryMovedBase: 1,
      verify: async ({ base }) => {
        if (bases.push(base) === 1) second = commit('meanwhile');
        return { ok: true };
      },
    });
    expect(result.ok).toBe(true);
    expect(bases).toEqual([first, second]);
    expect(git(root, 'rev-parse', 'HEAD^')).toBe(second);
    expect(h.status).toBe('merged');
  }, 60_000);

  it('checks a changed candidate in the worktree and leaves no trace of the check', async () => {
    await writeFile(join(root, '.gitignore'), '.wrongstack/\ndeps/\n');
    git(root, 'add', '.gitignore');
    git(root, 'commit', '-qm', 'ignore deps');
    const h = await worker();
    await mkdir(join(h.dir, 'deps'));
    await writeFile(join(h.dir, 'deps', 'installed'), '');
    await writeFile(join(root, 'other.txt'), 'other task');
    git(root, 'add', 'other.txt');
    git(root, 'commit', '-qm', 'other');
    const seen: unknown[] = [];
    const verify = async ({ cwd, unchanged }: { cwd: string; unchanged: boolean }) => {
      seen.push([cwd === h.dir, unchanged, existsSync(join(cwd, 'deps', 'installed'))]);
      expect(await readFile(join(cwd, 'other.txt'), 'utf8')).toBe('other task');
      expect(await readFile(join(cwd, 'work.txt'), 'utf8')).toBe('worker');
      await writeFile(join(cwd, 'report.xml'), 'made by the check');
      await writeFile(join(cwd, 'work.txt'), 'rewritten by the check');
      return { ok: seen.length > 1, reason: 'broken' };
    };
    const tip = head(h.dir);
    expect((await wm.merge(h, { verifyInWorktree: true, verify })).ok).toBe(false);
    expect(git(h.dir, 'branch', '--show-current')).toBe(h.branch);
    expect(head(h.dir)).toBe(tip);
    expect(git(h.dir, 'status', '--porcelain')).toBe('');
    expect(existsSync(join(h.dir, 'deps', 'installed'))).toBe(true);
    expect((await wm.merge(h, { verifyInWorktree: true, verify })).ok).toBe(true);
    expect(seen).toEqual([
      [true, false, true],
      [true, false, true],
    ]);
    expect(await readFile(join(root, 'work.txt'), 'utf8')).toBe('worker');
    expect(existsSync(join(root, 'report.xml'))).toBe(false);
  }, 60_000);

  it('gives up when the destination keeps moving, and says that it was not the work', async () => {
    const h = await worker();
    const verify = vi.fn(async () => {
      git(root, 'commit', '-qm', 'again', '--allow-empty');
      return { ok: true };
    });
    const result = await wm.merge(h, { retryMovedBase: 1, verify });
    expect(result).toMatchObject({ ok: false, baseMoved: true });
    expect(verify).toHaveBeenCalledTimes(2);
    expect(existsSync(h.dir)).toBe(true);
  }, 60_000);

  it('rejects a same-tip branch switch after destination validation', async () => {
    const h = await worker();
    const before = head(root);
    git(root, 'branch', 'other');
    let validated = false;
    let switched = false;
    const manager = new WorktreeManager({
      projectRoot: root,
      run: async (args, cwd, indexFile) => {
        const result = await defaultRun('git', args, cwd, indexFile);
        if (
          validated &&
          !switched &&
          cwd === root &&
          args.join(' ') === 'rev-parse --verify HEAD'
        ) {
          git(root, 'switch', '-q', 'other');
          switched = true;
        }
        return result;
      },
    });
    const result = await manager.merge(h, {
      verify: async () => {
        validated = true;
        return { ok: true };
      },
    });
    expect(switched).toBe(true);
    expect(git(root, 'branch', '--show-current')).toBe('other');
    expect(git(root, 'rev-parse', 'other')).toBe(before);
    expect(git(root, 'rev-parse', 'main')).toBe(before);
    expect(result.ok).toBe(false);
    expect(git(root, 'status', '--porcelain', '--untracked-files=no')).toBe('');
    expect(existsSync(join(root, 'work.txt'))).toBe(false);
  }, 60_000);

  it('protects the checkout during publication and restores it on ref rejection', async () => {
    const h = await worker();
    const before = head(root);
    git(root, 'branch', 'other');
    let blocked = false;
    const manager = new WorktreeManager({
      projectRoot: root,
      run: async (args, cwd, indexFile) => {
        if (cwd === root && args[0] === 'update-ref') {
          const attempt = await defaultRun('git', ['switch', '-q', 'other'], root);
          blocked = attempt.code !== 0 && attempt.stderr.includes('index.lock');
          return { code: 1, stdout: '', stderr: 'ref rejected' };
        }
        return defaultRun('git', args, cwd, indexFile);
      },
    });
    expect(await manager.mergeBranch(h.branch)).toMatchObject({
      ok: false,
      reason: 'ref rejected',
    });
    expect(blocked).toBe(true);
    expect(head(root)).toBe(before);
    expect(git(root, 'branch', '--show-current')).toBe('main');
    expect(git(root, 'status', '--porcelain', '--untracked-files=no')).toBe('');
    expect(existsSync(join(root, 'work.txt'))).toBe(false);
    expect(existsSync(join(root, '.git', 'index.lock'))).toBe(false);
  }, 60_000);

  it('preserves staged and unstaged versions of the same file during verification', async () => {
    const h = await worker('seed.txt');
    const before = head(root);
    const path = join(root, 'seed.txt');
    const result = await wm.merge(h, {
      verify: async () => {
        await writeFile(path, 'staged draft');
        git(root, 'add', '--', 'seed.txt');
        await writeFile(path, 'later edit');
        return { ok: true };
      },
    });

    expect(result.ok).toBe(false);
    expect(h.status).toBe('failed');
    expect(head(root)).toBe(before);
    expect(git(root, 'show', ':seed.txt')).toBe('staged draft');
    expect(await readFile(path, 'utf8')).toBe('later edit');
    await wm.release(h);
    expect(await readFile(join(h.dir, 'seed.txt'), 'utf8')).toBe('worker');
  }, 60_000);

  it('rolls back only candidate changes and reports a no-ff merge only after retry', async () => {
    const events = new EventBus();
    const published: string[] = [];
    events.on('worktree.merged', () => {
      published.push(head(root));
    });
    const unrelated = join(root, 'seed.txt');
    let rejectOnce = true;
    wm = new WorktreeManager({
      projectRoot: root,
      events,
      run: async (args, cwd, indexFile) => {
        if (rejectOnce && cwd === root && args[0] === 'update-ref') {
          rejectOnce = false;
          expect(await readFile(join(root, 'work.txt'), 'utf8')).toBe('worker');
          await writeFile(unrelated, 'operator draft');
          throw new Error('ref update interrupted');
        }
        return defaultRun('git', args, cwd, indexFile);
      },
    });
    const h = await worker();
    const before = head(root);
    const source = head(h.dir);
    const inventory = git(root, 'worktree', 'list', '--porcelain');
    const result = await wm.merge(h, { squash: false });
    expect(result).toMatchObject({ ok: false, stderr: 'ref update interrupted' });
    expect(result.publishedSha).toBeUndefined();
    expect(h.status).toBe('failed');
    expect(published).toEqual([]);
    expect(git(root, 'worktree', 'list', '--porcelain')).toBe(inventory);
    expect(existsSync(join(root, 'work.txt'))).toBe(false);
    expect(await readFile(unrelated, 'utf8')).toBe('operator draft');
    expect(git(root, 'diff', '--cached', '--name-only')).toBe('');
    expect(existsSync(join(root, '.git', 'index.lock'))).toBe(false);

    // Save the operator's edit before retrying against the new base.
    git(root, 'commit', '-qam', 'save draft');
    const base = head(root);
    expect(git(root, 'rev-parse', 'HEAD^')).toBe(before);
    const retry = await wm.merge(h, { squash: false });
    expect(retry).toMatchObject({ ok: true, publishedSha: head(root) });
    expect(published).toEqual([head(root)]);
    expect(git(root, 'show', '-s', '--format=%P', 'HEAD')).toBe(`${base} ${source}`);
    expect(git(root, 'show', 'HEAD:seed.txt')).toBe('operator draft');
    expect(git(root, 'show', 'HEAD:work.txt')).toBe('worker');
  }, 60_000);

  it('preserves an untracked destination file created during verification', async () => {
    const h = await worker();
    const before = head(root);
    const path = join(root, 'work.txt');
    const result = await wm.merge(h, {
      verify: async () => {
        await writeFile(path, 'operator draft');
        return { ok: true };
      },
    });

    expect(result.ok).toBe(false);
    expect(head(root)).toBe(before);
    expect(await readFile(path, 'utf8')).toBe('operator draft');
    expect(git(root, 'status', '--porcelain', '--', 'work.txt')).toBe('?? work.txt');
    expect(existsSync(join(root, '.git', 'index.lock'))).toBe(false);
    expect(await readFile(join(h.dir, 'work.txt'), 'utf8')).toBe('worker');
  }, 60_000);

  it('preserves a concurrent edit and warns when a rejected publication cannot roll back', async () => {
    const h = await worker('seed.txt');
    const before = head(root);
    const path = join(root, 'seed.txt');
    const manager = new WorktreeManager({
      projectRoot: root,
      run: async (args, cwd, indexFile) => {
        if (cwd === root && args[0] === 'update-ref') {
          // The candidate is on disk, but the destination branch has not moved yet.
          expect(await readFile(path, 'utf8')).toBe('worker');
          await writeFile(path, 'operator edit during publication');
          return { code: 1, stdout: '', stderr: 'ref rejected' };
        }
        return defaultRun('git', args, cwd, indexFile);
      },
    });

    expect(await manager.mergeBranch(h.branch)).toMatchObject({
      ok: false,
      reason: expect.stringContaining('inspect checkout before retrying'),
    });
    expect(head(root)).toBe(before);
    expect(await readFile(path, 'utf8')).toBe('operator edit during publication');
    expect(git(root, 'diff', '--cached', '--name-only')).toBe('');
    expect(existsSync(join(root, '.git', 'index.lock'))).toBe(false);
    expect(await readFile(join(h.dir, 'seed.txt'), 'utf8')).toBe('worker');
  }, 60_000);

  it('serializes competing publishers and rejects the stale candidate', async () => {
    const a = await worker('first');
    const b = await worker('second');
    let unblock!: () => void;
    const gate = new Promise<void>((resolve) => {
      unblock = resolve;
    });
    let checks = 0;
    const verify = async () => {
      if (++checks === 2) unblock();
      await gate;
      return { ok: true };
    };
    const results = await Promise.all([
      wm.merge(a, { verify }),
      new WorktreeManager({ projectRoot: root }).merge(b, { verify }),
    ]);
    expect(results.filter((r) => r.ok)).toHaveLength(1);
    expect(results.find((r) => !r.ok)?.stderr).toMatch(/changed|stale/i);
    expect(git(root, 'rev-list', '--count', 'HEAD')).toBe('2');
    expect(git(root, 'status', '--porcelain', '--untracked-files=no')).toBe('');
  }, 60_000);

  it('honors a separate process holding the repository publication lock', async () => {
    const h = await worker();
    const before = head(root);
    const script = `import { withFileLock } from '@wrongstack/core/utils';
      await withFileLock(process.argv[1], async () => {
        console.log('locked');
        await new Promise(resolve => process.stdin.once('data', resolve));
      });`;
    const child = spawn('bun', ['-e', script, join(root, '.git', 'wrongstack-integration')], {
      stdio: ['pipe', 'pipe', 'inherit'],
      timeout: 90_000,
    });
    const exited = once(child, 'exit');
    try {
      const [data] = await once(child.stdout, 'data', { signal: AbortSignal.timeout(10_000) });
      expect(String(data)).toContain('locked');
      const observed = vi.fn();
      const other = new WorktreeManager({
        projectRoot: root,
        run: async (args, cwd) => {
          if (cwd === root && ['read-tree', 'update-ref', 'merge'].includes(args[0] ?? ''))
            observed();
          return defaultRun('git', args, cwd);
        },
      });
      const result = await other.mergeBranch(h.branch);
      expect(result.ok).toBe(false);
      expect(result.reason).toMatch(/lock|busy/i);
      expect(observed).not.toHaveBeenCalled();
      expect(head(root)).toBe(before);
    } finally {
      child.stdin.end('release');
      await exited;
    }
    expect((await wm.mergeBranch(h.branch)).ok).toBe(true);
  }, 120_000);
});
