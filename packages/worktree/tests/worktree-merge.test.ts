import { spawnSync } from 'node:child_process';
import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import { EventBus } from '@wrongstack/contracts/kernel/events';
import {
  normalizeWorktreeEvent,
  projectWorktreeTimeline,
  WORKTREE_EVENT_NAMES,
  type WorktreeTimelineEvent,
} from '@wrongstack/contracts/types/worktree-timeline';
import { describe, expect, it } from 'vitest';
import { WorktreeManager } from '../src/worktree-manager.js';
import { GIT_ENV, gitAvailable, makeRepo, PROJ, stubRunner } from './manager-fixtures.js';
describe.skipIf(!gitAvailable)('WorktreeManager (real repo)', () => {
  // #249: git merge on Windows CI can behave differently with auto-crlf and
  // other git-config defaults, causing the merge to succeed (no conflict)
  // instead of leaving markers. Skip on Windows until the root cause is found.
  it.skipIf(process.platform === 'win32')(
    'resolve callback that leaves markers → aborts to needs-review (never commits)',
    async () => {
      const base = await makeRepo();
      try {
        const wm = new WorktreeManager({ projectRoot: base });
        const h = await wm.allocate('p', { slugHint: 'resolve-bad' });

        await fs.writeFile(path.join(h.dir, 'seed.txt'), 'line1\nWORKTREE\nline3\n');
        await wm.commitAll(h, 'edit on branch');
        await fs.writeFile(path.join(base, 'seed.txt'), 'line1\nBASE\nline3\n');
        spawnSync('git', ['-C', base, 'commit', '-aqm', 'edit on base'], {
          stdio: 'ignore',
          env: GIT_ENV,
        });

        // Resolver claims success but leaves the conflict markers in place.
        // The resolver WRITES the markers itself rather than relying on merge
        // leftovers: decisive-arm evidence (run 31831273637) showed a Linux
        // runner entering the conflict branch with both probes empty AND no
        // markers anywhere in the tree (git auto-resolved), which made the
        // "leaves markers" premise runner-dependent and the test flaky.
        // Writing them makes the premise hold on every runner shape.
        let resolverConflictFiles: string[] | null = null;
        const m = await wm.merge(h, {
          squash: true,
          resolve: async ({ conflictFiles, cwd }) => {
            resolverConflictFiles = conflictFiles;
            await fs.writeFile(
              path.join(cwd, 'seed.txt'),
              'line1\n<<<<<<< HEAD\nBASE\n=======\nWORKTREE\n>>>>>>> wstack/ap/resolve-bad\nline3\n',
            );
            return true;
          },
        });

        if (m.ok) {
          // Fourth capture round (after 1d51da80e, de7bb9be8, 51a4ca708 and
          // the disproven 31825862195 evidence gate, reverted in b6b002492).
          // The prior arm could not distinguish the tolerance escape
          // (resolver ran, staged nothing, "nothing to commit" was tolerated)
          // from a genuinely clean merge — this one can.
          const diag = spawnSync('git', ['-C', base, 'log', '-3', '--oneline'], {
            encoding: 'utf8',
            env: GIT_ENV,
          });
          const probe = spawnSync('git', ['-C', base, 'diff', '--name-only', '--diff-filter=U'], {
            encoding: 'utf8',
            env: GIT_ENV,
          });
          const committedSeed = await fs
            .readFile(path.join(base, 'seed.txt'), 'utf8')
            .catch(() => '<unreadable>');
          throw new Error(
            `merge returned ok:true — decisive arm fired. ` +
              `resolverConflictFiles: ${JSON.stringify(resolverConflictFiles)} ` +
              `(null = resolver never called → clean-merge escape; ` +
              `[] = conflict path with empty probe → tolerance escape; ` +
              `seed.txt = marker scan missed known files); ` +
              `result: ok=${m.ok} conflict=${String(m.conflict)} resolved=${String(m.resolved)}; ` +
              `unmerged probe now: [${probe.stdout.trim()}]; ` +
              `committed seed.txt still has markers: ${/<{7}(?: |$)|>{7}(?: |$)/m.test(committedSeed)}; ` +
              `recent history:\n${diag.stdout}`,
          );
        }

        expect(m.ok).toBe(false);
        expect(m.conflict).toBe(true);
        expect(m.resolved).toBeFalsy();
        expect(h.status).toBe('needs-review');
        // base HEAD is still the pre-merge commit (nothing was committed)
        const head = spawnSync('git', ['-C', base, 'log', '-1', '--pretty=%s'], {
          encoding: 'utf8',
          env: GIT_ENV,
        });
        expect(head.stdout.trim()).toBe('edit on base');
      } finally {
        await fs.rm(base, { recursive: true, force: true });
      }
    },
    120_000,
  );

  // Regression: `hasConflictMarkers` used a regex that matched any line
  // consisting of 7+ `=` characters. Markdown setext-heading underlines
  // (`Heading\n=======\n`) satisfy that pattern, so a legitimately-
  // resolved worktree that staged a markdown file with a setext heading
  // would be flagged as having conflict markers and discarded. The
  // tighter predicate requires the `=======` line to be preceded by a
  // `<<<<<<<` or `|||||||` line within the same file — i.e. only the
  // middle divider of an actual conflict block counts.
  it('hasConflictMarkers returns false for a file with a markdown setext heading (======= underline, no <<<<<<< or ||||||| above)', async () => {
    const base = await makeRepo();
    try {
      const wm = new WorktreeManager({ projectRoot: base });
      const h = await wm.allocate('p', { slugHint: 'setext-fp' });

      // Stage a markdown file with a setext heading whose underline is
      // 7+ `=` chars. The first character above the underline is
      // ordinary text (the heading), NOT a `<<<<<<<` or `|||||||` marker.
      await fs.writeFile(
        path.join(h.dir, 'doc.md'),
        '# Overview\nSection\n========\n\nBody text.\n',
      );
      await wm.commitAll(h, 'add doc with setext heading');

      // Drive the post-merge path: a successful squash merge of a
      // clean worktree must land on base. If `hasConflictMarkers` were
      // false-positive on the setext underline, it would treat the
      // resolution as still conflicted and abort to needs-review.
      const m = await wm.merge(h, { squash: true });
      expect(m.ok).toBe(true);
      expect(m.conflict).toBeFalsy();
      expect(h.status).toBe('merged');
    } finally {
      await fs.rm(base, { recursive: true, force: true });
    }
  }, 120_000);

  // With an untracked file in the base tree (the worktrees' own `.wrongstack/`
  // unless the project ignores it) git reports an empty commit as "nothing
  // ADDED to commit but untracked files present". Only "nothing to commit"
  // was accepted, so an already-landed change failed the handle and a
  // keep-base resolution was parked needs-review.
  it('an empty squash with untracked files present still merges', async () => {
    const base = await makeRepo();
    try {
      const wm = new WorktreeManager({ projectRoot: base });
      const h = await wm.allocate('p', { slugHint: 'already-landed' });
      await fs.writeFile(path.join(h.dir, 'seed.txt'), 'changed\n');
      await wm.commitAll(h, 'worker change');
      await fs.writeFile(path.join(base, 'seed.txt'), 'changed\n');
      spawnSync('git', ['-C', base, 'commit', '-q', '-am', 'same change on base'], {
        env: GIT_ENV,
      });
      await fs.writeFile(path.join(base, 'scratch.log'), 'untracked\n');

      const m = await wm.merge(h, { squash: true });
      expect(m.ok).toBe(true);
      expect(h.status).toBe('merged');
    } finally {
      await fs.rm(base, { recursive: true, force: true });
    }
  }, 120_000);

  // `git diff --name-only` without -z C-quotes non-ASCII names, so the
  // resolver was ALSO handed `"\305\237ema.ts"` as a path: unwritable on
  // Windows (merge refused), a junk file staged and committed on POSIX.
  it('hands the resolver real non-ASCII conflict paths', async () => {
    const base = await makeRepo();
    try {
      const name = 'şema.ts';
      // Publication checks out the commit, so pin LF regardless of the host's core.autocrlf.
      await fs.writeFile(path.join(base, '.gitattributes'), '*.ts text eol=lf\n');
      await fs.writeFile(path.join(base, name), 'base\n');
      spawnSync('git', ['-C', base, 'add', '-A'], { env: GIT_ENV });
      spawnSync('git', ['-C', base, 'commit', '-q', '-m', 'add'], { env: GIT_ENV });
      const wm = new WorktreeManager({ projectRoot: base });
      const h = await wm.allocate('p', { slugHint: 'non-ascii' });
      await fs.writeFile(path.join(h.dir, name), 'theirs\n');
      await wm.commitAll(h, 'worker change');
      await fs.writeFile(path.join(base, name), 'ours\n');
      spawnSync('git', ['-C', base, 'commit', '-q', '-am', 'base change'], { env: GIT_ENV });

      let seen: string[] = [];
      const m = await wm.merge(h, {
        squash: true,
        resolve: async ({ conflictFiles, cwd }) => {
          seen = conflictFiles;
          for (const f of conflictFiles) await fs.writeFile(path.join(cwd, f), 'resolved\n');
          return true;
        },
      });
      expect(seen).toEqual([name]);
      expect(m.ok).toBe(true);
      expect(await fs.readFile(path.join(base, name), 'utf8')).toBe('resolved\n');
    } finally {
      await fs.rm(base, { recursive: true, force: true });
    }
  }, 120_000);

  it('a resolution that keeps the base side verbatim still merges', async () => {
    const base = await makeRepo();
    try {
      const wm = new WorktreeManager({ projectRoot: base });
      const h = await wm.allocate('p', { slugHint: 'keep-base' });
      await fs.writeFile(path.join(h.dir, 'seed.txt'), 'theirs\n');
      await wm.commitAll(h, 'worker change');
      await fs.writeFile(path.join(base, 'seed.txt'), 'ours\n');
      spawnSync('git', ['-C', base, 'commit', '-q', '-am', 'base change'], { env: GIT_ENV });

      const m = await wm.merge(h, {
        squash: true,
        resolve: async ({ cwd }) => {
          await fs.writeFile(path.join(cwd, 'seed.txt'), 'ours\n');
          return true;
        },
      });
      expect(m.ok).toBe(true);
      expect(h.status).toBe('merged');
      expect(await fs.readFile(path.join(base, 'seed.txt'), 'utf8')).toBe('ours\n');
    } finally {
      await fs.rm(base, { recursive: true, force: true });
    }
  }, 120_000);

  // Hooks live in the common git dir, so a repo's lint-staged/husky hook runs
  // for commits inside the managed worktrees too.
  async function installPreCommitHook(base: string, body: string): Promise<void> {
    const hook = path.join(base, '.git', 'hooks', 'pre-commit');
    await fs.mkdir(path.dirname(hook), { recursive: true });
    await fs.writeFile(hook, `#!/bin/sh\n${body}\n`, { mode: 0o755 });
  }

  it('commitAll reports a hook-refused commit as an error, not as "nothing to commit"', async () => {
    const base = await makeRepo();
    try {
      await installPreCommitHook(base, 'echo "lint failed" >&2\nexit 1');
      const wm = new WorktreeManager({ projectRoot: base });
      const h = await wm.allocate('p', { slugHint: 'hooked' });
      await fs.writeFile(path.join(h.dir, 'feature.txt'), 'work\n');

      const c = await wm.commitAll(h, 'worker change');
      expect(c.committed).toBe(false);
      expect(c.error).toContain('lint failed');
      expect(h.status).toBe('failed');
    } finally {
      await fs.rm(base, { recursive: true, force: true });
    }
  }, 120_000);

  // The Goal/SDD sequence is commitAll → merge → release(keep: !ok). A refused
  // commit made the squash an empty "success" and release force-removed the
  // checkout holding the only copy of the work.
  it('merge refuses a worktree with uncommitted work, so release keeps it', async () => {
    const base = await makeRepo();
    try {
      await installPreCommitHook(
        base,
        'git diff --cached --name-only | grep -q feature.txt && { echo "lint failed" >&2; exit 1; }\nexit 0',
      );
      const wm = new WorktreeManager({ projectRoot: base });
      const h = await wm.allocate('p', { slugHint: 'unsaved' });
      await fs.writeFile(path.join(h.dir, 'feature.txt'), 'agent work\n');
      await wm.commitAll(h, 'worker change');

      const m = await wm.merge(h, { squash: true });
      expect(m.ok).toBe(false);
      expect(m.stderr).toContain('uncommitted changes');
      await wm.release(h, { keep: !m.ok });
      expect(wm.get('p')).toBe(h);
      expect(await fs.readFile(path.join(h.dir, 'feature.txt'), 'utf8')).toBe('agent work\n');
    } finally {
      await fs.rm(base, { recursive: true, force: true });
    }
  }, 120_000);

  it('a hook-refused squash commit rolls base back (merge and mergeBranch)', async () => {
    const base = await makeRepo();
    try {
      const wm = new WorktreeManager({ projectRoot: base });
      const h = await wm.allocate('p', { slugHint: 'refused' });
      await fs.writeFile(path.join(h.dir, 'seed.txt'), 'changed\n');
      expect((await wm.commitAll(h, 'worker change')).committed).toBe(true);
      // Installed after the worktree commit, so only the squash on base is refused.
      await installPreCommitHook(base, 'echo "hook says no" >&2\nexit 1');
      const status = () =>
        spawnSync('git', ['-C', base, 'status', '--porcelain', '--untracked-files=no'], {
          encoding: 'utf8',
        }).stdout;

      const viaBranch = await wm.mergeBranch(h.branch);
      expect(viaBranch.ok).toBe(false);
      expect(viaBranch.reason).toContain('hook says no');
      expect(status()).toBe('');

      const viaHandle = await wm.merge(h, { squash: true });
      expect(viaHandle.ok).toBe(false);
      expect(status()).toBe('');
      // Nothing left staged on base, so a retry is not blocked by "uncommitted changes".
      expect((await wm.mergeBranch(h.branch)).reason).toContain('hook says no');
    } finally {
      await fs.rm(base, { recursive: true, force: true });
    }
  }, 120_000);

  it('emits a timestamped lifecycle the timeline projects into working → queued → merging', async () => {
    const base = await makeRepo();
    try {
      const events = new EventBus();
      const seen: WorktreeTimelineEvent[] = [];
      for (const name of WORKTREE_EVENT_NAMES) {
        events.on(name, (p) => {
          const e = normalizeWorktreeEvent(name, p, -1);
          if (e) seen.push(e);
        });
      }
      const wm = new WorktreeManager({ projectRoot: base, events, sessionId: 'sess-1' });
      const h = await wm.allocate('p', { slugHint: 'timeline' });
      await fs.writeFile(path.join(h.dir, 'new.txt'), 'hello\n');
      await wm.commitAll(h, 'work');
      expect((await wm.merge(h, { squash: true })).ok).toBe(true);
      await wm.release(h, { keep: false });

      expect(seen.map((e) => e.kind)).toEqual([
        'allocated',
        'committed',
        'merging',
        'merged',
        'released',
      ]);
      // Stamped by the manager (never the -1 fallback), monotonic, session-tagged.
      for (const [i, e] of seen.entries()) {
        expect(e.at).toBeGreaterThan(0);
        if (i > 0) expect(e.at).toBeGreaterThanOrEqual(seen[i - 1]!.at);
        expect(e.sessionId).toBe('sess-1');
      }
      const lane = projectWorktreeTimeline(seen, { now: Date.now() }).lanes[0]!;
      expect(lane.outcome).toBe('merged');
      expect(lane.segments.map((s) => s.phase)).toEqual(['working', 'queued', 'merging']);
    } finally {
      await fs.rm(base, { recursive: true, force: true });
    }
  }, 120_000);

  it('a hook-refused commit emits failed with stage "commit"', async () => {
    const base = await makeRepo();
    try {
      await installPreCommitHook(base, 'exit 1');
      const events = new EventBus();
      const failed: Array<{ stage?: string | undefined }> = [];
      events.on('worktree.failed', (p) => failed.push(p));
      const wm = new WorktreeManager({ projectRoot: base, events });
      const h = await wm.allocate('p', { slugHint: 'staged-fail' });
      await fs.writeFile(path.join(h.dir, 'x.txt'), 'x\n');
      await wm.commitAll(h, 'work');
      expect(failed.map((f) => f.stage)).toEqual(['commit']);
    } finally {
      await fs.rm(base, { recursive: true, force: true });
    }
  }, 120_000);

  it('mergeBranch is not blocked by untracked files on base', async () => {
    const base = await makeRepo();
    try {
      const wm = new WorktreeManager({ projectRoot: base });
      const h = await wm.allocate('p', { slugHint: 'untracked-base' });
      await fs.writeFile(path.join(h.dir, 'new.txt'), 'hello\n');
      await wm.commitAll(h, 'worker change');
      await fs.writeFile(path.join(base, 'scratch.log'), 'untracked\n');

      expect(await wm.mergeBranch(h.branch)).toEqual({ ok: true });
      expect(await fs.readFile(path.join(base, 'scratch.log'), 'utf8')).toBe('untracked\n');
    } finally {
      await fs.rm(base, { recursive: true, force: true });
    }
  }, 120_000);

  it('merge refuses an unreadable worktree status before checkout', async () => {
    const calls: string[][] = [];
    const { run } = stubRunner((args) => {
      calls.push(args);
      if (args[0] === 'rev-parse') return { code: 0, stdout: 'main\n', stderr: '' };
      if (args[0] === 'status' && !args.includes('--untracked-files=no')) {
        return { code: 128, stdout: '', stderr: 'fatal: not a git repository' };
      }
      return { code: 0, stdout: '', stderr: '' };
    });
    const wm = new WorktreeManager({ projectRoot: PROJ, run });
    const h = await wm.allocate('owner', { slugHint: 'wt-status' });
    calls.length = 0;
    const merged = await wm.merge(h);
    expect(merged.ok).toBe(false);
    expect(merged.stderr).toContain('could not read worktree status');
    expect(calls.some((args) => args[0] === 'checkout')).toBe(false);
    expect(h.status).toBe('failed');
  });

  it('merge refuses an unreadable base status before checkout', async () => {
    const calls: string[][] = [];
    const { run } = stubRunner((args) => {
      calls.push(args);
      if (args[0] === 'rev-parse') return { code: 0, stdout: 'main\n', stderr: '' };
      if (args[0] === 'status' && args.includes('--untracked-files=no')) {
        return { code: 128, stdout: '', stderr: 'fatal: unable to read index' };
      }
      return { code: 0, stdout: '', stderr: '' };
    });
    const wm = new WorktreeManager({ projectRoot: PROJ, run });
    const h = await wm.allocate('owner', { slugHint: 'base-status' });
    calls.length = 0;
    const merged = await wm.merge(h);
    expect(merged.ok).toBe(false);
    expect(merged.stderr).toContain('could not read working tree status');
    expect(calls.some((args) => args[0] === 'checkout')).toBe(false);
    expect(h.status).toBe('failed');
  });

  it('revertCommits refuses an unreadable status before checkout', async () => {
    const calls: string[][] = [];
    const { run } = stubRunner((args) => {
      calls.push(args);
      if (args[0] === 'status') {
        return { code: 128, stdout: '', stderr: 'fatal: not a git repository' };
      }
      return { code: 0, stdout: '', stderr: '' };
    });
    const wm = new WorktreeManager({ projectRoot: PROJ, run });
    const reverted = await wm.revertCommits('main', ['a'.repeat(40)]);
    expect(reverted).toEqual({
      ok: false,
      reverted: 0,
      reason: 'could not read working tree status — commit or stash first',
    });
    expect(calls.some((args) => args[0] === 'checkout')).toBe(false);
    expect(calls.some((args) => args.includes('revert'))).toBe(false);
  });
});
