/**
 * The operating-system side of `wstack desktop`: reading what is installed and
 * handing a downloaded installer to the OS. Every child here gets the
 * filtered `buildChildEnv()` environment; none of them needs a credential.
 */
import { spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  accessSync,
  chmodSync,
  copyFileSync,
  constants as fsConstants,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
} from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { buildChildEnv } from '@wrongstack/core/utils';
import { windowsStartCommand } from './desktop-launch.js';
import { DESKTOP_PRODUCT_NAME, type DesktopHost, type DesktopInstall } from './desktop-locate.js';
import type { LinuxPackageFormat } from './desktop-release.js';

/** Tauri's NSIS template records the per-user install under this HKCU key. */
const WINDOWS_UNINSTALL_KEY = `HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\${DESKTOP_PRODUCT_NAME}`;
const QUERY_TIMEOUT_MS = 10_000;
const VERSION_IN_TEXT = /\d+\.\d+\.\d+(?:-[0-9A-Za-z.]+)?/;
/** dpkg-query's `-f=${Version}` (assembled so it does not read as a template placeholder). */
const DPKG_VERSION_FORMAT = `-f=${'$'}{Version}`;

/** `Name    REG_SZ    Value` lines of `reg query` → map (surrounding quotes removed). */
function parseRegQuery(output: string): Map<string, string> {
  const values = new Map<string, string>();
  for (const line of output.split(/\r?\n/)) {
    const match = line.match(/^\s+(.+?)\s{2,}REG_[A-Z_]+\s{2,}(.*?)\s*$/);
    if (match?.[1] && match[2] !== undefined) {
      values.set(match[1], match[2].replace(/^"(.*)"$/, '$1'));
    }
  }
  return values;
}

function quietText(command: string, args: string[]): string | undefined {
  try {
    const result = spawnSync(command, args, {
      encoding: 'utf8',
      env: buildChildEnv(),
      stdio: ['ignore', 'pipe', 'ignore'],
      timeout: QUERY_TIMEOUT_MS,
      windowsHide: true,
    });
    return result.status === 0 && typeof result.stdout === 'string' ? result.stdout : undefined;
  } catch {
    return undefined;
  }
}

/** The values the Windows installer recorded (`InstallLocation`, `DisplayVersion`, …). */
export function readWindowsInstallRecord(
  env: NodeJS.ProcessEnv = process.env,
  run: (command: string, args: string[]) => string | undefined = quietText,
): Map<string, string> | undefined {
  const reg = path.win32.join(env['SystemRoot'] || 'C:\\Windows', 'System32', 'reg.exe');
  const output = run(reg, ['query', WINDOWS_UNINSTALL_KEY]);
  return output === undefined ? undefined : parseRegQuery(output);
}

/** `CFBundleShortVersionString` of an XML Info.plist. */
function plistShortVersion(plist: string): string | undefined {
  const match = plist.match(
    /<key>\s*CFBundleShortVersionString\s*<\/key>\s*<string>\s*([^<]+?)\s*<\/string>/,
  );
  return match?.[1];
}

function versionIn(text: string | undefined): string | undefined {
  return text?.match(VERSION_IN_TEXT)?.[0];
}

/** The first `PATH` directory holding `name`, when any. */
function findOnPath(host: DesktopHost, name: string): string | undefined {
  const p = host.platform === 'win32' ? path.win32 : path.posix;
  const dirs = (host.env['PATH'] ?? '').split(host.platform === 'win32' ? ';' : ':');
  for (const dir of dirs) {
    if (!dir) continue;
    const file = p.join(dir, name);
    if (host.isFile(file)) return file;
  }
  return undefined;
}

/** `deb` on a dpkg system, `rpm` on an rpm one, undefined when neither tool is present. */
export function detectLinuxPackageFormat(host: DesktopHost): LinuxPackageFormat | undefined {
  if (findOnPath(host, 'dpkg')) return 'deb';
  if (findOnPath(host, 'rpm')) return 'rpm';
  return undefined;
}

/**
 * The version of an installed copy, when the platform records one: the
 * Windows uninstall entry, the bundle's Info.plist, or the owning dpkg/rpm
 * package. Portable and override copies record none.
 */
export function readInstalledDesktopVersion(
  install: DesktopInstall,
  host: DesktopHost,
  windowsRecord?: () => Map<string, string> | undefined,
): string | undefined {
  if (install.source !== 'installed') return undefined;
  if (host.platform === 'win32') {
    return versionIn(
      (windowsRecord ?? (() => readWindowsInstallRecord(host.env)))()?.get('DisplayVersion'),
    );
  }
  if (host.platform === 'darwin') {
    if (!install.bundle) return undefined;
    const plist = host.readText(path.posix.join(install.bundle, 'Contents', 'Info.plist'));
    return plist === undefined ? undefined : versionIn(plistShortVersion(plist));
  }
  if (findOnPath(host, 'dpkg-query')) {
    const owner = quietText('dpkg-query', ['-S', install.app])?.split(':')[0]?.trim();
    if (owner) {
      // A Debian revision (`1.5.0-1`) is packaging, not an application prerelease.
      const raw = quietText('dpkg-query', ['-W', DPKG_VERSION_FORMAT, owner]);
      const version = versionIn(raw?.trim().replace(/-\d+$/, ''));
      if (version) return version;
    }
  }
  if (findOnPath(host, 'rpm')) {
    return versionIn(quietText('rpm', ['-qf', '--qf', '%{VERSION}', install.app]));
  }
  return undefined;
}

