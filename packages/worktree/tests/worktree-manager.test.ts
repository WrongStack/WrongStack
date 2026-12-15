import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import { describe, expect, it } from 'vitest';
import { WorktreeManager } from '../src/worktree-manager.js';
import { PROJ, stubRunner } from './manager-fixtures.js';
import { sourceSha } from './git-safety-fixture.js';
describe('WorktreeManager (stubbed git)', () => {
  it('adopts only the exact managed checkout and branch after restart', async () => {
    const dir = path.join(PROJ, '.wrongstack', 'worktrees', 'build-abc123');
    const branch = 'wstack/ap/build-abc123';
    const { calls, run } = stubRunner((args) =>
      args[0] === 'worktree' && args[1] === 'list'
        ? { code: 0, stdout: `worktree ${dir}\nbranch refs/heads/${branch}\n\n`, stderr: '' }
        : { code: 0, stdout: '', stderr: '' },
    );
    const wm = new WorktreeManager({ projectRoot: PROJ, run });
    const handle = await wm.adopt('phase-1', { dir, branch, baseBranch: 'main' });
    expect(handle).toMatchObject({ ownerId: 'phase-1', dir, branch, status: 'active' });
    expect(wm.get('phase-1')).toBe(handle);
    expect(calls.some((call) => call.args[1] === 'add')).toBe(false);
    await expect(
      wm.adopt('phase-2', {
        dir: path.join(PROJ, '..', 'outside'),
        branch,
        baseBranch: 'main',
      }),
    ).rejects.toThrow('outside the managed checkout root');
  });

  it('allocates with `worktree add -b <branch> <dir> <base>` (path before commit-ish)', async () => {
    const { calls, run } = stubRunner((args) =>
      args[0] === 'rev-parse'
        ? { code: 0, stdout: 'main\n', stderr: '' }
        : { code: 0, stdout: '', stderr: '' },
    );
    const wm = new WorktreeManager({ projectRoot: PROJ, run });
    const h = await wm.allocate('phase-1', { slugHint: 'Build API' });

    const add = calls.find((c) => c.args[0] === 'worktree' && c.args[1] === 'add');
    expect(add).toBeTruthy();
    expect(add!.args).toEqual(['worktree', 'add', '-b', h.branch, h.dir, 'main']);
    // path comes before the base ref
    expect(add!.args.indexOf(h.dir)).toBeLessThan(add!.args.indexOf('main'));
  });

  it('namespaces the branch and sanitizes the slug', async () => {
    const { run } = stubRunner((args) =>
      args[0] === 'rev-parse'
        ? { code: 0, stdout: 'main\n', stderr: '' }
        : { code: 0, stdout: '', stderr: '' },
    );
    const wm = new WorktreeManager({ projectRoot: PROJ, run });
    const h = await wm.allocate('p', { slugHint: 'Feature: Auth/API!!' });
    expect(h.branch.startsWith('wstack/ap/')).toBe(true);
    expect(h.slug).toMatch(/^feature-auth-api-[0-9a-f]{6}$/);
    expect(h.dir).toContain(path.join('.wrongstack', 'worktrees'));
  });

  it('emits worktree.allocated on success and marks active', async () => {
    const events: Array<{ name: string; payload: any }> = [];
    const fakeBus = { emit: (name: string, payload: any) => events.push({ name, payload }) } as any;
    const { run } = stubRunner((args) =>
      args[0] === 'rev-parse'
        ? { code: 0, stdout: 'main\n', stderr: '' }
        : { code: 0, stdout: '', stderr: '' },
    );
    const wm = new WorktreeManager({
      projectRoot: PROJ,
      events: fakeBus,
      sessionId: () => '2026-06-29/sess_worktree',
      run,
    });
    const h = await wm.allocate('p1', { slugHint: 'x' });
    expect(h.status).toBe('active');
    expect(events.map((e) => e.name)).toContain('worktree.allocated');
    expect(events.find((e) => e.name === 'worktree.allocated')?.payload.sessionId).toBe(
      '2026-06-29/sess_worktree',
    );
  });

  it('marks failed (and emits) when `worktree add` fails', async () => {
    const events: string[] = [];
    const fakeBus = { emit: (name: string) => events.push(name) } as any;
    const { run } = stubRunner((args) => {
      if (args[0] === 'rev-parse') return { code: 0, stdout: 'main\n', stderr: '' };
      if (args[1] === 'add') return { code: 1, stdout: '', stderr: 'fatal: branch exists' };
      return { code: 0, stdout: '', stderr: '' };
    });
    const wm = new WorktreeManager({ projectRoot: PROJ, events: fakeBus, run });
    const h = await wm.allocate('p1');
    expect(h.status).toBe('failed');
    expect(h.lastError).toMatch(/branch exists/);
    expect(events).toContain('worktree.failed');
  });

  it('commitAll injects a fallback identity when git has no user.name/email', async () => {
    const { calls, run } = stubRunner((args) => {
      if (args[0] === 'rev-parse') return { code: 0, stdout: 'main\n', stderr: '' };
      // diff --cached --quiet exits 1 → there ARE staged changes to commit
      if (args[0] === 'diff' && args.includes('--cached'))
        return { code: 1, stdout: '', stderr: '' };
      if (args[0] === 'config') return { code: 0, stdout: '', stderr: '' }; // no identity set
      if (args[0] === 'show') return { code: 0, stdout: '2\t1\tnew.txt\n', stderr: '' };
      return { code: 0, stdout: '', stderr: '' };
    });
    const wm = new WorktreeManager({ projectRoot: PROJ, run });
    const h = await wm.allocate('p', { slugHint: 'x' });
    const res = await wm.commitAll(h, 'msg');
    expect(res.committed).toBe(true);
    const commit = calls.map((c) => c.args).find((a) => a.includes('commit'));
    expect(commit).toBeTruthy();
    expect(commit!).toContain('-c');
    expect(commit!.join(' ')).toMatch(/user\.name=/);
    expect(commit!.join(' ')).toMatch(/user\.email=/);
    // -c flags must precede the `commit` subcommand
    expect(commit!.indexOf('-c')).toBeLessThan(commit!.indexOf('commit'));
  });

  it('merge with squash:false threads the fallback identity into the merge argv', async () => {
    // `git merge --no-ff` creates its merge commit directly, so the identity
    // fallback must ride along on the merge invocation itself.
    const { calls, run } = stubRunner((args) => {
      if (args[0] === 'rev-parse') return { code: 0, stdout: 'main\n', stderr: '' };
      if (args[0] === 'config') return { code: 0, stdout: '', stderr: '' }; // no identity
      return { code: 0, stdout: '', stderr: '' };
    });
    const wm = new WorktreeManager({ projectRoot: PROJ, run });
    const h = await wm.allocate('p', { slugHint: 'noff' });
    const res = await wm.merge(h, { squash: false });
    expect(res.ok).toBe(true);
    const merge = calls.map((c) => c.args).find((a) => a.includes('merge'));
    expect(merge).toBeTruthy();
    expect(merge!).toEqual([
      '-c',
      'user.name=Goal',
      '-c',
      'user.email=goal@agent.local',
      'merge',
      '--no-ff',
      sourceSha,
    ]);
  });

  it('commitAll does NOT override an existing git identity', async () => {
    const { calls, run } = stubRunner((args) => {
      if (args[0] === 'rev-parse') return { code: 0, stdout: 'main\n', stderr: '' };
      if (args[0] === 'diff' && args.includes('--cached'))
        return { code: 1, stdout: '', stderr: '' };
      if (args[0] === 'config')
        return { code: 0, stdout: args.includes('user.email') ? 'me@x\n' : 'Me\n', stderr: '' };
      if (args[0] === 'show') return { code: 0, stdout: '1\t0\tf\n', stderr: '' };
      return { code: 0, stdout: '', stderr: '' };
    });
    const wm = new WorktreeManager({ projectRoot: PROJ, run });
    const h = await wm.allocate('p', { slugHint: 'x' });
    await wm.commitAll(h, 'msg');
    const commit = calls.map((c) => c.args).find((a) => a.includes('commit'));
    expect(commit).toEqual(['commit', '-m', 'msg']);
  });

  it('list()/get() reflect the registry', async () => {
    const { run } = stubRunner((args) =>
      args[0] === 'rev-parse'
        ? { code: 0, stdout: 'main\n', stderr: '' }
        : { code: 0, stdout: '', stderr: '' },
    );
    const wm = new WorktreeManager({ projectRoot: PROJ, run });
    await wm.allocate('a', { slugHint: 'a' });
    await wm.allocate('b', { slugHint: 'b' });
    expect(wm.list()).toHaveLength(2);
    expect(wm.get('a')?.ownerId).toBe('a');
  });

  it('currentBase() returns the detected branch + HEAD sha', async () => {
    const { run } = stubRunner((args) => {
      if (args[0] === 'rev-parse' && args[1] === '--abbrev-ref') {
        return { code: 0, stdout: 'main\n', stderr: '' };
      }
      if (args[0] === 'rev-parse' && args[1] === 'HEAD') {
        return { code: 0, stdout: 'abc123\n', stderr: '' };
      }
      return { code: 0, stdout: '', stderr: '' };
    });
    const wm = new WorktreeManager({ projectRoot: PROJ, run });
    expect(await wm.currentBase()).toEqual({ branch: 'main', sha: 'abc123' });
  });

  it('cleanupAllManaged() removes worktrees under the root + wstack/ap branches, then prunes', async () => {
    const root = path.join(path.resolve(PROJ), '.wrongstack', 'worktrees');
    const { calls, run } = stubRunner(
      (args) => {
        if (args[0] === 'worktree' && args[1] === 'list') {
          return {
            code: 0,
            // The main checkout (kept) + two managed worktrees (removed).
            stdout: [
              `worktree ${path.resolve(PROJ)}`,
              '',
              `worktree ${path.join(root, 'a-111111')}`,
              'branch refs/heads/wstack/ap/a-111111',
              '',
              `worktree ${path.join(root, 'b-222222')}`,
              'branch refs/heads/wstack/ap/b-222222',
              '',
            ].join('\n'),
            stderr: '',
          };
        }
        if (args[0] === 'branch' && args[1] === '--list') {
          return { code: 0, stdout: 'wstack/ap/a-111111\nwstack/ap/b-222222\n', stderr: '' };
        }
        return { code: 0, stdout: '', stderr: '' };
      },
      [
        ['wstack/ap/a-111111', path.join(root, 'a-111111')],
        ['wstack/ap/b-222222', path.join(root, 'b-222222')],
      ],
    );
    const wm = new WorktreeManager({ projectRoot: PROJ, run });
    const res = await wm.cleanupAllManaged();

    expect(res.removed).toBe(2);
    const removes = calls.filter((c) => c.args[0] === 'worktree' && c.args[1] === 'remove');
    expect(removes).toHaveLength(2);
    // The main checkout must NOT be removed.
    expect(removes.some((c) => c.args.includes(path.resolve(PROJ)))).toBe(false);
    expect(calls.filter((c) => c.args[0] === 'update-ref' && c.args[2] === '-d')).toHaveLength(2);
    expect(calls.some((c) => c.args[0] === 'worktree' && c.args[1] === 'prune')).toBe(true);
  });

  it('cleanupStale() sweeps when a worktree dir is detected', async () => {
    const root = path.join(path.resolve(PROJ), '.wrongstack', 'worktrees');
    const { calls, run } = stubRunner(
      (args) => {
        if (args[0] === 'worktree' && args[1] === 'list') {
          return {
            code: 0,
            stdout: [
              `worktree ${path.resolve(PROJ)}`,
              '',
              `worktree ${path.join(root, 'a-111111')}`,
              'branch refs/heads/wstack/ap/a-111111',
              '',
            ].join('\n'),
            stderr: '',
          };
        }
        return { code: 0, stdout: '', stderr: '' };
      },
      [
        ['wstack/ap/a-111111', path.join(root, 'a-111111')],
        ['wstack/ap/b-222222', path.join(root, 'b-222222')],
      ],
    );
    const wm = new WorktreeManager({ projectRoot: PROJ, run });
    const res = await wm.cleanupStale();
    expect(res.detected).toBe(1);
    expect(calls.some((c) => c.args[0] === 'worktree' && c.args[1] === 'remove')).toBe(true);
  });

  it('cleanupStale() also detects branch-only orphans (no worktree dir)', async () => {
    const { calls, run } = stubRunner((args) => {
      // No managed worktree dirs (only the main checkout) …
      if (args[0] === 'worktree' && args[1] === 'list') {
        return { code: 0, stdout: `worktree ${path.resolve(PROJ)}\n`, stderr: '' };
      }
      // … but a dangling wstack/ap branch remains.
      if (args[0] === 'branch' && args[1] === '--list') {
        return { code: 0, stdout: 'wstack/ap/ghost-abcdef\n', stderr: '' };
      }
      return { code: 0, stdout: '', stderr: '' };
    });
    const wm = new WorktreeManager({ projectRoot: PROJ, run });
    const res = await wm.cleanupStale();
    expect(res.detected).toBe(1);
    // The sweep deletes the dangling branch.
    expect(calls.some((c) => c.args[0] === 'update-ref' && c.args[2] === '-d')).toBe(true);
  });

  it('listManaged() returns managed worktrees (with branch) + wstack/ap branches, removes nothing', async () => {
    const root = path.join(path.resolve(PROJ), '.wrongstack', 'worktrees');
    const { calls, run } = stubRunner((args) => {
      if (args[0] === 'worktree' && args[1] === 'list') {
        return {
          code: 0,
          stdout: [
            `worktree ${path.resolve(PROJ)}`,
            'HEAD aaa',
            'branch refs/heads/main',
            '',
            `worktree ${path.join(root, 'a-111111')}`,
            'HEAD bbb',
            'branch refs/heads/wstack/ap/a-111111',
            '',
          ].join('\n'),
          stderr: '',
        };
      }
      if (args[0] === 'branch' && args[1] === '--list') {
        return { code: 0, stdout: 'wstack/ap/a-111111\nwstack/ap/ghost-222222\n', stderr: '' };
      }
      return { code: 0, stdout: '', stderr: '' };
    });
    const wm = new WorktreeManager({ projectRoot: PROJ, run });
    const res = await wm.listManaged();

    // Only the managed checkout (not the main one) is returned, with its branch.
    expect(res.worktrees).toEqual([
      { dir: path.join(root, 'a-111111'), branch: 'wstack/ap/a-111111' },
    ]);
    expect(res.branches).toEqual(['wstack/ap/a-111111', 'wstack/ap/ghost-222222']);
    // Read-only: never removes/prunes.
    expect(
      calls.some(
        (c) => c.args[1] === 'remove' || c.args[1] === 'prune' || c.args[0] === 'update-ref',
      ),
    ).toBe(false);
  });

  it('removeOne() removes a managed worktree + its branch, refuses paths outside root', async () => {
    const root = path.join(path.resolve(PROJ), '.wrongstack', 'worktrees');
    const { calls, run } = stubRunner(
      () => ({ code: 0, stdout: '', stderr: '' }),
      [['wstack/ap/s1', path.join(root, 's1')]],
    );
    const wm = new WorktreeManager({ projectRoot: PROJ, run });

    const ok = await wm.removeOne(path.join(root, 's1'), 'wstack/ap/s1');
    expect(ok.removed).toBe(true);
    expect(calls.some((c) => c.args[0] === 'worktree' && c.args[1] === 'remove')).toBe(true);
    expect(calls.some((c) => c.args[0] === 'update-ref' && c.args[2] === '-d')).toBe(true);

    // A path outside the worktrees root is refused without any git remove.
    calls.length = 0;
    const bad = await wm.removeOne(path.resolve(PROJ), 'main');
    expect(bad.removed).toBe(false);
    expect(calls.some((c) => c.args[1] === 'remove')).toBe(false);
  });

  it('removeBranch() deletes one managed branch and refuses anything else', async () => {
    const { calls, run } = stubRunner((args) =>
      args[3] === 'refs/heads/wstack/ap/busy'
        ? { code: 1, stdout: '', stderr: "error: cannot delete branch 'wstack/ap/busy'" }
        : { code: 0, stdout: '', stderr: '' },
    );
    const wm = new WorktreeManager({ projectRoot: PROJ, run });

    expect(await wm.removeBranch('wstack/ap/ghost-1')).toEqual({ removed: true });
    expect(calls.find((c) => c.args[0] === 'update-ref')?.args).toEqual([
      'update-ref',
      '--no-deref',
      '-d',
      'refs/heads/wstack/ap/ghost-1',
      sourceSha,
    ]);
    expect(await wm.removeBranch('wstack/ap/busy')).toEqual({ removed: false });

    calls.length = 0;
    expect(await wm.removeBranch('main')).toEqual({ removed: false });
    expect(await wm.removeBranch('--force')).toEqual({ removed: false });
    expect(calls).toEqual([]);

    const throwing = new WorktreeManager({
      projectRoot: PROJ,
      run: async () => {
        throw new Error('spawn git ENOENT');
      },
    });
    expect(await throwing.removeBranch('wstack/ap/x')).toEqual({ removed: false });
  });

  it('mergeBranch() squash-merges + commits on success', async () => {
    const { calls, run } = stubRunner((args) =>
      args[0] === 'rev-parse'
        ? { code: 0, stdout: 'main\n', stderr: '' }
        : { code: 0, stdout: '', stderr: '' },
    );
    const wm = new WorktreeManager({ projectRoot: PROJ, run });
    const res = await wm.mergeBranch('wstack/ap/s1', 'main');
    expect(res.ok).toBe(true);
    expect(calls.some((c) => c.args.includes('merge') && c.args.includes('--squash'))).toBe(true);
    expect(calls.some((c) => c.args.includes('commit'))).toBe(true);
  });

  it('mergeBranch() refuses on a dirty base tree (no merge attempted)', async () => {
    const { calls, run } = stubRunner((args) =>
      args[0] === 'status'
        ? { code: 0, stdout: ' M f.ts\n', stderr: '' }
        : { code: 0, stdout: '', stderr: '' },
    );
    const wm = new WorktreeManager({ projectRoot: PROJ, run });
    const res = await wm.mergeBranch('wstack/ap/s1', 'main');
    expect(res.ok).toBe(false);
    expect(res.reason).toMatch(/uncommitted/i);
    expect(calls.some((c) => c.args.includes('merge'))).toBe(false);
  });

  it('merge() refuses on a dirty base tree before checkout or squash merge', async () => {
    const events: string[] = [];
    const fakeBus = { emit: (name: string) => events.push(name) } as any;
    const { calls, run } = stubRunner((args) => {
      if (args[0] === 'rev-parse') return { code: 0, stdout: 'main\n', stderr: '' };
      if (args[0] === 'status') return { code: 0, stdout: ' M f.ts\n', stderr: '' };
      return { code: 0, stdout: '', stderr: '' };
    });
    const wm = new WorktreeManager({ projectRoot: PROJ, events: fakeBus, run });
    const h = await wm.allocate('p', { slugHint: 'dirty' });
    const res = await wm.merge(h, { squash: true });

    expect(res.ok).toBe(false);
    expect(res.stderr).toMatch(/uncommitted/i);
    expect(h.status).toBe('failed');
    expect(events).toContain('worktree.failed');
    expect(calls.some((c) => c.args[0] === 'checkout')).toBe(false);
    expect(calls.some((c) => c.args.includes('merge'))).toBe(false);
  });

  it('merge() names conflicted files by their markers when git reports none', async () => {
    // The shape Linux CI produces: a failed squash merge whose output carries
    // no CONFLICT line and whose index lists nothing unmerged.
    await fs.mkdir(PROJ, { recursive: true });
    await fs.writeFile(path.join(PROJ, 'seed.txt'), 'a\n<<<<<<< HEAD\nb\n=======\nc\n>>>>>>> x\n');
    await fs.writeFile(path.join(PROJ, 'clean.txt'), 'Title\n=======\n');
    try {
      const { run } = stubRunner((args) => {
        if (args[0] === 'rev-parse') return { code: 0, stdout: 'main\n', stderr: '' };
        if (args.includes('merge')) return { code: 1, stdout: '', stderr: 'merge failed' };
        if (args[0] === 'diff' && args.includes('HEAD')) {
          return { code: 0, stdout: 'seed.txt\0clean.txt\0', stderr: '' };
        }
        return { code: 0, stdout: '', stderr: '' };
      });
      const wm = new WorktreeManager({
        projectRoot: PROJ,
        run: async (args, cwd) => {
          if (args.includes('merge') && args.includes('--squash')) {
            await fs.mkdir(cwd, { recursive: true });
            for (const file of ['seed.txt', 'clean.txt']) {
              await fs.copyFile(path.join(PROJ, file), path.join(cwd, file));
            }
          }
          if (
            args[1] === 'remove' &&
            args[4]?.startsWith(path.join(PROJ, '.wrongstack', 'worktrees', '.integration-'))
          ) {
            await fs.rm(args[4], { recursive: true, force: true });
          }
          return run(args, cwd);
        },
      });
      const h = await wm.allocate('p', { slugHint: 'marker-fallback' });
      const res = await wm.merge(h, { squash: true });

      expect(res.ok).toBe(false);
      expect(res.conflict).toBe(true);
      expect(res.conflictFiles).toEqual(['seed.txt']);
      expect(h.status).toBe('needs-review');
    } finally {
      await fs.rm(path.join(PROJ, 'seed.txt'), { force: true });
      await fs.rm(path.join(PROJ, 'clean.txt'), { force: true });
    }
  });

  it('merge() fails without calling the resolver when git failed but nothing conflicts', async () => {
    const { calls, run } = stubRunner((args) => {
      if (args[0] === 'rev-parse') return { code: 0, stdout: 'main\n', stderr: '' };
      if (args.includes('merge')) {
        return { code: 128, stdout: '', stderr: 'Committer identity unknown' };
      }
      return { code: 0, stdout: '', stderr: '' };
    });
    const wm = new WorktreeManager({ projectRoot: PROJ, run });
    const h = await wm.allocate('p', { slugHint: 'no-conflict-fail' });
    let resolverCalled = false;
    const res = await wm.merge(h, {
      squash: true,
      resolve: async () => {
        resolverCalled = true;
        return true;
      },
    });

    expect(resolverCalled).toBe(false);
    expect(res.ok).toBe(false);
    expect(res.conflict).toBeUndefined();
    expect(h.status).toBe('failed');
    expect(calls.some((c) => c.args[0] === 'add')).toBe(false);
    expect(calls.some((c) => c.args[0] === 'reset')).toBe(false);
    expect(
      calls.some((c) => c.args[1] === 'remove' && c.args.at(-1)?.includes('.integration-')),
    ).toBe(true);
  });

  it('mergeBranch() aborts cleanly on conflict and reports paths', async () => {
    const { calls, run } = stubRunner((args) => {
      if (args.includes('merge')) {
        return { code: 1, stdout: 'CONFLICT (content): Merge conflict in db.sql\n', stderr: '' };
      }
      return { code: 0, stdout: '', stderr: '' };
    });
    const wm = new WorktreeManager({ projectRoot: PROJ, run });
    const res = await wm.mergeBranch('wstack/ap/s1', 'main');
    expect(res.ok).toBe(false);
    expect(res.conflict).toBe(true);
    expect(res.conflictFiles).toContain('db.sql');
    // Discard the detached checkout instead of resetting the destination.
    expect(calls.some((c) => c.args[0] === 'reset')).toBe(false);
    expect(
      calls.some((c) => c.args[1] === 'remove' && c.args.at(-1)?.includes('.integration-')),
    ).toBe(true);
  });

  it('diffSummary() parses numstat + commit count', async () => {
    const { run } = stubRunner((args) => {
      // -z keeps non-ASCII names unquoted; a rename names its old and new
      // paths in the two fields after an empty path.
      if (args[0] === 'diff' && args.includes('--numstat') && args.includes('-z')) {
        return {
          code: 0,
          stdout: '4\t1\tsrc/a.ts\0-\t-\timg.png\x002\t0\t\0old.ts\0şema.ts\0',
          stderr: '',
        };
      }
      if (args[0] === 'rev-list') return { code: 0, stdout: '3\n', stderr: '' };
      if (args[0] === 'rev-parse') return { code: 0, stdout: 'main\n', stderr: '' };
      return { code: 0, stdout: '', stderr: '' };
    });
    const wm = new WorktreeManager({ projectRoot: PROJ, run });
    const s = await wm.diffSummary('/proj/.wrongstack/worktrees/s1', 'main');
    expect(s.insertions).toBe(6);
    expect(s.deletions).toBe(1);
    expect(s.files.map((f) => f.path)).toEqual(['src/a.ts', 'img.png', 'şema.ts']);
    expect(s.commits).toBe(3);
  });

  it('cleanupStale() is a no-op when nothing is managed', async () => {
    const { calls, run } = stubRunner((args) => {
      if (args[0] === 'worktree' && args[1] === 'list') {
        return { code: 0, stdout: `worktree ${path.resolve(PROJ)}\n`, stderr: '' };
      }
      return { code: 0, stdout: '', stderr: '' };
    });
    const wm = new WorktreeManager({ projectRoot: PROJ, run });
    const res = await wm.cleanupStale();
    expect(res).toEqual({ removed: 0, detected: 0 });
    expect(calls.some((c) => c.args[0] === 'worktree' && c.args[1] === 'remove')).toBe(false);
  });

  it('revertCommits() reverts each sha newest→oldest on the base branch', async () => {
    const { calls, run } = stubRunner(() => ({ code: 0, stdout: '', stderr: '' }));
    const wm = new WorktreeManager({ projectRoot: PROJ, run });
    const res = await wm.revertCommits('main', ['old', 'mid', 'new']);

    expect(res).toEqual({ ok: true, reverted: 3 });
    const reverts = calls.filter((c) => c.args.includes('revert')).map((c) => c.args.at(-1));
    expect(reverts).toEqual(['new', 'mid', 'old']); // reverse landing order
    expect(calls.some((c) => c.args[0] === 'checkout' && c.args[1] === 'main')).toBe(true);
  });

  it('revertCommits() refuses on a dirty working tree', async () => {
    const { calls, run } = stubRunner((args) =>
      args[0] === 'status'
        ? { code: 0, stdout: ' M file.ts\n', stderr: '' }
        : { code: 0, stdout: '', stderr: '' },
    );
    const wm = new WorktreeManager({ projectRoot: PROJ, run });
    const res = await wm.revertCommits('main', ['a']);
    expect(res.ok).toBe(false);
    expect(res.reason).toMatch(/uncommitted/i);
    expect(calls.some((c) => c.args.includes('revert'))).toBe(false);
  });

  it('revertCommits() aborts on a conflicting revert and reports the sha', async () => {
    const { calls, run } = stubRunner((args) => {
      if (args.includes('revert') && args.at(-1) === 'bad') {
        return { code: 1, stdout: '', stderr: 'CONFLICT' };
      }
      return { code: 0, stdout: '', stderr: '' };
    });
    const wm = new WorktreeManager({ projectRoot: PROJ, run });
    const res = await wm.revertCommits('main', ['bad']);
    expect(res.ok).toBe(false);
    expect(res.reason).toMatch(/revert of bad/);
    expect(calls.some((c) => c.args[0] === 'revert' && c.args[1] === '--abort')).toBe(true);
  });

  it('revertCommits() with no shas is a no-op success', async () => {
    const { run } = stubRunner();
    const wm = new WorktreeManager({ projectRoot: PROJ, run });
    expect(await wm.revertCommits('main', [])).toEqual({
      ok: true,
      reverted: 0,
      reason: 'nothing to revert',
    });
  });

  it('revertCommits() is not blocked by untracked files (??) in the working tree (F626)', async () => {
    const { calls, run } = stubRunner((args) =>
      args[0] === 'status'
        ? { code: 0, stdout: '?? .wrongstack/\n?? verify-artifact.log\n', stderr: '' }
        : { code: 0, stdout: '', stderr: '' },
    );
    const wm = new WorktreeManager({ projectRoot: PROJ, run });
    const res = await wm.revertCommits('main', ['sha-old', 'sha-new']);
    expect(res).toEqual({ ok: true, reverted: 2 });
    const reverts = calls.filter((c) => c.args.includes('revert')).map((c) => c.args.at(-1));
    expect(reverts).toEqual(['sha-new', 'sha-old']);
  });

  it('concurrent allocate() while git worktree add is in flight waits for completion before returning active handle (F627)', async () => {
    let releaseAdd!: () => void;
    const addGate = new Promise<void>((resolve) => {
      releaseAdd = resolve;
    });
    let addStarted!: () => void;
    const addStartedPromise = new Promise<void>((resolve) => {
      addStarted = resolve;
    });
    let addCount = 0;

    const wm = new WorktreeManager({
      projectRoot: PROJ,
      run: async (args) => {
        if (args[0] === 'rev-parse') return { code: 0, stdout: 'main\n', stderr: '' };
        if (args[0] === 'worktree' && args[1] === 'add') {
          addCount++;
          addStarted();
          await addGate;
        }
        return { code: 0, stdout: '', stderr: '' };
      },
    });

    const first = wm.allocate('same-owner', { slugHint: 'inflight' });
    await addStartedPromise;

    let secondStatus: string | undefined;
    const second = wm.allocate('same-owner', { slugHint: 'inflight' }).then((h) => {
      secondStatus = h.status;
      return h;
    });

    await Promise.resolve();
    expect(secondStatus).toBeUndefined();

    releaseAdd();
    const [h1, h2] = await Promise.all([first, second]);
    expect(h1.id).toBe(h2.id);
    expect(secondStatus).toBe('active');
    expect(addCount).toBe(1);
  });
});
