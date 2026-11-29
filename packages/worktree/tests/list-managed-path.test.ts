import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { WorktreeManager } from '../src/worktree-manager.js';

it.each(['checkout', 'checkout\u00a0'])(
  'lists the exact Git checkout path for %j',
  async (name) => {
    const repo = mkdtempSync(join(realpathSync.native(tmpdir()), 'worktree-managed-path-'));
    try {
      const git = (args: string[]) =>
        execFileSync('git', args, { cwd: repo, encoding: 'utf8', timeout: 10_000 });
      git(['init', '-q', '-b', 'main']);
      git([
        '-c',
        'user.name=Test',
        '-c',
        'user.email=test@example.invalid',
        '-c',
        'core.hooksPath=',
        'commit',
        '--allow-empty',
        '-qm',
        'fixture',
      ]);
      const managedRoot = join(repo, '.wrongstack', 'worktrees');
      mkdirSync(managedRoot, { recursive: true });
      const checkout = join(managedRoot, name);
      git(['worktree', 'add', '-q', '-b', 'wstack/ap/example', checkout]);

      expect(await new WorktreeManager({ projectRoot: repo }).listManaged()).toEqual({
        worktrees: [
          { dir: realpathSync.native(checkout).replaceAll('\\', '/'), branch: 'wstack/ap/example' },
        ],
        branches: ['wstack/ap/example'],
      });
    } finally {
      rmSync(repo, { recursive: true, force: true });
    }
  },
);