/** A running `wrongstack-engine.exe`; `path` is missing when Windows hides it (another user, elevated). */
export interface RunningEngine {
  pid: number;
  path?: string | undefined;
}

const ENGINE_QUERY =
  'Get-CimInstance Win32_Process -Filter "Name=\'wrongstack-engine.exe\'" | ' +
  'Select-Object ProcessId,ExecutablePath | ConvertTo-Json -Compress';

/** `ConvertTo-Json` output of {@link ENGINE_QUERY}: one object, an array, or nothing. */
function parseRunningEngines(output: string): RunningEngine[] | undefined {
  const raw = output.trim();
  if (!raw) return [];
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return undefined;
  }
  const rows = Array.isArray(parsed) ? parsed : [parsed];
  const engines: RunningEngine[] = [];
  for (const row of rows) {
    if (!row || typeof row !== 'object') continue;
    const { ProcessId: pid, ExecutablePath: file } = row as Record<string, unknown>;
    if (typeof pid !== 'number' || !Number.isSafeInteger(pid) || pid <= 0) continue;
    engines.push({ pid, path: typeof file === 'string' && file ? file : undefined });
  }
  return engines;
}

/**
 * Every running Desktop engine on Windows, including the private copies session hosts
 * start from (`hosts\<uuid>\`). Undefined when the process list cannot be read.
 */
export function listWindowsEngines(
  env: NodeJS.ProcessEnv = process.env,
  run: (command: string, args: string[]) => string | undefined = quietText,
): RunningEngine[] | undefined {
  const powershell = path.win32.join(
    env['SystemRoot'] || 'C:\\Windows',
    'System32',
    'WindowsPowerShell',
    'v1.0',
    'powershell.exe',
  );
  const output = run(powershell, ['-NoProfile', '-NonInteractive', '-Command', ENGINE_QUERY]);
  return output === undefined ? undefined : parseRunningEngines(output);
}

/**
 * Windows: whether the Desktop window process is running. Undefined when the process list cannot
 * be read. The NSIS setup closes a running app without asking under /S, so a quiet install is
 * only chosen when this is false.
 */
export function windowsDesktopIsOpen(
  run: (command: string, args: string[]) => string | undefined = quietText,
): boolean | undefined {
  const output = run('tasklist', [
    '/FI',
    'IMAGENAME eq wrongstack-desktop-native.exe',
    '/NH',
    '/FO',
    'CSV',
  ]);
  if (output === undefined) return undefined;
  return /"wrongstack-desktop-native\.exe"/i.test(output);
}

/** SHA-256 of a file, or undefined when it cannot be read. */
export function fileDigest(file: string): string | undefined {
  try {
    return createHash('sha256').update(readFileSync(file)).digest('hex');
  } catch {
    return undefined;
  }
}

/** End a process; false when it is already gone or cannot be stopped from here. */
export function stopProcess(pid: number): boolean {
  try {
    process.kill(pid);
    return true;
  } catch {
    return false;
  }
}

function exitCode(
  command: string,
  args: string[],
  options: { cwd?: string | undefined; verbatim: boolean },
): Promise<number> {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, {
      cwd: options.cwd,
      env: buildChildEnv(),
      stdio: 'ignore',
      windowsHide: true,
      windowsVerbatimArguments: options.verbatim,
    });
    child.once('error', reject);
    child.once('close', (code) => resolve(code ?? 1));
  });
}

/** Run the NSIS setup and wait for it; `silent` passes `/S`. Resolves to its exit code. */
export function runWindowsInstaller(setup: string, silent: boolean): Promise<number> {
  const start = windowsStartCommand(setup, {
    wait: true,
    args: silent ? ['/S'] : [],
    comspec: process.env['ComSpec'] || 'cmd.exe',
  });
  return exitCode(start.command, start.args, { cwd: start.cwd, verbatim: true });
}

/** Mount a disk image in Finder. Resolves to `open`'s exit code. */
export function openDiskImage(dmg: string): Promise<number> {
  return exitCode('open', [dmg], { verbatim: false });
}

/** The argv that installs a local package: apt-get (stable for scripts, unlike apt) or dnf. */
export function linuxInstallArgv(
  copy: string,
  format: LinuxPackageFormat,
  root: boolean,
): string[] {
  const manager =
    format === 'rpm' ? ['dnf', 'install', '-y', copy] : ['apt-get', 'install', '-y', copy];
  return root ? manager : ['sudo', ...manager];
}

