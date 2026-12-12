import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { collectChangeset } from '../src/tribunal/changeset.js';
import { createTribunalGit } from '../src/tribunal/git.js';
import { resolveTribunalTarget } from '../src/tribunal/target.js';

describe('collectChangeset untracked file maxPatchBytes enforcement (F3155)', () => {
  it('truncates large untracked files to maxPatchBytes instead of bypassing the cap or spuriously skipping them', async () => {
    const repo = mkdtempSync(join(tmpdir(), 'tribunal-untracked-cap-'));
    try {
      execFileSync('git', ['init', '-q'], { cwd: repo });
      execFileSync('git', ['config', 'user.email', 'test@example.com'], { cwd: repo });
      execFileSync('git', ['config', 'user.name', 'Test'], { cwd: repo });
      writeFileSync(join(repo, 'README.md'), 'init\n');
      execFileSync('git', ['add', 'README.md'], { cwd: repo });
      execFileSync('git', ['commit', '-q', '-m', 'init'], { cwd: repo });

      mkdirSync(join(repo, 'src'), { recursive: true });
      const bigLines =
        Array.from({ length: 1500 }, (_, i) => `export const val${i} = "${'x'.repeat(40)}";`).join(
          '\n',
        ) + '\n';
      writeFileSync(join(repo, 'src', 'big-new.ts'), bigLines);
      writeFileSync(join(repo, 'src', 'small-new.ts'), 'export const small = 1;\n');

      const tgit = createTribunalGit(repo);
      const target = await resolveTribunalTarget(tgit, { kind: 'session' });

      const cs = await collectChangeset(tgit, target, {
        cwd: repo,
        maxPatchBytes: 4_000,
        maxTotalBytes: 10_000,
      });

      const big = cs.files.find((f) => f.path === 'src/big-new.ts');
      const small = cs.files.find((f) => f.path === 'src/small-new.ts');
      expect(big).toBeDefined();
      expect(big?.truncated).toBe(true);
      expect(Buffer.byteLength(big?.patch ?? '', 'utf8')).toBeLessThan(5_000);
      expect(small?.truncated).toBe(false);
      expect(cs.skipped.find((s) => s.path === 'src/big-new.ts')).toBeUndefined();
    } finally {
      rmSync(repo, { recursive: true, force: true });
    }
  });
});
