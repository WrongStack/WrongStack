import { describe, expect, it, vi } from 'vitest';
import {
  adoptLoginPath,
  commonToolDirs,
  LOGIN_SHELL_BACKGROUND_TIMEOUT_MS,
  LOGIN_SHELL_TIMEOUT_MS,
  type LoginPathHost,
  loginShell,
  mergePaths,
  pathFromShellOutput,
} from '../engine/login-path';

const LAUNCHD = '/usr/bin:/bin:/usr/sbin:/sbin';
const SHELL_PATH = '/Users/ada/.nvm/versions/node/v24.1.0/bin:/opt/homebrew/bin:/usr/bin:/bin';
/** What `$SHELL -ilc` prints: rc-file noise around the marked `env` dump. */
const shellOutput = (value: string) =>
  [
    'Welcome back, ada',
    'PATH=/decoy/from/an/rc/file',
    '__WRONGSTACK_LOGIN_PATH__',
    'HOME=/Users/ada',
    `PATH=${value}`,
    'SHELL=/bin/zsh',
    '__WRONGSTACK_LOGIN_PATH__',
    'goodbye',
  ].join('\n');

function machine(overrides: Partial<LoginPathHost> = {}) {
  let cache: string | undefined;
  const background: Array<(stdout: string | undefined) => void> = [];
  const host: LoginPathHost = {
    platform: 'darwin',
    env: { PATH: LAUNCHD, SHELL: '/bin/zsh' },
    home: '/Users/ada',
    isDirectory: (dir) => dir === '/opt/homebrew/bin' || dir === '/Users/ada/.bun/bin',
    readCache: () => cache,
    writeCache: (text) => {
      cache = text;
    },
    runShell: vi.fn(() => shellOutput(SHELL_PATH)),
    runShellInBackground: vi.fn((_shell, _args, _timeout, done) => {
      background.push(done);
    }),
    now: () => 1_000,
    ...overrides,
  };
  return { host, background, cache: () => cache };
}