/**
 * Install a verified .deb/.rpm through `sudo apt-get|dnf install -y` (directly when already
 * root). sudo asks for the password on the terminal itself; wstack never sees it. Undefined when
 * sudo would need a terminal and there is none.
 *
 * The package is copied to a world-readable temp directory first: apt reads local packages as
 * its unprivileged `_apt` user, which cannot enter the private `~/.wrongstack` tree (otherwise
 * apt falls back to an unsandboxed root read and prints a permission notice).
 */
export async function installLinuxPackage(
  file: string,
  format: LinuxPackageFormat,
): Promise<number | undefined> {
  const root = process.getuid?.() === 0;
  if (!root && (!process.stdin.isTTY || !process.stdout.isTTY)) return undefined;
  const dir = mkdtempSync(path.join(os.tmpdir(), 'wrongstack-desktop-'));
  try {
    chmodSync(dir, 0o755);
    const copy = path.join(dir, path.basename(file));
    copyFileSync(file, copy);
    chmodSync(copy, 0o644);
    const [command = 'sudo', ...args] = linuxInstallArgv(copy, format, root);
    return await new Promise<number>((resolve, reject) => {
      const child = spawn(command, args, {
        env: buildChildEnv(),
        stdio: 'inherit',
      });
      child.once('error', reject);
      child.once('close', (code) => resolve(code ?? 1));
    });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

export type DiskImageInstall = { bundle: string } | { error: string };

/** Where the bundle goes: over the copy already installed, else /Applications, else ~/Applications. */
export function diskImageTarget(
  existingBundle: string | undefined,
  applicationsWritable: boolean,
  homeDir: string,
): string {
  if (existingBundle) return existingBundle;
  const bundleName = `${DESKTOP_PRODUCT_NAME}.app`;
  return applicationsWritable
    ? path.posix.join('/Applications', bundleName)
    : path.posix.join(homeDir, 'Applications', bundleName);
}

/**
 * macOS: what dragging the app into Applications does, without the drag. Mounts the verified
 * `.dmg` out of sight, copies its `.app` beside the target with `ditto`, swaps it in, clears the
 * quarantine flag and detaches. The old bundle is replaced only once the new copy is complete.
 */
export async function installDiskImage(
  dmg: string,
  existingBundle: string | undefined,
): Promise<DiskImageInstall> {
  const mount = mkdtempSync(path.join(os.tmpdir(), 'wrongstack-dmg-'));
  let attached = false;
  try {
    const attach = await exitCode(
      'hdiutil',
      ['attach', '-nobrowse', '-readonly', '-noautoopen', '-mountpoint', mount, dmg],
      { verbatim: false },
    );
    if (attach !== 0) return { error: `hdiutil attach exited with code ${attach}` };
    attached = true;
    const app = readdirSync(mount).find((name) => name.endsWith('.app'));
    if (!app) return { error: 'the disk image holds no .app' };
    let writable = false;
    try {
      accessSync('/Applications', fsConstants.W_OK);
      writable = true;
    } catch {}
    const target = diskImageTarget(existingBundle, writable, os.homedir());
    mkdirSync(path.dirname(target), { recursive: true });
    const staging = `${target}.wstack-new`;
    rmSync(staging, { recursive: true, force: true });
    const copied = await exitCode('ditto', [path.join(mount, app), staging], { verbatim: false });
    if (copied !== 0) {
      rmSync(staging, { recursive: true, force: true });
      return { error: `ditto exited with code ${copied} copying into ${path.dirname(target)}` };
    }
    // Swap like swapIntoPlace: the old bundle steps aside first and comes back if the new one
    // cannot take its place, so a failure never leaves the user without an app.
    const aside = `${target}.wstack-old`;
    rmSync(aside, { recursive: true, force: true });
    let movedAside = false;
    try {
      try {
        renameSync(target, aside);
        movedAside = true;
      } catch (err) {
        if ((err as NodeJS.ErrnoException).code !== 'ENOENT') throw err;
      }
      renameSync(staging, target);
    } catch (err) {
      if (movedAside) {
        try {
          renameSync(aside, target);
        } catch {}
      }
      rmSync(staging, { recursive: true, force: true });
      return { error: `could not replace ${target}: ${(err as Error).message}` };
    }
    rmSync(aside, { recursive: true, force: true });
    await exitCode('xattr', ['-dr', 'com.apple.quarantine', target], { verbatim: false }).catch(
      () => 1,
    );
    return { bundle: target };
  } catch (err) {
    return { error: (err as Error).message };
  } finally {
    if (attached) {
      await exitCode('hdiutil', ['detach', mount, '-quiet'], { verbatim: false }).catch(() => 1);
    }
    rmSync(mount, { recursive: true, force: true });
  }
}

/** Remove a downloaded installer once it is installed; true when it is gone. */
export function discardInstaller(file: string): boolean {
  try {
    rmSync(file, { force: true });
    return true;
  } catch {
    return false;
  }
}
