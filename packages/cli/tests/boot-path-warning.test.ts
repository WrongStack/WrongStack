/**
 * The startup PATH check: an installed wstack whose directory is missing from
 * PATH makes editor/ACP/MCP integrations that spawn `wstack` by name fail
 * with a bare ENOENT, far from the cause. These pin the pure decision logic.
 */
import { describe, expect, it } from 'vitest';
import {
  installedWstackExecutable,
  isDirOnPath,
  wstackPathWarning,
} from '../src/boot-path-warning.js';

describe('isDirOnPath', () => {
  it('finds a directory among the entries', () => {
    expect(
      isDirOnPath('/opt/wstack/bin', { pathValue: '/usr/bin:/opt/wstack/bin', platform: 'linux' }),
    ).toBe(true);
  });

  it('ignores trailing separators on either side', () => {
    expect(
      isDirOnPath('/opt/wstack/bin/', { pathValue: '/opt/wstack/bin', platform: 'linux' }),
    ).toBe(true);
    expect(
      isDirOnPath('/opt/wstack/bin', { pathValue: '/opt/wstack/bin/', platform: 'linux' }),
    ).toBe(true);
  });

  it('compares Windows entries case-insensitively and unquotes them', () => {
    expect(
      isDirOnPath('C:\\Users\\Ersin\\.wrongstack\\bin', {
        pathValue: 'C:\\Windows;"C:\\Users\\ersin\\.wrongstack\\bin"',
        platform: 'win32',
      }),
    ).toBe(true);
  });

  it('does not treat a prefix as a match', () => {
    expect(isDirOnPath('/opt/wstack', { pathValue: '/opt/wstack/bin', platform: 'linux' })).toBe(
      false,
    );
  });

  it('keeps a POSIX trailing backslash as part of the directory name', () => {
    expect(
      isDirOnPath('/opt/wstack/bin', { pathValue: '/opt/wstack/bin\\', platform: 'linux' }),
    ).toBe(false);
  });

  it('uses ; on Windows and : elsewhere', () => {
    // A POSIX-looking value is one entry on Windows, so the second dir is not found.
    expect(isDirOnPath('/b', { pathValue: '/a:/b', platform: 'win32' })).toBe(false);
    expect(isDirOnPath('/b', { pathValue: '/a:/b', platform: 'linux' })).toBe(true);
  });

  it('is false for an empty or missing PATH', () => {
    expect(isDirOnPath('/opt/wstack/bin', { pathValue: '', platform: 'linux' })).toBe(false);
  });
});

describe('installedWstackExecutable', () => {
  it('recognizes the installed binary names only', () => {
    expect(installedWstackExecutable('/home/u/.wrongstack/bin/wstack')).toBe(
      '/home/u/.wrongstack/bin/wstack',
    );
    expect(
      installedWstackExecutable('C:\\Users\\u\\.wrongstack\\bin\\wstack.exe', 'win32'),
    ).toBeDefined();
    expect(installedWstackExecutable('/usr/local/bin/wrongstack')).toBeDefined();
  });

  it('ignores a development runtime', () => {
    expect(installedWstackExecutable('/usr/bin/node')).toBeUndefined();
    expect(installedWstackExecutable('C:\\Users\\u\\.bun\\bin\\bun.exe', 'win32')).toBeUndefined();
  });
});

describe('wstackPathWarning', () => {
  const execPath = '/opt/wstack/bin/wstack';

  it('warns when the binary directory is not on PATH', () => {
    const warning = wstackPathWarning({
      execPath,
      env: { pathValue: '/usr/bin:/bin', platform: 'linux' },
    });
    expect(warning).toContain('not on your PATH');
    expect(warning).toContain(execPath);
  });

  it('stays silent when the directory is on PATH', () => {
    expect(
      wstackPathWarning({
        execPath,
        env: { pathValue: '/usr/bin:/opt/wstack/bin', platform: 'linux' },
      }),
    ).toBeUndefined();
  });

  it('stays silent for a development runtime', () => {
    expect(
      wstackPathWarning({
        execPath: '/usr/bin/node',
        env: { pathValue: '/usr/bin', platform: 'linux' },
      }),
    ).toBeUndefined();
  });

  it('names the platform-appropriate fix', () => {
    expect(
      wstackPathWarning({
        execPath: 'C:\\Users\\u\\.wrongstack\\bin\\wstack.exe',
        env: { pathValue: 'C:\\Windows', platform: 'win32' },
      }),
    ).toContain('user PATH');
    expect(
      wstackPathWarning({ execPath, env: { pathValue: '/bin', platform: 'linux' } }),
    ).toContain('export PATH');
  });
});
