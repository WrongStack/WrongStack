import { execFileSync } from 'node:child_process';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import * as path from 'node:path';
import { expect, it, vi } from 'vitest';
import { AgoraLedger } from '../src/agora/ledger.js';
import { AgoraWork } from '../src/agora/work.js';

it('publishes the three leased paths after a context reset, never adopting the peer edit', async () => {
  const tmp = path.resolve('.temp_files');
  await mkdir(tmp, { recursive: true });
  const base = await mkdtemp(path.join(tmp, 'agora-session-'));
  const controller = new AbortController();
  try {
    const shared = path.join(base, 'shared');
    const remote = path.join(base, 'origin.git');
    const state = path.join(base, 'state');
    const git = (...args: string[]) =>
      execFileSync('git', args, { cwd: shared, encoding: 'utf8' }).trim();
    await mkdir(shared);
    git('init', '-b', 'main');
    git('init', '--bare', remote);
    git('config', 'user.name', 'Agora fixture');
    git('config', 'user.email', 'agora@example.invalid');
    const files = ['auth-notes.txt', 'second.txt', 'third.txt'];
    for (const file of [...files, 'peer.txt']) await writeFile(path.join(shared, file), 'base\n');
    git('add', '.');
    git('commit', '-m', 'base');
    git('remote', 'add', 'origin', remote);
    git('push', '-u', 'origin', 'main');
    await writeFile(path.join(shared, 'peer.txt'), 'peer work\n');
    const mesh = vi.fn(async (name: string, args: Record<string, unknown>) => {
      if (name === 'lease_acquire') {
        expect(args).toEqual({
          paths: [expect.any(String)],
          ttl_s: expect.any(Number),
          reason: expect.any(String),
        });
        return { lease_id: `lease:${JSON.stringify(args.paths)}` };
      }
      if (name === 'send_message') {
        expect(args).toEqual({
          to: 'leader',
          body: expect.stringContaining('Reply exactly approve'),
        });
      }
      return { ok: true };
    });
    const { signal } = controller;
    const context = {} as Parameters<ReturnType<AgoraWork['tool']>['execute']>[1];
    const ledger = new AgoraLedger(state, 'test-run', shared);
    const work = new AgoraWork(shared, ledger, mesh);
    const callWork = (input: unknown) => work.tool().execute(input, context, { signal });
    await expect(work.edit(files.slice(0, 1), async () => {}, signal)).rejects.toThrow('Claim');
    await callWork({ action: 'claim', cardId: 'ticket-1' });
    await expect(callWork({ action: 'lease', path: 'peer.txt' })).rejects.toThrow('unconfirmed');
    for (const file of files) {
      await callWork({ action: 'lease', path: file });
      await work.edit([file], () => writeFile(path.join(shared, file), `ours:${file}\n`), signal);
    }
    const resetLedger = new AgoraLedger(state, 'test-run', shared);
    const reset = new AgoraWork(shared, resetLedger, mesh, () => 'leader');
    const call = (input: unknown) => reset.tool().execute(input, context, { signal });
    expect(await call({ action: 'status' })).toMatchObject({
      ownPaths: files,
      unconfirmedPaths: ['peer.txt'],
    });
    const draft = await call({ action: 'prepare', message: 'Ship three leased edits' });
    expect(draft).toMatchObject({ sha: expect.any(String), reviewRequired: true });
    if (!draft || typeof draft !== 'object' || !('sha' in draft) || typeof draft.sha !== 'string')
      throw new Error('Missing prepared SHA');
    expect((await resetLedger.read()).pushedCommits).toEqual([]);
    const remoteBefore = git('rev-parse', 'origin/main');
    await expect(call({ action: 'push', sha: draft.sha })).rejects.toThrow('wait for approval');
    expect(git('ls-remote', 'origin', 'refs/heads/main')).toContain(remoteBefore);
    await call({ action: 'review', sha: draft.sha });
    reset.observeLeaderReply('leader', `approve ${draft.sha}`);
    const advanced = git(
      'commit-tree',
      'origin/main^{tree}',
      '-p',
      remoteBefore,
      '-m',
      'Concurrent empty commit',
    );
    git('push', 'origin', `${advanced}:refs/heads/main`);
    await expect(call({ action: 'push', sha: draft.sha })).rejects.toMatchObject({
      code: 'origin-advanced',
    });
    expect((await resetLedger.read()).pushedCommits).toEqual([]);
    expect(Object.keys((await resetLedger.read()).leases).sort()).toEqual(files);
    const retry = await call({ action: 'prepare', message: 'Ship against new remote tip' });
    if (!retry || typeof retry !== 'object' || !('sha' in retry) || typeof retry.sha !== 'string')
      throw new Error('Missing retry SHA');
    const sha = retry.sha;
    await call({ action: 'review', sha });
    reset.observeLeaderReply('peer', `approve ${sha}`);
    await expect(call({ action: 'push', sha })).rejects.toThrow('wait for approval');
    reset.observeLeaderReply('leader', `approve ${sha}`);
    await expect(call({ action: 'push', sha })).resolves.toMatchObject({ sha, pushed: true });
    expect(git('branch', '-r', '--contains', sha)).toContain('origin/main');
    expect(git('diff-tree', '--no-commit-id', '--name-only', '-r', sha).split(/\r?\n/)).toEqual(
      files,
    );
    expect(git('show', 'origin/main:peer.txt')).toBe('base');
    expect(await readFile(path.join(shared, 'peer.txt'), 'utf8')).toBe('peer work\n');
    expect(git('diff', '--cached', '--name-only')).toBe('');
    expect((await resetLedger.read()).leases).toEqual({});
    await call({ action: 'complete', message: 'Shipped three edits' });
    expect(mesh).toHaveBeenLastCalledWith(
      'task_complete',
      expect.objectContaining({ refs: [sha] }),
      signal,
    );
  } finally {
    controller.abort();
    // The abort is synchronous: the just-stopped work can still hold a handle
    // inside the tree, which Windows reports as EBUSY rather than removing it.
    // `rm` retries exactly those errnos, so give it room instead of failing
    // the test on cleanup.
    await rm(base, { recursive: true, force: true, maxRetries: 40, retryDelay: 250 });
  }
}, 240_000);
it('E4 publishes from an isolated export, drops idle leases and advances only clean main', async () => {
  const tmp = path.resolve('.temp_files');
  await mkdir(tmp, { recursive: true });
  const base = await mkdtemp(path.join(tmp, 'agora-private-'));
  let root: string | undefined;
  try {
    const shared = path.join(base, 'shared');
    await mkdir(shared);
    const git = (...args: string[]) =>
      execFileSync('git', args, { cwd: shared, encoding: 'utf8' }).trim();
    git('init', '-b', 'main');
    git('config', 'user.name', 'Fixture');
    git('config', 'user.email', 'fixture@example.invalid');
    git('init', '--bare', path.join(base, 'origin.git'));
    git('remote', 'add', 'origin', path.join(base, 'origin.git'));
    await writeFile(path.join(shared, 'file.txt'), 'base\n');
    git('add', '.');
    git('commit', '-m', 'base');
    git('push', '-u', 'origin', 'main');
    const ledger = new AgoraLedger(path.join(base, 'state'), 'private-run', shared);
    const mesh = vi.fn(async (name: string) =>
      name === 'lease_acquire' ? { lease_id: 'fixture' } : { ok: true },
    );
    const work = new AgoraWork(shared, ledger, mesh);
    const tool = work.tool();
    // Not a deadline: an abort during `push` is swallowed and reads as
    // `advanced: false`, so a busy machine looked like a wrong result.
    const { signal } = new AbortController();
    const call = (input: unknown) =>
      tool.execute(input, {} as Parameters<typeof tool.execute>[1], { signal });
    await call({ action: 'claim', cardId: 'a' });
    const exported = await call({ action: 'export' });
    if (
      !exported ||
      typeof exported !== 'object' ||
      !('root' in exported) ||
      typeof exported.root !== 'string'
    )
      throw Error('Missing export');
    root = exported.root;
    await expect(
      work.inExport([path.join(shared, 'file.txt')], async () => 'unsafe'),
    ).rejects.toThrow('repository-relative');
    await work.inExport(['file.txt'], async (dir) =>
      writeFile(path.join(dir, 'file.txt'), 'private\n'),
    );
    await call({ action: 'lease', path: 'file.txt' });
    await work.releaseIdle(signal);
    expect((await ledger.read()).leases).toEqual({});
    await call({ action: 'lease', path: 'file.txt' });
    const draft = await call({ action: 'prepare', message: 'private' });
    if (!draft || typeof draft !== 'object' || !('sha' in draft)) throw Error('Missing draft');
    expect(await readFile(path.join(shared, 'file.txt'), 'utf8')).toBe('base\n');
    expect(await call({ action: 'push', sha: draft.sha })).toMatchObject({
      advanced: true,
      retired: true,
      outstandingLeases: [],
    });
    expect(git('show', 'HEAD:file.txt')).toBe('private');
  } finally {
    if (
      root &&
      path.basename(root) === 'tree' &&
      path.basename(path.dirname(root)).startsWith('run-')
    )
      await rm(path.dirname(root), { recursive: true, force: true });
    await rm(base, { recursive: true, force: true });
  }
}, 120_000);
