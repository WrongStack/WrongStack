import { execFileSync } from 'node:child_process';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { handleGitHunks, partialHunk } from '../src/server/git-hunks.js';
import { handleShellGitRoute } from '../src/server/shell-git-routes.js';

it('stages and unstages only the reviewed hunk, refuses stale diffs, and keeps worktree bytes', async () => {
  const root = await mkdtemp(join(tmpdir(), 'wrongstack-hunks-'));
  const git = (...args: string[]) =>
    execFileSync('git', args, { cwd: root, encoding: 'utf8', windowsHide: true });
  const frames: { type: string; payload: Record<string, any> }[] = [];
  const ws = { readyState: 1, send: (text: string) => frames.push(JSON.parse(text)) };
  const invoke = async (type: string, payload: Record<string, unknown>, project = root) => {
    frames.length = 0;
    await handleShellGitRoute(
      ws as never,
      { type, payload: { ...payload, requestId: 'hunk-proof' } } as never,
      {
        gitHunks: (
          socket: import('ws').WebSocket,
          message: import('../src/server/types.js').WSClientMessage,
        ) => handleGitHunks(socket, project, message.payload, message.type === 'git.hunk.apply'),
      } as never,
    );
    expect(frames.at(-1)?.payload.requestId).toBe('hunk-proof');
    return frames.at(-1)!.payload;
  };
  try {
    git('init');
    const original = Array.from({ length: 45 }, (_, i) => `line ${i + 1}`).join('\n') + '\n';
    await writeFile(join(root, 'sample.txt'), original);
    await writeFile(join(root, 'legacy.txt'), Buffer.from([0xff, 10]));
    git('add', '.');
    git(
      '-c',
      'user.name=Native Test',
      '-c',
      'user.email=native@example.invalid',
      '-c',
      'core.hooksPath=disabled',
      'commit',
      '-m',
      'fixture',
    );
    const edited = original
      .replace('line 3\n', 'first change\n')
      .replace('line 39\n', 'second change\n');
    await writeFile(join(root, 'sample.txt'), edited);
    const view = await invoke('git.hunks', { path: 'sample.txt', layer: 'unstaged' });
    expect(view.hunks).toHaveLength(2);
    expect(
      (
        await invoke('git.hunk.apply', {
          path: 'sample.txt',
          layer: 'unstaged',
          patchId: view.patchId,
          hunk: 0,
        })
      ).ok,
    ).toBe(true);
    expect(git('show', ':sample.txt')).toBe(original.replace('line 3\n', 'first change\n'));
    expect(await readFile(join(root, 'sample.txt'), 'utf8')).toBe(edited);
    const stale = await invoke('git.hunks', { path: 'sample.txt', layer: 'unstaged' });
    await writeFile(join(root, 'sample.txt'), edited.replace('second change', 'newer change'));
    expect(
      (
        await invoke('git.hunk.apply', {
          path: 'sample.txt',
          layer: 'unstaged',
          patchId: stale.patchId,
          hunk: 0,
        })
      ).error,
    ).toMatch(/changed since review/);
    const staged = await invoke('git.hunks', { path: 'sample.txt', layer: 'staged' });
    expect(staged.hunks).toHaveLength(1);
    expect(
      (
        await invoke('git.hunk.apply', {
          path: 'sample.txt',
          layer: 'staged',
          patchId: staged.patchId,
          hunk: 0,
        })
      ).ok,
    ).toBe(true);
    expect(git('show', ':sample.txt')).toBe(original);
    expect(await readFile(join(root, 'sample.txt'), 'utf8')).toContain('newer change');
    await mkdir(join(root, 'nested'));
    expect(
      (await invoke('git.hunks', { path: 'sample.txt', layer: 'unstaged' }, join(root, 'nested')))
        .ok,
    ).toBe(false);
    expect((await invoke('git.hunks', { path: '../sample.txt', layer: 'unstaged' })).ok).toBe(
      false,
    );
    expect((await invoke('git.hunks', { path: 'sample.txt', layer: 'wrong' })).ok).toBe(false);
    await writeFile(join(root, 'legacy.txt'), Buffer.from([0xfe, 10]));
    expect((await invoke('git.hunks', { path: 'legacy.txt', layer: 'unstaged' })).error).toMatch(
      /UTF-8/,
    );
    await writeFile(join(root, 'new.txt'), 'New file\n');
    // Untracked text is reviewed as an addition offering line selection only.
    expect((await invoke('git.hunks', { path: 'new.txt', layer: 'unstaged' })).hunks).toEqual([
      expect.objectContaining({ id: 0, linesOnly: true, text: '@@ -0,0 +1 @@\n+New file\n' }),
    ]);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

it('stages and unstages selected lines of one hunk only', async () => {
  const root = await mkdtemp(join(tmpdir(), 'wrongstack-lines-'));
  const git = (...args: string[]) =>
    execFileSync('git', args, { cwd: root, encoding: 'utf8', windowsHide: true });
  const frames: { type: string; payload: Record<string, any> }[] = [];
  const ws = { readyState: 1, send: (text: string) => frames.push(JSON.parse(text)) };
  const run = async (apply: boolean, payload: Record<string, unknown>) => {
    frames.length = 0;
    await handleGitHunks(ws as never, root, payload, apply);
    return frames.at(-1)!.payload;
  };
  try {
    git('init');
    const original = ['a', 'b', 'c', 'd', 'e'].join('\n') + '\n';
    await writeFile(join(root, 'f.txt'), original);
    git('add', '.');
    git(
      '-c',
      'user.name=T',
      '-c',
      'user.email=t@example.invalid',
      '-c',
      'core.hooksPath=disabled',
      'commit',
      '-m',
      'x',
    );
    // One hunk: b and c replaced by B and C.
    const edited = ['a', 'B', 'C', 'd', 'e'].join('\n') + '\n';
    await writeFile(join(root, 'f.txt'), edited);
    const view = await run(false, { path: 'f.txt', layer: 'unstaged' });
    expect(view.hunks).toHaveLength(1);
    const body: string[] = view.hunks[0].text.split('\n').slice(1);
    const at = (line: string) => body.indexOf(line);
    // Stage only "-b" and "+B": c stays as it was in the index.
    const staged = await run(true, {
      path: 'f.txt',
      layer: 'unstaged',
      patchId: view.patchId,
      hunk: 0,
      lines: [at('-b'), at('+B')],
    });
    expect(staged).toMatchObject({ ok: true, action: 'stage-lines' });
    expect(git('show', ':f.txt')).toBe(['a', 'B', 'c', 'd', 'e'].join('\n') + '\n');
    expect(await readFile(join(root, 'f.txt'), 'utf8')).toBe(edited);
    // Unstage only "+B" from the staged layer: the index loses B but keeps b removed.
    const stagedView = await run(false, { path: 'f.txt', layer: 'staged' });
    const stagedBody: string[] = stagedView.hunks[0].text.split('\n').slice(1);
    const unstaged = await run(true, {
      path: 'f.txt',
      layer: 'staged',
      patchId: stagedView.patchId,
      hunk: 0,
      lines: [stagedBody.indexOf('+B')],
    });
    expect(unstaged).toMatchObject({ ok: true, action: 'unstage-lines' });
    expect(git('show', ':f.txt')).toBe(['a', 'c', 'd', 'e'].join('\n') + '\n');
    // Context lines, out-of-range and empty selections are refused.
    const again = await run(false, { path: 'f.txt', layer: 'unstaged' });
    const againBody: string[] = again.hunks[0].text.split('\n').slice(1);
    for (const lines of [[againBody.indexOf('a')], [999], []])
      expect(
        (
          await run(true, {
            path: 'f.txt',
            layer: 'unstaged',
            patchId: again.patchId,
            hunk: 0,
            lines,
          })
        ).ok,
      ).toBe(false);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

it('builds partial hunks that keep the applied side in order', () => {
  const hunk = '@@ -1,4 +1,4 @@ ctx\n a\n-b\n-c\n+B\n+C\n';
  // Forward, only the addition of C: removals stay as context, C after them.
  expect(partialHunk(hunk, [4], false)).toBe('@@ -1,3 +1,4 @@ ctx\n a\n b\n c\n+C\n');
  // Forward, b→B: B right after the removed b, c kept.
  expect(partialHunk(hunk, [1, 3], false)).toBe('@@ -1,3 +1,3 @@ ctx\n a\n-b\n+B\n c\n');
  // Reverse (unstaging), only C: B stays as context, the selected removal goes before C.
  expect(partialHunk(hunk, [2, 4], true)).toBe('@@ -1,3 +1,3 @@ ctx\n a\n B\n-c\n+C\n');
  expect(() =>
    partialHunk('@@ -1 +1 @@\n-x\n+y\n\\ No newline at end of file\n', [0], false),
  ).toThrow(/end-of-file newline/);
});

it('stages and unstages selected lines of added and deleted files through the index', async () => {
  const root = await mkdtemp(join(tmpdir(), 'wrongstack-addel-'));
  const git = (...args: string[]) =>
    execFileSync('git', args, { cwd: root, encoding: 'utf8', windowsHide: true });
  const frames: { type: string; payload: Record<string, any> }[] = [];
  const ws = { readyState: 1, send: (text: string) => frames.push(JSON.parse(text)) };
  const run = async (apply: boolean, payload: Record<string, unknown>) => {
    frames.length = 0;
    await handleGitHunks(ws as never, root, payload, apply);
    return frames.at(-1)!.payload;
  };
  const pick = async (path: string, layer: string, wanted: string[]) => {
    const view = await run(false, { path, layer });
    expect(view.hunks).toHaveLength(1);
    const body: string[] = view.hunks[0].text.split('\n').slice(1);
    return run(true, {
      path,
      layer,
      patchId: view.patchId,
      hunk: 0,
      lines: wanted.map((line) => body.indexOf(line)),
    });
  };
  try {
    git('init');
    await writeFile(join(root, 'gone.txt'), 'x\ny\nz\n');
    await writeFile(join(root, 'kept.txt'), 'p\nq\n');
    git('add', '.');
    git(
      '-c',
      'user.name=T',
      '-c',
      'user.email=t@example.invalid',
      '-c',
      'core.hooksPath=disabled',
      'commit',
      '-m',
      'x',
    );

    // A new file marked with intent-to-add: stage two of its three lines.
    await writeFile(join(root, 'new.txt'), '1\n2\n3\n');
    git('add', '-N', 'new.txt');
    const whole = await run(false, { path: 'new.txt', layer: 'unstaged' });
    expect(
      (await run(true, { path: 'new.txt', layer: 'unstaged', patchId: whole.patchId, hunk: 0 })).ok,
    ).toBe(false);
    expect(await pick('new.txt', 'unstaged', ['+1', '+3'])).toMatchObject({
      ok: true,
      action: 'stage-lines',
    });
    expect(git('show', ':new.txt')).toBe('1\n3\n');
    // Unstage one of them again; unstaging every line is left to whole-file controls.
    expect(await pick('new.txt', 'staged', ['+1'])).toMatchObject({ ok: true });
    expect(git('show', ':new.txt')).toBe('3\n');
    expect((await pick('new.txt', 'staged', ['+3'])).ok).toBe(false);
    expect(await readFile(join(root, 'new.txt'), 'utf8')).toBe('1\n2\n3\n');

    // An untracked file: Git shows no diff, so the engine reviews its content as an addition.
    await writeFile(join(root, 'fresh.txt'), 'a\nb\nc\n');
    expect(await pick('fresh.txt', 'unstaged', ['+b'])).toMatchObject({ ok: true });
    expect(git('show', ':fresh.txt')).toBe('b\n');
    expect(await readFile(join(root, 'fresh.txt'), 'utf8')).toBe('a\nb\nc\n');
    // An ignored file is not offered.
    await writeFile(join(root, '.gitignore'), 'ignored.txt\n');
    await writeFile(join(root, 'ignored.txt'), 'secret\n');
    expect((await run(false, { path: 'ignored.txt', layer: 'unstaged' })).hunks).toEqual([]);

    // A file deleted from the working tree: stage the removal of one line only.
    await rm(join(root, 'gone.txt'));
    expect(await pick('gone.txt', 'unstaged', ['-y'])).toMatchObject({ ok: true });
    expect(git('show', ':gone.txt')).toBe('x\nz\n');

    // A staged deletion: unstage one removed line, which returns to the index.
    git('rm', '-q', 'kept.txt');
    expect(await pick('kept.txt', 'staged', ['-p'])).toMatchObject({
      ok: true,
      action: 'unstage-lines',
    });
    expect(git('show', ':kept.txt')).toBe('p\n');
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

it('stages content hunks of a file whose mode also changed, leaving the mode alone', async () => {
  const root = await mkdtemp(join(tmpdir(), 'wrongstack-hunks-mode-'));
  const git = (...args: string[]) =>
    execFileSync('git', args, { cwd: root, encoding: 'utf8', windowsHide: true });
  const frames: { type: string; payload: Record<string, any> }[] = [];
  const ws = { readyState: 1, send: (text: string) => frames.push(JSON.parse(text)) };
  const invoke = async (payload: Record<string, unknown>, apply = false) => {
    frames.length = 0;
    await handleGitHunks(ws as never, root, payload, apply);
    return frames.at(-1)!.payload;
  };
  try {
    git('init');
    const original = Array.from({ length: 45 }, (_, i) => `line ${i + 1}`).join('\n') + '\n';
    await writeFile(join(root, 'tool.sh'), original);
    git('add', '.');
    git(
      '-c',
      'user.name=Native Test',
      '-c',
      'user.email=native@example.invalid',
      '-c',
      'core.hooksPath=disabled',
      'commit',
      '-m',
      'fixture',
    );
    await writeFile(
      join(root, 'tool.sh'),
      original.replace('line 3\n', 'first change\n').replace('line 39\n', 'second change\n'),
    );
    git('add', 'tool.sh');
    git('update-index', '--chmod=+x', 'tool.sh');
    const view = await invoke({ path: 'tool.sh', layer: 'staged' });
    expect(view.hunks).toHaveLength(2);
    expect(view.modeChange).toEqual({ from: '100644', to: '100755' });
    const result = await invoke(
      { path: 'tool.sh', layer: 'staged', patchId: view.patchId, hunk: 1 },
      true,
    );
    expect(result.ok).toBe(true);
    expect(git('show', ':tool.sh')).toBe(original.replace('line 3\n', 'first change\n'));
    expect(git('ls-files', '-s', 'tool.sh')).toMatch(/^100755 /);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

it('rejects a non-string layer instead of serving the other layer', async () => {
  const root = await mkdtemp(join(tmpdir(), 'wrongstack-hunks-layer-'));
  const git = (...args: string[]) =>
    execFileSync('git', args, { cwd: root, encoding: 'utf8', windowsHide: true });
  const frames: { type: string; payload: Record<string, any> }[] = [];
  const ws = { readyState: 1, send: (text: string) => frames.push(JSON.parse(text)) };
  const invoke = async (payload: Record<string, unknown>) => {
    frames.length = 0;
    await handleGitHunks(ws as never, root, payload, false);
    return frames.at(-1)!;
  };
  /** Added lines only: a staged line legitimately appears as context in the unstaged diff. */
  const addedLines = (frame: { payload: Record<string, any> }): string[] =>
    ((frame.payload.hunks ?? []) as Array<{ text: string }>).flatMap((hunk) =>
      hunk.text.split('\n').filter((line) => line.startsWith('+') && !line.startsWith('+++')),
    );
  try {
    git('init');
    await writeFile(join(root, 'f.txt'), 'base\n');
    git('add', '.');
    git(
      '-c',
      'user.name=Native Test',
      '-c',
      'user.email=native@example.invalid',
      '-c',
      'core.hooksPath=disabled',
      'commit',
      '-m',
      'fixture',
    );
    await writeFile(join(root, 'f.txt'), 'base\nstaged change\n');
    git('add', 'f.txt');
    await writeFile(join(root, 'f.txt'), 'base\nstaged change\nunstaged change\n');

    // `String(['staged']) === 'staged'` used to pass the closed-set check while
    // the handler derived `staged` by strict comparison and served the
    // UNSTAGED patch. The raw value must be the string.
    const rejected = await invoke({ path: 'f.txt', layer: ['staged'] });
    expect(rejected.payload.ok).toBe(false);

    expect(addedLines(await invoke({ path: 'f.txt', layer: 'staged' }))).toEqual([
      '+staged change',
    ]);
    expect(addedLines(await invoke({ path: 'f.txt', layer: 'unstaged' }))).toEqual([
      '+unstaged change',
    ]);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