describe('desktop engine login PATH', () => {
  it('reads PATH only from between the markers', () => {
    expect(pathFromShellOutput(shellOutput('/a:/b'))).toBe('/a:/b');
    expect(pathFromShellOutput('PATH=/a\n')).toBeUndefined();
    expect(pathFromShellOutput('__WRONGSTACK_LOGIN_PATH__\nHOME=/x\n')).toBeUndefined();
    expect(pathFromShellOutput(undefined)).toBeUndefined();
  });

  it('uses $SHELL when absolute, else the platform default', () => {
    expect(loginShell({ SHELL: '/opt/homebrew/bin/fish' }, 'darwin')).toBe(
      '/opt/homebrew/bin/fish',
    );
    expect(loginShell({ SHELL: 'zsh' }, 'darwin')).toBe('/bin/zsh');
    expect(loginShell({}, 'linux')).toBe('/bin/sh');
    expect(commonToolDirs('darwin', '/Users/ada')).toContain('/opt/homebrew/bin');
    expect(commonToolDirs('linux', '/home/ada')).toContain('/home/ada/.local/bin');
  });

  it('merges in order and keeps the first copy of each directory', () => {
    expect(mergePaths('/a:/b', '', '/b:/c::/a', undefined, '/d')).toBe('/a:/b:/c:/d');
  });

  it('drops relative entries, which would find commands inside the project', () => {
    expect(mergePaths('.:node_modules/.bin:/a', 'bin:/b:~/x')).toBe('/a:/b');
  });

  it('first engine: asks the shell, puts its PATH first, caches it', () => {
    const { host, cache } = machine();
    const adopted = adoptLoginPath(host);
    expect(adopted?.source).toBe('shell');
    // Shell PATH, then what launchd gave that it lacks, then existing tool dirs not yet named.
    expect(host.env['PATH']).toBe(`${SHELL_PATH}:/usr/sbin:/sbin:/Users/ada/.bun/bin`);
    expect(host.runShell).toHaveBeenCalledWith(
      '/bin/zsh',
      ['-ilc', expect.stringContaining('env')],
      LOGIN_SHELL_TIMEOUT_MS,
    );
    expect(JSON.parse(cache() ?? '')).toEqual({
      shell: '/bin/zsh',
      path: SHELL_PATH,
      savedAt: 1_000,
    });
    expect(host.runShellInBackground).not.toHaveBeenCalled();
  });

  it('later engines: take the cached PATH at once and refresh it in the background', () => {
    const { host, background, cache } = machine();
    host.writeCache(JSON.stringify({ shell: '/bin/zsh', path: '/cached/bin', savedAt: 1 }));
    expect(adoptLoginPath(host)?.source).toBe('cache');
    expect(host.runShell).not.toHaveBeenCalled();
    expect(host.env['PATH']?.split(':').slice(0, 2)).toEqual(['/cached/bin', '/usr/bin']);
    // A tool installed since the cache was written arrives with the refresh.
    background[0]?.(shellOutput('/new/tool/bin:/cached/bin'));
    expect(host.env['PATH']?.split(':')[0]).toBe('/new/tool/bin');
    expect(JSON.parse(cache() ?? '').path).toBe('/new/tool/bin:/cached/bin');
    // A refresh that fails changes nothing.
    background[0]?.(undefined);
    expect(host.env['PATH']?.split(':')[0]).toBe('/new/tool/bin');
  });

  it('ignores a cache written for another shell, or an unreadable one', () => {
    for (const text of [JSON.stringify({ shell: '/bin/bash', path: '/x' }), 'not json']) {
      const { host } = machine();
      host.writeCache(text);
      expect(adoptLoginPath(host)?.source).toBe('shell');
    }
  });

  it('a shell that times out: the tool directories now, a longer background read, no wait next time', () => {
    const { host, background, cache } = machine({ runShell: vi.fn(() => undefined) });
    const adopted = adoptLoginPath(host);
    expect(adopted?.source).toBe('none');
    expect(host.env['PATH']).toBe(`${LAUNCHD}:/opt/homebrew/bin:/Users/ada/.bun/bin`);
    // The failure is remembered, so the next engines do not each block on the same shell.
    expect(JSON.parse(cache() ?? '').path).toBe('');
    expect(host.runShellInBackground).toHaveBeenCalledWith(
      '/bin/zsh',
      expect.any(Array),
      LOGIN_SHELL_BACKGROUND_TIMEOUT_MS,
      expect.any(Function),
    );
    background[0]?.(shellOutput(SHELL_PATH));
    expect(host.env['PATH']?.startsWith(SHELL_PATH)).toBe(true);
    expect(JSON.parse(cache() ?? '').path).toBe(SHELL_PATH);

    const next = machine({ runShell: vi.fn(() => shellOutput(SHELL_PATH)) });
    next.host.writeCache(JSON.stringify({ shell: '/bin/zsh', path: '', savedAt: 1 }));
    expect(adoptLoginPath(next.host)?.source).toBe('none');
    expect(next.host.runShell).not.toHaveBeenCalled();
    expect(next.host.runShellInBackground).toHaveBeenCalledOnce();
  });

  it('a cache that cannot be written does not stop the engine', () => {
    const { host } = machine({
      writeCache: () => {
        throw new Error('read-only home');
      },
    });
    expect(adoptLoginPath(host)?.source).toBe('shell');
  });

  it('leaves Windows alone, and can be turned off', () => {
    for (const overrides of [
      { platform: 'win32' as const },
      { env: { PATH: LAUNCHD, WRONGSTACK_DESKTOP_LOGIN_PATH: '0' } },
    ]) {
      const { host } = machine(overrides);
      expect(adoptLoginPath(host)).toBeUndefined();
      expect(host.env['PATH']).toBe(LAUNCHD);
      expect(host.runShell).not.toHaveBeenCalled();
    }
  });
});
