import { EventEmitter } from 'node:events';
import { afterEach, describe, expect, it, vi } from 'vitest';

const spawnMock = vi.hoisted(() => vi.fn());
vi.mock('node:child_process', async (original) => ({
  ...(await original<typeof import('node:child_process')>()),
  spawn: spawnMock,
}));

import { handleHelpVersionShortCircuit } from '../src/boot/short-circuit-flags.js';
import { launchDesktop, windowsStartCommand } from '../src/desktop/desktop-launch.js';
import type { DesktopInstall, DesktopLocation } from '../src/desktop/desktop-locate.js';
import {
  argsAfterDesktop,
  type DesktopSystem,
  runDesktopCommand,
  runDesktopMenuAction,
} from '../src/subcommands/handlers/desktop.js';

const INSTALL: DesktopInstall = {
  source: 'installed',
  app: '/usr/bin/wrongstack-desktop-native',
  engine: '/usr/bin/wrongstack-engine',
};

function fakeSystem(overrides: Partial<DesktopSystem> = {}): DesktopSystem & {
  calls: string[];
  discarded: string[];
} {
  const calls: string[] = [];
  const discarded: string[] = [];
  const system: DesktopSystem = {
    platform: 'linux',
    arch: 'x64',
    cliVersion: '1.5.0',
    downloadDir: '/home/ada/.wrongstack/downloads/desktop',
    locate: (): DesktopLocation => ({ status: 'found', install: INSTALL }),
    installedVersion: () => undefined,
    launch: async (install) => {
      calls.push(`launch ${install.app}`);
    },
    linuxFormat: () => 'deb',
    download: async ({ version, assetName, dir }) => {
      calls.push(`download v${version} ${assetName}`);
      return `${dir}/${assetName}`;
    },
    runWindowsInstaller: async (setup, silent) => {
      calls.push(`setup ${setup}${silent ? ' /S' : ''}`);
      return 0;
    },
    openDiskImage: async (dmg) => {
      calls.push(`open ${dmg}`);
      return 0;
    },
    installLinuxPackage: async () => undefined,
    installDiskImage: async (dmg, existing) => {
      calls.push(`ditto ${dmg} -> ${existing ?? '(Applications)'}`);
      return { bundle: existing ?? '/Applications/WrongStack Desktop.app' };
    },
    discardInstaller: (file) => {
      discarded.push(file);
      return true;
    },
    desktopOpen: () => false,
    runningEngines: () => [],
    fileDigest: () => undefined,
    stopProcess: (pid) => {
      calls.push(`stop ${pid}`);
      return true;
    },
    confirm: async (question) => {
      calls.push(`ask ${question}`);
      return undefined;
    },
    ...overrides,
  };
  return Object.assign(system, { calls, discarded });
}

async function run(args: string[], system: DesktopSystem): Promise<{ code: number; out: string }> {
  let out = '';
  const code = await runDesktopCommand(args, {
    renderer: {
      write: (s: string) => {
        out += s;
      },
    },
    system,
  });
  return { code, out };
}

afterEach(() => {
  spawnMock.mockReset();
});

describe('Desktop launch menu action', () => {
  it('opens an existing installation without starting an installer', async () => {
    const system = fakeSystem();
    await expect(
      runDesktopMenuAction('open', { system, renderer: { write: vi.fn() } }),
    ).resolves.toBe(0);
    expect(system.calls).toEqual([`launch ${INSTALL.app}`]);
  });

  it.each([true, false])('opens only after the installer succeeded (%s)', async (success) => {
    let installed = false;
    const system = fakeSystem({
      platform: 'win32',
      locate: () =>
        installed
          ? { status: 'found', install: INSTALL }
          : { status: 'not-installed', searched: [] },
      runWindowsInstaller: async () => {
        installed = success;
        return success ? 0 : 1;
      },
    });
    await expect(
      runDesktopMenuAction('install', { system, renderer: { write: vi.fn() } }),
    ).resolves.toBe(success ? 0 : 1);
    expect(system.calls.some((call) => call.startsWith('download '))).toBe(true);
    expect(system.calls.includes(`launch ${INSTALL.app}`)).toBe(success);
  });
});

