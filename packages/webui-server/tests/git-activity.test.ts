import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, expect, it } from 'vitest';
import type { WebSocket } from 'ws';
import { handleGitHistory } from '../src/server/git-history.js';

const repo = mkdtempSync(join(tmpdir(), 'activity-'));
afterEach(() => rmSync(repo, { recursive: true, force: true }));

async function activity(root: string) {
  const replies: string[] = [];
  const ws = { readyState: 1, send: (text: string) => replies.push(text) } as unknown as WebSocket;
  await handleGitHistory(ws, root, { activity: true });
  return JSON.parse(replies[0] ?? '{}').payload;
}

it('counts distinct commits across refs and never inherits a parent repository', async () => {
  const git = (...args: string[]) => execFileSync('git', args, { cwd: repo, stdio: 'pipe' });
  git('init', '-q');
  expect(await activity(repo)).toMatchObject({ activity: { counts: {} } });
  for (const name of ['first', 'second']) {
    git(
      '-c',
      'user.name=test',
      '-c',
      'user.email=t@example.org',
      'commit',
      '--allow-empty',
      '-qm',
      name,
    );
    git('branch', name);
  }
  const today = new Date().toISOString().slice(0, 10);
  expect(await activity(repo)).toMatchObject({
    commits: [],
    activity: { today, counts: { [today]: 2 } },
  });
  const child = join(repo, 'nested');
  mkdirSync(child);
  expect(await activity(child)).toMatchObject({ activity: null });

  const linked = join(repo, 'linked');
  git('worktree', 'add', '--detach', linked, 'HEAD');
  expect(await activity(linked)).toMatchObject({ activity: { today, counts: { [today]: 2 } } });
});
