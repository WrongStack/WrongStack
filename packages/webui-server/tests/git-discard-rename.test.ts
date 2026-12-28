import { execFileSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { WebSocket } from 'ws';
import { handleGitDiscard } from '../src/server/git-handlers.js';

// `git.changes` lists a staged rename as one entry under its new path. Discarding that entry
// removed the new file and left the old one deleted: the file was gone from the project.
let repo: string;
const git = (...args: string[]) =>
  execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t.t', ...args], {
    cwd: repo,
    encoding: 'utf8',
  });
const text = (file: string) => fs.readFileSync(path.join(repo, file), 'utf8');
const files = () => fs.readdirSync(repo).filter((name) => name !== '.git');

async function discard(projectRoot: string, paths: string[]) {
  const sent: Array<{ type: string; payload: Record<string, unknown> }> = [];
  const ws = { readyState: 1, send: (data: string) => void sent.push(JSON.parse(data)) };
  await handleGitDiscard(ws as unknown as WebSocket, projectRoot, paths);
  return sent.find((message) => message.type === 'git.action_result')?.payload;
}

beforeEach(() => {
  repo = fs.mkdtempSync(path.join(os.tmpdir(), 'git-discard-rename-'));
  git('init', '-q');
  git('config', 'core.autocrlf', 'false');
  fs.mkdirSync(path.join(repo, 'app'));
  fs.writeFileSync(path.join(repo, 'old.txt'), 'one\ntwo\nthree\n');
  fs.writeFileSync(path.join(repo, 'app', 'main.txt'), 'main\n');
  git('add', '.');
  git('commit', '-qm', 'first');
});
afterEach(() => {
  fs.rmSync(repo, { recursive: true, force: true, maxRetries: 5 });
});

describe('discarding a staged rename', () => {
  it('brings the file back under its old name', async () => {
    git('mv', 'old.txt', 'new name.txt');
    fs.appendFileSync(path.join(repo, 'new name.txt'), 'four\n');

    expect(await discard(repo, ['new name.txt'])).toMatchObject({
      ok: true,
      paths: ['new name.txt'],
    });
    expect(files().sort()).toEqual(['app', 'old.txt']);
    expect(text('old.txt')).toBe('one\ntwo\nthree\n');
    expect(git('status', '--porcelain')).toBe('');
  });

  it('does not overwrite a new file at the old name', async () => {
    git('mv', 'old.txt', 'new.txt');
    fs.writeFileSync(path.join(repo, 'old.txt'), 'written since\n');

    expect(await discard(repo, ['new.txt'])).toMatchObject({ ok: false });
    expect(text('old.txt')).toBe('written since\n');
    expect(text('new.txt')).toBe('one\ntwo\nthree\n');
  });

  it('does not write outside a project that is a folder of the repository', async () => {
    git('mv', 'old.txt', 'app/moved.txt');

    expect(await discard(path.join(repo, 'app'), ['app/moved.txt'])).toMatchObject({ ok: false });
    expect(text('app/moved.txt')).toBe('one\ntwo\nthree\n');
  });

  it('brings the file back when only the case of its name changed', async () => {
    git('mv', 'old.txt', 'OLD.txt');

    expect(await discard(repo, ['OLD.txt'])).toMatchObject({ ok: true });
    expect(files().sort()).toEqual(['app', 'old.txt']);
    expect(git('status', '--porcelain')).toBe('');
  });

  it('brings the file back when the folder it was moved into is discarded', async () => {
    fs.mkdirSync(path.join(repo, 'moved'));
    git('mv', 'old.txt', 'moved/new.txt');

    expect(await discard(repo, ['moved'])).toMatchObject({ ok: true });
    expect(text('old.txt')).toBe('one\ntwo\nthree\n');
    expect(git('status', '--porcelain')).toBe('');
  });

  it('leaves another rename alone', async () => {
    git('mv', 'old.txt', 'new.txt');
    fs.writeFileSync(path.join(repo, 'app', 'main.txt'), 'edited\n');

    expect(await discard(repo, ['app/main.txt'])).toMatchObject({ ok: true });
    expect(text('app/main.txt')).toBe('main\n');
    expect(git('status', '--porcelain').trim()).toBe('R  old.txt -> new.txt');
  });
});