describe('wstack desktop — arguments', () => {
  it('reads the raw argv after `desktop`, keeping --version <x> as a value', async () => {
    const system = fakeSystem();
    const args = argsAfterDesktop(['--verbose', 'desktop', 'install', '--version', '1.4.0']);
    expect((await run(args, system)).code).toBe(0);
    expect((await run(['update', '--version=v1.6.0', '--silent'], system)).code).toBe(0);
    expect(system.calls).toEqual([
      'download v1.4.0 wrongstack-desktop-1.4.0-linux-x64.deb',
      'download v1.6.0 wrongstack-desktop-1.6.0-linux-x64.deb',
    ]);
  });

  it('`--version <x>` after `desktop` is not the global version switch', async () => {
    expect(
      await handleHelpVersionShortCircuit(['desktop', 'install', '--version', '1.4.0']),
    ).toBeNull();
  });

  it.each([
    [['launch'], /Unknown desktop command: launch/],
    [['--force'], /Unknown desktop option: --force/],
    [['install', '--version'], /--version needs a release version/],
    [['install', '--version', 'latest'], /Not a release version: latest/],
    [['path', '--silent'], /install` and `update` only/],
    [['install', 'update'], /Unexpected argument: update/],
  ])('rejects %j as a usage error', async (args, message) => {
    const system = fakeSystem();
    const { code, out } = await run(args, system);
    expect(code).toBe(2);
    expect(out).toMatch(message);
    expect(out).toContain('Usage: wstack desktop');
    expect(system.calls).toEqual([]);
  });

  it('--help prints the usage without touching the system', async () => {
    const system = fakeSystem();
    const { code, out } = await run(['install', '--help'], system);
    expect(code).toBe(0);
    expect(out).toMatch(/^Usage: wstack desktop/);
    expect(system.calls).toEqual([]);
  });
});

describe('wstack desktop — open and path', () => {
  it('launches the located copy and returns', async () => {
    const system = fakeSystem();
    const { code, out } = await run([], system);
    expect(code).toBe(0);
    expect(system.calls).toEqual([`launch ${INSTALL.app}`]);
    expect(out).toContain('Opened WrongStack Desktop');
  });

  it('refuses to open a copy whose engine is missing', async () => {
    const system = fakeSystem({ locate: () => ({ status: 'engine-missing', install: INSTALL }) });
    const { code, out } = await run([], system);
    expect(code).toBe(1);
    expect(system.calls).toEqual([]);
    expect(out).toContain('/usr/bin/wrongstack-engine is missing');
    expect(out).toContain('wstack desktop install');
  });

  it('prints the install hint when nothing is installed', async () => {
    const system = fakeSystem({ locate: () => ({ status: 'not-installed', searched: [] }) });
    const { code, out } = await run([], system);
    expect(code).toBe(1);
    expect(out).toBe(
      'WrongStack Desktop is not installed.\nInstall it with: wstack desktop install\n',
    );
  });

  it('path prints both files, and flags a missing engine', async () => {
    const ok = await run(['path'], fakeSystem());
    expect(ok.code).toBe(0);
    expect(ok.out).toContain(
      `app:    ${INSTALL.app}\nengine: ${INSTALL.engine}\nsource: installed\n`,
    );

    const broken = await run(
      ['path'],
      fakeSystem({ locate: () => ({ status: 'engine-missing', install: INSTALL }) }),
    );
    expect(broken.code).toBe(1);
    expect(broken.out).toContain(`engine: ${INSTALL.engine} (missing)`);
  });
});

describe('wstack desktop install', () => {
  it('Linux: downloads the verified package and prints the sudo command when no terminal can answer sudo', async () => {
    const system = fakeSystem();
    const { code, out } = await run(['install'], system);
    expect(code).toBe(0);
    expect(system.calls).toEqual(['download v1.5.0 wrongstack-desktop-1.5.0-linux-x64.deb']);
    expect(out).toContain(
      'sudo apt install /home/ada/.wrongstack/downloads/desktop/wrongstack-desktop-1.5.0-linux-x64.deb',
    );
  });

  it('Linux on a terminal: hands the verified package to sudo apt itself', async () => {
    const system = fakeSystem();
    system.installLinuxPackage = async (file, format) => {
      system.calls.push(`sudo ${format} ${file}`);
      return 0;
    };
    const { code, out } = await run(['install'], system);
    expect(code).toBe(0);
    expect(system.calls).toEqual([
      'download v1.5.0 wrongstack-desktop-1.5.0-linux-x64.deb',
      'sudo deb /home/ada/.wrongstack/downloads/desktop/wrongstack-desktop-1.5.0-linux-x64.deb',
    ]);
    expect(out).toContain('WrongStack Desktop is installed');
    expect(out).not.toContain('Run:');
    expect(system.discarded).toHaveLength(1);
  });

  it('Linux: a failed sudo install exits 1 and prints the command to retry by hand', async () => {
    const system = fakeSystem({ linuxFormat: () => 'rpm', installLinuxPackage: async () => 1 });
    const { code, out } = await run(['install'], system);
    expect(code).toBe(1);
    expect(out).toContain('dnf exited with code 1.');
    expect(system.discarded).toEqual([]);
    expect(out).toContain(
      'sudo dnf install /home/ada/.wrongstack/downloads/desktop/wrongstack-desktop-1.5.0-linux-x64.rpm',
    );
  });

  it('Linux --silent never runs sudo; it prints the command', async () => {
    const system = fakeSystem();
    system.installLinuxPackage = async () => {
      system.calls.push('sudo');
      return 0;
    };
    const { code, out } = await run(['install', '--silent'], system);
    expect(code).toBe(0);
    expect(system.calls).not.toContain('sudo');
    expect(out).toContain('sudo apt install ');
  });

  it('from `wstack update`: an unreadable or broken copy is not reinstalled, a missing one ignored', async () => {
    const unknown = fakeSystem();
    const first = await run(['update', '--from-update'], unknown);
    expect(first.code).toBe(0);
    expect(unknown.calls).toEqual([]);
    expect(first.out).toContain('Could not read the version');
    expect(first.out).toContain('wstack desktop update');

    const broken = fakeSystem({
      locate: () => ({ status: 'engine-missing', install: INSTALL }),
    });
    expect((await run(['update', '--from-update'], broken)).out).toContain('no engine beside it');
    expect(broken.calls).toEqual([]);

    const absent = fakeSystem({
      locate: () => ({ status: 'not-installed', searched: [] }),
    });
    const none = await run(['update', '--from-update'], absent);
    expect(none.code).toBe(0);
    expect(none.out).toBe('');
    expect(absent.calls).toEqual([]);
  });

  it('--from-update applies to update only', async () => {
    expect((await run(['install', '--from-update'], fakeSystem())).code).toBe(2);
  });

  it('Windows from `wstack update`: quiet when Desktop is closed, the wizard when open or unknown', async () => {
    for (const [open, flag] of [
      [false, ' /S'],
      [true, ''],
      [undefined, ''],
    ] as const) {
      const system = fakeSystem({
        platform: 'win32',
        downloadDir: 'C:\\dl',
        installedVersion: () => '1.4.0',
        desktopOpen: () => open,
      });
      const { out } = await run(['update', '--from-update'], system);
      expect(system.calls.at(-1)).toBe(
        `setup C:\\dl/wrongstack-desktop-1.5.0-windows-x64-setup.exe${flag}`,
      );
      if (open !== false) expect(out).toContain('asks before closing it');
    }
  });

  it('Linux rpm systems get dnf, and a path with spaces is quoted', async () => {
    const system = fakeSystem({ linuxFormat: () => 'rpm', downloadDir: '/home/a b/dl' });
    const { out } = await run(['install', '--version', '1.4.0'], system);
    expect(system.calls).toEqual(['download v1.4.0 wrongstack-desktop-1.4.0-linux-x64.rpm']);
    expect(out).toContain("sudo dnf install '/home/a b/dl/wrongstack-desktop-1.4.0-linux-x64.rpm'");
  });

  it('Linux without dpkg or rpm downloads nothing', async () => {
    const system = fakeSystem({ linuxFormat: () => undefined });
    const { code, out } = await run(['install'], system);
    expect(code).toBe(1);
    expect(system.calls).toEqual([]);
    expect(out).toContain('releases/tag/v1.5.0');
  });

  it('Windows: runs the setup, /S only with --silent', async () => {
    const system = fakeSystem({ platform: 'win32', arch: 'arm64', downloadDir: 'C:\\dl' });
    expect((await run(['install'], system)).code).toBe(0);
    expect((await run(['install', '--silent'], system)).code).toBe(0);
    expect(system.calls).toEqual([
      'download v1.5.0 wrongstack-desktop-1.5.0-windows-arm64-setup.exe',
      'setup C:\\dl/wrongstack-desktop-1.5.0-windows-arm64-setup.exe',
      'download v1.5.0 wrongstack-desktop-1.5.0-windows-arm64-setup.exe',
      'setup C:\\dl/wrongstack-desktop-1.5.0-windows-arm64-setup.exe /S',
    ]);
  });

  describe('Windows: engines left running from before the install', () => {
    const NEW_ENGINE = 'C:\\Program Files\\WrongStack Desktop\\wrongstack-engine.exe';
    const OLD_COPY =
      'C:\\Users\\ada\\AppData\\Local\\desktop-v2-native\\hosts\\a1\\wrongstack-engine.exe';
    const NEW_COPY =
      'C:\\Users\\ada\\AppData\\Local\\desktop-v2-native\\hosts\\b2\\wrongstack-engine.exe';
    const engines = () => [
      { pid: 11, path: OLD_COPY },
      { pid: 12, path: OLD_COPY.toUpperCase() },
      { pid: 13, path: NEW_COPY },
      { pid: 14 },
    ];
    const windows = (overrides: Partial<DesktopSystem> = {}) => {
      const digests = vi.fn((file: string) =>
        file === NEW_ENGINE || file === NEW_COPY ? 'new' : 'old',
      );
      const system = fakeSystem({
        platform: 'win32',
        locate: () => ({
          status: 'found',
          install: { source: 'installed', app: 'C:\\x\\app.exe', engine: NEW_ENGINE },
        }),
        runningEngines: engines,
        fileDigest: digests,
        ...overrides,
      });
      return { system, digests };
    };

    it('lists the old-build engines, asks, and stops only those on yes', async () => {
      const { system, digests } = windows();
      system.confirm = async (question) => {
        system.calls.push(`ask ${question}`);
        return true;
      };
      const { code, out } = await run(['update'], system);
      expect(code).toBe(0);
      expect(out).toContain('3 WrongStack engines are still running from before this install');
      expect(out).toContain(`PID 11  ${OLD_COPY}`);
      expect(out).toContain('PID 14  (path hidden)');
      expect(out).not.toContain('PID 13');
      expect(out).toContain('Stopped 3 of 3.');
      expect(system.calls.slice(-4)).toEqual([
        'ask Stop them now? Conversations running in them will end.',
        'stop 11',
        'stop 12',
        'stop 14',
      ]);
      // One read per engine file, case-insensitively, plus the newly installed engine.
      expect(digests).toHaveBeenCalledTimes(3);
    });

    it('stops nothing on no, and does not ask during a silent install', async () => {
      const { system } = windows();
      system.confirm = async () => false;
      const no = await run(['install'], system);
      expect(no.out).toContain('Left them running.');
      expect(system.calls.some((call) => call.startsWith('stop'))).toBe(false);

      const silent = windows().system;
      const quiet = await run(['install', '--silent'], silent);
      expect(quiet.code).toBe(0);
      expect(quiet.out).toContain('They keep running.');
      expect(silent.calls.some((call) => /^(ask|stop)/.test(call))).toBe(false);
    });

    it('says which engines it could not stop', async () => {
      const { system } = windows({ stopProcess: (pid) => pid !== 12 });
      system.confirm = async () => true;
      const { code, out } = await run(['install'], system);
      expect(code).toBe(0);
      expect(out).toContain('Stopped 2 of 3.');
      expect(out).toContain('Could not stop PID 12');
    });

    it('after yes, stops only engines that are still the same process (pid and file)', async () => {
      // While the question waited: 11 exited and its pid went to another program, 12 exited.
      const lists = [
        engines(),
        [{ pid: 11, path: 'C:\\Windows\\notepad.exe' }, { pid: 13, path: NEW_COPY }, { pid: 14 }],
      ];
      const { system } = windows({ runningEngines: () => lists.shift() });
      system.confirm = async () => true;
      const { code, out } = await run(['install'], system);
      expect(code).toBe(0);
      expect(out).toContain('2 of them had already exited.');
      expect(out).toContain('Stopped 1 of 3.');
      expect(system.calls.filter((call) => call.startsWith('stop'))).toEqual(['stop 14']);
    });

    it('stops nothing when the process list cannot be read again', async () => {
      const lists: Array<ReturnType<typeof engines> | undefined> = [engines(), undefined];
      const { system } = windows({ runningEngines: () => lists.shift() });
      system.confirm = async () => true;
      const { out } = await run(['install'], system);
      expect(out).toContain('Could not read the process list again; stopped nothing.');
      expect(system.calls.some((call) => call.startsWith('stop'))).toBe(false);
    });

    it('stays quiet when no old engine runs or the list cannot be read', async () => {
      for (const runningEngines of [
        () => [],
        () => undefined,
        () => [{ pid: 13, path: NEW_COPY }],
      ]) {
        const { system } = windows({ runningEngines });
        const { out } = await run(['install'], system);
        expect(out).not.toContain('still running');
        expect(system.calls.some((call) => call.startsWith('ask'))).toBe(false);
      }
    });

    it('leaves a failed install alone, and never looks on macOS or Linux', async () => {
      const runningEngines = vi.fn(engines);
      const failed = windows({ runningEngines, runWindowsInstaller: async () => 1 }).system;
      expect((await run(['install'], failed)).code).toBe(1);
      for (const platform of ['darwin', 'linux'] as const)
        await run(['install'], fakeSystem({ platform, runningEngines }));
      expect(runningEngines).not.toHaveBeenCalled();
    });
  });

  it('Windows: a failing installer fails the command', async () => {
    const system = fakeSystem({ platform: 'win32', runWindowsInstaller: async () => 2 });
    const { code, out } = await run(['install'], system);
    expect(code).toBe(1);
    expect(out).toContain('exited with code 2');
  });

  it('macOS: copies the app over the installed bundle without a drag, then drops the .dmg', async () => {
    const bundle = '/Applications/WrongStack Desktop.app';
    const system = fakeSystem({
      platform: 'darwin',
      arch: 'arm64',
      locate: () => ({ status: 'found', install: { ...INSTALL, bundle } }),
    });
    const { code, out } = await run(['install'], system);
    expect(code).toBe(0);
    expect(system.calls[1]).toMatch(
      /^ditto .*wrongstack-desktop-1\.5\.0-macos-arm64\.dmg -> \/Applications\/WrongStack Desktop\.app$/,
    );
    expect(system.calls.some((call) => call.startsWith('open '))).toBe(false);
    expect(out).toContain(`installed in ${bundle}`);
    expect(system.discarded).toEqual([
      '/home/ada/.wrongstack/downloads/desktop/wrongstack-desktop-1.5.0-macos-arm64.dmg',
    ]);
  });

  it('macOS: a portable copy is never overwritten; a fresh install goes to Applications', async () => {
    const system = fakeSystem({
      platform: 'darwin',
      arch: 'arm64',
      locate: () => ({
        status: 'found',
        install: {
          ...INSTALL,
          source: 'portable',
          bundle: '/repo/dist-native/x/WrongStack Desktop.app',
        },
      }),
    });
    await run(['install'], system);
    expect(system.calls[1]).toMatch(/-> \(Applications\)$/);
  });

  it('macOS: when the automatic copy fails, it opens the disk image and explains the drag', async () => {
    const system = fakeSystem({
      platform: 'darwin',
      arch: 'arm64',
      installDiskImage: async () => ({ error: 'hdiutil attach exited with code 1' }),
    });
    const { code, out } = await run(['install'], system);
    expect(code).toBe(0);
    expect(system.calls[1]).toMatch(/^open .*wrongstack-desktop-1\.5\.0-macos-arm64\.dmg$/);
    expect(out).toContain('hdiutil attach exited with code 1');
    expect(out).toContain('Drag WrongStack Desktop into Applications');
    expect(system.discarded).toEqual([]);
  });

  it('a refused download (checksum) installs nothing', async () => {
    const runWindowsInstaller = vi.fn(async () => 0);
    const system = fakeSystem({
      platform: 'win32',
      download: async () => {
        throw new Error('x does not match DESKTOP-SHA256SUMS');
      },
      runWindowsInstaller,
    });
    const { code, out } = await run(['install'], system);
    expect(code).toBe(1);
    expect(out).toContain('does not match DESKTOP-SHA256SUMS');
    expect(runWindowsInstaller).not.toHaveBeenCalled();
  });

  it('a dev build without a release version asks for --version', async () => {
    const system = fakeSystem({ cliVersion: 'dev' });
    const { code, out } = await run(['install'], system);
    expect(code).toBe(2);
    expect(out).toContain('pass --version <x>');
  });
});

describe('wstack desktop update', () => {
  it('does nothing when the installed copy is current', async () => {
    const system = fakeSystem({ installedVersion: () => '1.5.0' });
    const { code, out } = await run(['update'], system);
    expect(code).toBe(0);
    expect(system.calls).toEqual([]);
    expect(out).toContain('v1.5.0 is up to date');
  });

  it('installs when the installed copy is older', async () => {
    const system = fakeSystem({ installedVersion: () => '1.4.9' });
    const { out } = await run(['update'], system);
    expect(system.calls).toEqual(['download v1.5.0 wrongstack-desktop-1.5.0-linux-x64.deb']);
    expect(out).toContain('Updating WrongStack Desktop v1.4.9 to v1.5.0');
  });

  it('reinstalls with a note when the version cannot be read, or the engine is missing', async () => {
    const unknown = await run(['update'], fakeSystem());
    expect(unknown.out).toContain('Could not read the version');
    const broken = fakeSystem({
      installedVersion: () => '1.5.0',
      locate: () => ({ status: 'engine-missing', install: INSTALL }),
    });
    const repaired = await run(['update'], broken);
    expect(repaired.out).toContain('no engine beside it; reinstalling');
    expect(broken.calls).toHaveLength(1);
  });
});

describe('launchDesktop', () => {
  function fakeChild() {
    const child = Object.assign(new EventEmitter(), { unref: vi.fn() });
    setImmediate(() => child.emit('spawn'));
    return child;
  }

  it('Windows starts the GUI through a hidden, detached cmd start with its own quoting', async () => {
    const children: Array<ReturnType<typeof fakeChild>> = [];
    spawnMock.mockImplementation(() => {
      const child = fakeChild();
      children.push(child);
      return child;
    });
    const app = 'C:\\Users\\ada\\AppData\\Local\\WrongStack Desktop\\wrongstack-desktop-native.exe';
    await launchDesktop({ ...INSTALL, app }, 'win32', {
      ComSpec: 'C:\\Windows\\system32\\cmd.exe',
      WRONGSTACK_NODE_ENV_DEFAULTED: '1',
      NODE_ENV: 'production',
      KEEP: 'yes',
    });
    expect(spawnMock).toHaveBeenCalledTimes(1);
    const [command, args, options] = spawnMock.mock.calls[0] ?? [];
    expect(command).toBe('C:\\Windows\\system32\\cmd.exe');
    expect(args).toEqual(['/d', '/c', 'start', '""', `"${app}"`]);
    expect(options).toMatchObject({
      cwd: 'C:\\Users\\ada\\AppData\\Local\\WrongStack Desktop',
      detached: true,
      windowsHide: true,
      stdio: 'ignore',
      windowsVerbatimArguments: true,
      env: { KEEP: 'yes' },
    });
    // The NODE_ENV default this CLI injected for itself does not reach the app.
    expect(options.env).not.toHaveProperty('NODE_ENV');
    expect(children[0]?.unref).toHaveBeenCalled();
  });

  it('macOS opens the bundle; Linux runs the executable', async () => {
    spawnMock.mockImplementation(() => fakeChild());
    await launchDesktop(
      { ...INSTALL, bundle: '/Applications/WrongStack Desktop.app' },
      'darwin',
      {},
    );
    await launchDesktop(INSTALL, 'linux', {});
    expect(spawnMock.mock.calls.map(([command, args]) => [command, args])).toEqual([
      ['open', ['/Applications/WrongStack Desktop.app']],
      [INSTALL.app, []],
    ]);
  });

  it('rejects when the program cannot be started', async () => {
    spawnMock.mockImplementation(() => {
      const child = Object.assign(new EventEmitter(), { unref: vi.fn() });
      setImmediate(() => child.emit('error', new Error('ENOENT')));
      return child;
    });
    await expect(launchDesktop(INSTALL, 'linux', {})).rejects.toThrow('ENOENT');
  });

  it('builds the installer command with /wait, and refuses paths cmd.exe would rewrite', () => {
    expect(windowsStartCommand('C:\\dl\\setup.exe', { wait: true, args: ['/S'] }).args).toEqual([
      '/d',
      '/c',
      'start',
      '""',
      '/wait',
      '"C:\\dl\\setup.exe"',
      '/S',
    ]);
    expect(() => windowsStartCommand('C:\\%TEMP%\\x.exe')).toThrow(/cmd\.exe would rewrite/);
  });
});
