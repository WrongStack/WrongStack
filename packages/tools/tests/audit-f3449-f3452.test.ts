import { mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { checkExecKillCommand } from '../src/exec-kill-guard.js';
import { formatTool } from '../src/format.js';
import { lintTool } from '../src/lint.js';
import { testTool } from '../src/test.js';

describe('Round 7 tools audit regressions (F3449-F3452)', () => {
  // The guard reads PowerShell cmdlets on Windows only.
  it.runIf(process.platform === 'win32')('blocks comma-separated -Id lists containing the current PID in Stop-Process (F3449)', async () => {
    expect((await checkExecKillCommand('Stop-Process', ['-Id', String(process.pid)])).blocked).toBe(
      true,
    );
    expect((await checkExecKillCommand('Stop-Process', [`-Id:99999,${process.pid}`])).blocked).toBe(
      true,
    );
    expect(
      (
        await checkExecKillCommand('Stop-Process', [
          '-ErrorAction',
          'SilentlyContinue',
          '-Id',
          `99999,${process.pid}`,
        ])
      ).blocked,
    ).toBe(true);
    expect((await checkExecKillCommand('Stop-Process', ['-Id:99999,88888'])).blocked).toBe(false);
  });

  it('rejects out-of-root files in testTool (F3450)', async () => {
    const root = mkdtempSync(join(tmpdir(), 'ws-f3450-test-r-'));
    const outside = mkdtempSync(join(tmpdir(), 'ws-f3450-test-o-'));
    try {
      writeFileSync(join(outside, 'evil.test.ts'), 'throw new Error("OUTSIDE");\n', 'utf8');
      const ctx = {
        projectRoot: root,
        cwd: root,
        allowOutsideProjectRoot: false,
        signal: new AbortController().signal,
      } as never;
      const name = outside.split(/[\\/]/).pop()!;
      await expect(
        testTool.execute({ runner: 'vitest', files: `../${name}/evil.test.ts` }, ctx, {
          signal: new AbortController().signal,
        }),
      ).rejects.toThrow(/outside|project root/i);
    } finally {
      rmSync(root, { recursive: true, force: true });
      rmSync(outside, { recursive: true, force: true });
    }
  });

  it('rejects symlink/junction escapes in lintTool and formatTool (F3451, F3452)', async () => {
    const root = mkdtempSync(join(tmpdir(), 'ws-f3451-test-r-'));
    const outside = mkdtempSync(join(tmpdir(), 'ws-f3451-test-o-'));
    try {
      writeFileSync(join(outside, 'target.ts'), 'export const x=1\n', 'utf8');
      symlinkSync(outside, join(root, 'link'), 'junction');
      const ctx = {
        projectRoot: root,
        cwd: root,
        allowOutsideProjectRoot: false,
        signal: new AbortController().signal,
      } as never;
      await expect(
        lintTool.execute({ files: 'link/target.ts', fix: true }, ctx, {
          signal: new AbortController().signal,
        }),
      ).rejects.toThrow(/outside|project root/i);
      await expect(
        formatTool.execute({ files: 'link/target.ts' }, ctx, {
          signal: new AbortController().signal,
        }),
      ).rejects.toThrow(/outside|project root/i);
    } finally {
      rmSync(root, { recursive: true, force: true });
      rmSync(outside, { recursive: true, force: true });
    }
  });
});
