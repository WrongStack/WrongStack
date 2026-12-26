import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { buildHelperPayload } from '../../src/sandbox/windows-helper.js';

const argvRoute = (...argv: string[]) => ({ argv: ['cmd.exe', '/d', '/s', '/c', ...argv] });

describe('the line for the Windows sandbox helper', () => {
  it('leaves a quoted program to the first cmd.exe', () => {
    expect(buildHelperPayload(argvRoute('C:\\Program Files\\x.exe', 'a&b', 'plain'))).toBe(
      '"C:\\Program Files\\x.exe" "a&b" plain',
    );
  });

  it('keeps the inner cmd.exe where it strips no quotes', () => {
    expect(buildHelperPayload(argvRoute('node', '-e', 'a&b'))).toBe(
      'cmd.exe /d /s /c node -e "a&b"',
    );
  });

  it('leaves a shell line and other launchers as they are', () => {
    expect(buildHelperPayload({ command: 'cmd.exe /d /s /c "dir"' })).toBe(
      'cmd.exe /d /s /c "dir"',
    );
    expect(buildHelperPayload({ argv: ['tool.exe', 'a b'] })).toBe('tool.exe "a b"');
    expect(buildHelperPayload({})).toBeUndefined();
  });

  it.runIf(process.platform === 'win32')(
    'starts a program from a folder with a space, and no second command',
    () => {
      const dir = mkdtempSync(join(tmpdir(), 'wstack helper '));
      try {
        const folder = join(dir, 'with space');
        mkdirSync(folder);
        const program = join(folder, 'show.cmd');
        writeFileSync(program, '@echo off\r\necho ARG=[%1]\r\n');
        const payload = buildHelperPayload(argvRoute(program, 'x&echo SECOND'));
        // As HELPER_SCRIPT starts it, without the restricted token.
        const { stdout, stderr } = spawnSync('cmd.exe', [`/d /s /c "${payload}"`], {
          encoding: 'utf8',
          windowsVerbatimArguments: true,
        });
        expect(stderr).toBe('');
        expect(stdout.trim()).toMatch(/^ARG=\["x&echo SECOND"\]$/);
      } finally {
        rmSync(dir, { recursive: true, force: true });
      }
    },
  );
});
