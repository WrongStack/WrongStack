import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ToolValidationError } from '@wrongstack/contracts/types';
import { describe, expect, it } from 'vitest';
import { gitTool } from '../src/git.js';
import { expandGrepPath } from '../src/grep-paths.js';

describe('tools git worktree symlink & grep-paths regressions', () => {
  it('F57: git worktree add/remove rejects in-root symlink/junction pointing outside projectRoot', async () => {
    const base = mkdtempSync(join(tmpdir(), 'ws-tools-f57-'));
    const repoDir = join(base, 'repo');
    const outsideDir = join(base, 'outside');
    mkdirSync(repoDir, { recursive: true });
    mkdirSync(outsideDir, { recursive: true });

    try {
      execFileSync('git', ['init', '-q'], { cwd: repoDir });
      execFileSync('git', ['config', 'user.email', 'test@example.com'], { cwd: repoDir });
      execFileSync('git', ['config', 'user.name', 'Test'], { cwd: repoDir });
      writeFileSync(join(repoDir, 'README.md'), 'hi\n', 'utf8');
      execFileSync('git', ['add', '.'], { cwd: repoDir });
      execFileSync('git', ['commit', '-q', '-m', 'init'], { cwd: repoDir });

      symlinkSync(
        outsideDir,
        join(repoDir, 'wt-link'),
        process.platform === 'win32' ? 'junction' : 'dir',
      );

      const ctx = { cwd: repoDir, projectRoot: repoDir, tools: [] } as never;
      const opts = { signal: new AbortController().signal } as never;

      await expect(
        gitTool.execute(
          {
            command: 'worktree',
            worktreeAction: 'add',
            worktreePath: 'wt-link/escaped',
            newBranch: true,
            branch: 'esc-br',
          },
          ctx,
          opts,
        ),
      ).rejects.toBeInstanceOf(ToolValidationError);
      expect(existsSync(join(outsideDir, 'escaped'))).toBe(false);
    } finally {
      rmSync(base, { recursive: true, force: true });
    }
  });

  it('F59: expandGrepPath supports Windows absolute wildcard paths from nested cwd and throws ToolValidationError on invalid bracket ranges', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'ws-tools-f59-'));
    mkdirSync(join(dir, 'packages', 'cli', 'src'), { recursive: true });
    mkdirSync(join(dir, 'sub'), { recursive: true });
    writeFileSync(
      join(dir, 'packages', 'cli', 'src', 'x.ts'),
      'export const needle = 1;\n',
      'utf8',
    );
    const ctx = { cwd: join(dir, 'sub'), projectRoot: dir, tools: [] } as never;

    try {
      const absHits = await expandGrepPath(join(dir, 'packages', '*', 'src'), ctx);
      expect(absHits?.roots).toHaveLength(1);
      expect(absHits?.roots[0]?.replace(/\\/g, '/')).toContain('packages/cli/src');
      expect(absHits?.truncated).toBe(false);

      await expect(expandGrepPath('packages/[z-a]/src', ctx)).rejects.toBeInstanceOf(
        ToolValidationError,
      );
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
