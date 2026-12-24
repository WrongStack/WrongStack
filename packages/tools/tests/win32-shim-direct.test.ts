import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { launchCmdShim } from '../src/_win32-resolve.js';

const dir = mkdtempSync(join(tmpdir(), 'ws shim '));
afterAll(() => rmSync(dir, { recursive: true, force: true }));
mkdirSync(join(dir, 'pkg'));
writeFileSync(join(dir, 'pkg', 'cli.cjs'), 'console.log(JSON.stringify(process.argv.slice(2)));\n');
const shim = (name: string, lines: string[]) => {
  const file = join(dir, name);
  writeFileSync(file, lines.join('\r\n'));
  return file;
};

/** What npm, pnpm and `npm i -g bun` write next to a package's program. */
const npm = shim('npm-style.cmd', [
  '@ECHO off',
  'GOTO start',
  ':find_dp0',
  'SET dp0=%~dp0',
  'EXIT /b',
  ':start',
  'SETLOCAL',
  'CALL :find_dp0',
  'IF EXIST "%dp0%\\node.exe" (',
  '  SET "_prog=%dp0%\\node.exe"',
  ') ELSE (',
  '  SET "_prog=node"',
  ')',
  'endLocal & goto #_undefined_# 2>NUL || title %COMSPEC% & "%_prog%"  "%dp0%\\pkg\\cli.cjs" %*',
]);
const pnpm = shim('pnpm-style.cmd', [
  '@SETLOCAL',
  '@IF EXIST "%~dp0\\node.exe" (',
  '  "%~dp0\\node.exe"  "%~dp0\\pkg\\cli.cjs" %*',
  ') ELSE (',
  '  @SET PATHEXT=%PATHEXT:;.JS;=;%',
  '  node  "%~dp0\\pkg\\cli.cjs" %*',
  ')',
]);
const unsafe = ['a|b', '"quoted text"', 'x&calc', '%PATH%', '^18', 'line\nbreak', 'end\\'];

describe('arguments cmd.exe would misread (F3412)', () => {
  it('go straight to the program an npm or pnpm shim starts', () => {
    for (const file of [npm, pnpm]) {
      const launch = launchCmdShim(file, unsafe);
      expect(launch.windowsVerbatimArguments).toBe(false);
      expect(launch.command.toLowerCase()).toMatch(/node(\.exe)?$/);
      expect(launch.args).toEqual([join(dir, 'pkg', 'cli.cjs'), ...unsafe]);
    }
  });

  it('go straight to an executable a shim wraps', () => {
    writeFileSync(join(dir, 'pkg', 'tool.exe'), '');
    const bun = shim('bun-style.cmd', ['SETLOCAL', '"%dp0%\\pkg\\tool.exe"   %*']);
    expect(launchCmdShim(bun, ['a|b'])).toEqual({
      command: join(dir, 'pkg', 'tool.exe'),
      args: ['a|b'],
      windowsVerbatimArguments: false,
    });
  });

  it('are still refused when the script does anything else', () => {
    for (const [name, lines] of [
      ['two-targets.cmd', ['node "%~dp0\\pkg\\cli.cjs" %*', 'node "%~dp0\\pkg\\other.cjs" %*']],
      ['with-flag.cmd', ['node --inspect "%~dp0\\pkg\\cli.cjs" %*']],
      ['other-program.cmd', ['python "%~dp0\\pkg\\cli.cjs" %*']],
      ['missing.cmd', ['node "%~dp0\\pkg\\gone.cjs" %*']],
      ['no-arguments.cmd', ['node "%~dp0\\pkg\\cli.cjs"']],
      ['variable.cmd', ['"%NODE_EXE%" "%NPX_CLI_JS%" %*']],
    ] as const) {
      expect(() => launchCmdShim(shim(name, [...lines]), ['a|b']), name).toThrow(/metacharacter/);
    }
    expect(() => launchCmdShim(join(dir, 'absent.cmd'), ['a|b'])).toThrow(/metacharacter/);
  });

  it('leave ordinary arguments on the usual path', () => {
    expect(launchCmdShim(npm, ['--run', 'with space']).windowsVerbatimArguments).toBe(true);
  });

  it.runIf(process.platform === 'win32')('arrive unchanged in the real program', () => {
    for (const file of [npm, pnpm]) {
      const launch = launchCmdShim(file, unsafe);
      const out = spawnSync(launch.command, launch.args, {
        encoding: 'utf8',
        windowsHide: true,
        windowsVerbatimArguments: launch.windowsVerbatimArguments,
      });
      expect(JSON.parse(out.stdout.trim())).toEqual(unsafe);
    }
  });
});
