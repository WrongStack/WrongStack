import { EventEmitter } from 'node:events';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';

const spawnMock = vi.hoisted(() => vi.fn());
vi.mock('node:child_process', async (original) => ({
  ...(await original<typeof import('node:child_process')>()),
  spawn: spawnMock,
}));

import {
  diskImageTarget,
  installDiskImage,
  installLinuxPackage,
  linuxInstallArgv,
  windowsDesktopIsOpen,
} from '../src/desktop/desktop-system.js';

afterEach(() => {
  spawnMock.mockReset();
});

function closeWith(code: number) {
  const child = new EventEmitter();
  setImmediate(() => child.emit('close', code));
  return child;
}

describe('installLinuxPackage (real function, spawn mocked)', () => {
  const ttyDescriptors = {
    stdin: Object.getOwnPropertyDescriptor(process.stdin, 'isTTY'),
    stdout: Object.getOwnPropertyDescriptor(process.stdout, 'isTTY'),
  };
  function setTty(value: boolean | undefined): void {
    Object.defineProperty(process.stdin, 'isTTY', { value, configurable: true });
    Object.defineProperty(process.stdout, 'isTTY', { value, configurable: true });
  }
  afterEach(() => {
    for (const [name, descriptor] of Object.entries(ttyDescriptors)) {
      const stream = name === 'stdin' ? process.stdin : process.stdout;
      if (descriptor) Object.defineProperty(stream, 'isTTY', descriptor);
      else delete (stream as { isTTY?: boolean }).isTTY;
    }
  });

  async function setup(): Promise<{ file: string; dir: string }> {
    const dir = mkdtempSync(path.join(os.tmpdir(), 'wstack-desktop-test-'));
    const file = path.join(dir, 'wrongstack-desktop-1.5.0-linux-x64.deb');
    writeFileSync(file, 'deb');
    return { file, dir };
  }

  it('without a terminal (and not root) runs nothing', async () => {
    setTty(undefined);
    const { file } = await setup();
    if (process.getuid?.() === 0) return;
    expect(await installLinuxPackage(file, 'deb')).toBeUndefined();
    expect(spawnMock).not.toHaveBeenCalled();
  });

  it('runs sudo apt-get on a readable temp copy outside the download dir, then removes it', async () => {
    setTty(true);
    const { file, dir } = await setup();
    let seenCopy = '';
    spawnMock.mockImplementation((_command: string, args: string[]) => {
      seenCopy = args.at(-1) ?? '';
      expect(readFileSync(seenCopy, 'utf8')).toBe('deb');
      const child = new EventEmitter();
      setImmediate(() => child.emit('close', 100));
      return child;
    });
    expect(await installLinuxPackage(file, 'deb')).toBe(100);
    const [command, args, options] = spawnMock.mock.calls[0] ?? [];
    const root = process.getuid?.() === 0;
    expect([command, ...args]).toEqual(
      root
        ? ['apt-get', 'install', '-y', seenCopy]
        : ['sudo', 'apt-get', 'install', '-y', seenCopy],
    );
    expect(options.stdio).toBe('inherit');
    expect(path.dirname(seenCopy)).not.toBe(dir);
    expect(path.basename(seenCopy)).toBe(path.basename(file));
    expect(existsSync(path.dirname(seenCopy))).toBe(false);
    expect(existsSync(file)).toBe(true);
  });

  it('linuxInstallArgv uses dnf on rpm systems and skips sudo for root', async () => {
    expect(linuxInstallArgv('/t/x.rpm', 'rpm', false)).toEqual([
      'sudo',
      'dnf',
      'install',
      '-y',
      '/t/x.rpm',
    ]);
    expect(linuxInstallArgv('/t/x.deb', 'deb', true)).toEqual([
      'apt-get',
      'install',
      '-y',
      '/t/x.deb',
    ]);
  });

  it('diskImageTarget: the installed bundle, else /Applications, else ~/Applications', async () => {
    expect(diskImageTarget('/Users/a/Applications/WrongStack Desktop.app', true, '/Users/a')).toBe(
      '/Users/a/Applications/WrongStack Desktop.app',
    );
    expect(diskImageTarget(undefined, true, '/Users/a')).toBe(
      '/Applications/WrongStack Desktop.app',
    );
    expect(diskImageTarget(undefined, false, '/Users/a')).toBe(
      '/Users/a/Applications/WrongStack Desktop.app',
    );
  });
});

describe('windowsDesktopIsOpen', () => {
  it('reads tasklist; unknown when it cannot run', () => {
    expect(windowsDesktopIsOpen(() => '"wrongstack-desktop-native.exe","4242","Console"\r\n')).toBe(
      true,
    );
    expect(windowsDesktopIsOpen(() => 'INFO: No tasks are running which match the criteria.')).toBe(
      false,
    );
    expect(windowsDesktopIsOpen(() => undefined)).toBeUndefined();
  });
});

describe('installDiskImage (real function, hdiutil/ditto mocked)', () => {
  function setup() {
    const root = mkdtempSync(path.join(os.tmpdir(), 'wstack-dmg-test-'));
    const target = path.join(root, 'Applications', 'WrongStack Desktop.app');
    mkdirSync(target, { recursive: true });
    writeFileSync(path.join(target, 'version'), 'old');
    return { root, target };
  }
  function fakeTools(dittoCode = 0) {
    spawnMock.mockImplementation((command: string, args: string[]) => {
      if (command === 'hdiutil' && args[0] === 'attach') {
        const mount = args[args.indexOf('-mountpoint') + 1] ?? '';
        mkdirSync(path.join(mount, 'WrongStack Desktop.app'), { recursive: true });
        writeFileSync(path.join(mount, 'WrongStack Desktop.app', 'version'), 'new');
      }
      if (command === 'ditto' && dittoCode === 0)
        cpSync(args[0] ?? '', args[1] ?? '', { recursive: true });
      return closeWith(command === 'ditto' ? dittoCode : 0);
    });
  }

  it('replaces the installed bundle, leaves no staging or aside copy, and detaches', async () => {
    const { target } = setup();
    fakeTools();
    expect(await installDiskImage('/dl/x.dmg', target)).toEqual({ bundle: target });
    expect(readFileSync(path.join(target, 'version'), 'utf8')).toBe('new');
    expect(existsSync(`${target}.wstack-new`)).toBe(false);
    expect(existsSync(`${target}.wstack-old`)).toBe(false);
    const commands = spawnMock.mock.calls.map(([command, args]) => `${command} ${args[0]}`);
    expect(commands).toContain('hdiutil detach');
    expect(commands).toContain('xattr -dr');
  });

  it('a failed copy keeps the old bundle untouched', async () => {
    const { target } = setup();
    fakeTools(1);
    const result = await installDiskImage('/dl/x.dmg', target);
    expect(result).toEqual({ error: expect.stringContaining('ditto exited with code 1') });
    expect(readFileSync(path.join(target, 'version'), 'utf8')).toBe('old');
    expect(spawnMock.mock.calls.map(([command, args]) => `${command} ${args[0]}`)).toContain(
      'hdiutil detach',
    );
  });

  it('a failed attach reports it and detaches nothing', async () => {
    spawnMock.mockImplementation(() => closeWith(1));
    expect(await installDiskImage('/dl/x.dmg', undefined)).toEqual({
      error: 'hdiutil attach exited with code 1',
    });
    expect(spawnMock).toHaveBeenCalledTimes(1);
  });
});
