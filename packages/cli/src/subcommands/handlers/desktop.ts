/**
 * `wstack desktop` — open, install and update WrongStack Desktop.
 *
 * Dispatched from `boot()` before any config is read, like `wstack update`:
 * none of it needs a provider, a profile or the DI container. It reads its own
 * arguments from the raw argv because the global parser treats `--version`
 * as the "print the CLI version" switch.
 */
import * as os from 'node:os';
import * as path from 'node:path';
import { createInterface } from 'node:readline';
import { toErrorMessage, wstackGlobalRoot } from '@wrongstack/core/utils';
import { launchDesktop } from '../../desktop/desktop-launch.js';
import {
  DESKTOP_APP_OVERRIDE_ENV,
  type DesktopHost,
  type DesktopInstall,
  type DesktopLocation,
  locateDesktop,
  systemDesktopHost,
} from '../../desktop/desktop-locate.js';
import {
  DESKTOP_SUMS_ASSET,
  type DesktopDownloadRequest,
  desktopInstallerName,
  desktopReleasePage,
  downloadDesktopInstaller,
  type LinuxPackageFormat,
  normalizeDesktopVersion,
} from '../../desktop/desktop-release.js';
import {
  type DiskImageInstall,
  detectLinuxPackageFormat,
  discardInstaller,
  fileDigest,
  installDiskImage,
  installLinuxPackage,
  listWindowsEngines,
  openDiskImage,
  type RunningEngine,
  readInstalledDesktopVersion,
  readWindowsInstallRecord,
  runWindowsInstaller,
  stopProcess,
  windowsDesktopIsOpen,
} from '../../desktop/desktop-system.js';
import type { TerminalRenderer } from '../../renderer.js';
import { isNewer } from '../../update-check.js';
import { CLI_VERSION } from '../../version.js';
import type { SubcommandHandler } from '../contracts.js';

type Output = Pick<TerminalRenderer, 'write'>;
type DesktopAction = 'open' | 'install' | 'update' | 'path' | 'help';

export interface DesktopArgs {
  action: DesktopAction;
  /** Release to install instead of the CLI's own version. */
  version?: string | undefined;
  silent: boolean;
  /**
   * Internal: `wstack update` is asking. A copy that cannot be read is not reinstalled (that
   * would download and prompt on every update), and Windows installs quietly when Desktop is not
   * open.
   */
  fromUpdate?: boolean | undefined;
}

/** Everything `wstack desktop` touches outside this module; tests replace it whole. */
export interface DesktopSystem {
  platform: NodeJS.Platform;
  arch: string;
  cliVersion: string;
  /** Where verified installers are kept. */
  downloadDir: string;
  locate(): DesktopLocation;
  installedVersion(install: DesktopInstall): string | undefined;
  launch(install: DesktopInstall): Promise<void>;
  linuxFormat(): LinuxPackageFormat | undefined;
  download(request: DesktopDownloadRequest): Promise<string>;
  runWindowsInstaller(setup: string, silent: boolean): Promise<number>;
  openDiskImage(dmg: string): Promise<number>;
  /**
   * Run `sudo apt|dnf install -y` on a verified package (sudo asks for the password itself).
   * Undefined when there is no terminal for sudo to ask on.
   */
  installLinuxPackage(file: string, format: LinuxPackageFormat): Promise<number | undefined>;
  /** macOS: copy the image's `.app` over `existingBundle` (or into Applications) without a drag. */
  installDiskImage(dmg: string, existingBundle: string | undefined): Promise<DiskImageInstall>;
  /** Delete a downloaded installer after it installed; false when it could not be removed. */
  discardInstaller(file: string): boolean;
  /** Windows: whether the Desktop window is open; undefined when unknown. False elsewhere. */
  desktopOpen(): boolean | undefined;
  /** Running Desktop engines (Windows); undefined when the process list cannot be read. */
  runningEngines(): RunningEngine[] | undefined;
  fileDigest(file: string): string | undefined;
  stopProcess(pid: number): boolean;
  /** A yes/no answer from the user; undefined when nobody can answer (no terminal). */
  confirm(question: string): Promise<boolean | undefined>;
}

const DESKTOP_USAGE = [
  'Usage: wstack desktop [install | update | path] [--version <x>] [--silent]',
  '',
  '  wstack desktop           Open WrongStack Desktop',
  "  wstack desktop install   Download this platform's installer, verify it, install it",
  '  wstack desktop update    Install when the installed copy is older than the release',
  '  wstack desktop path      Print the application and engine paths',
  '',
  'Options (install, update):',
  "  --version <x>   Release to install (default: this CLI's version)",
  '  --silent        Windows: run the installer without its wizard (/S);',
  '                  Linux: print the sudo command instead of running it',
  '',
  `${DESKTOP_APP_OVERRIDE_ENV}=<executable | directory | .app> selects a specific copy.`,
  '',
].join('\n');

const ACTIONS: readonly DesktopAction[] = ['open', 'install', 'update', 'path', 'help'];

/** The arguments after `desktop` in a raw argv. */
export function argsAfterDesktop(argv: readonly string[]): string[] {
  const at = argv.indexOf('desktop');
  return at === -1 ? [] : argv.slice(at + 1);
}

/** Parse `wstack desktop` arguments; a string is a usage error. */
function parseDesktopArgs(args: readonly string[]): DesktopArgs | string {
  let action: DesktopAction | undefined;
  let version: string | undefined;
  let silent = false;
  let fromUpdate = false;
  for (let i = 0; i < args.length; i++) {
    const arg = args[i] ?? '';
    if (arg === '--help' || arg === '-h') return { action: 'help', silent };
    if (arg === '--silent') {
      silent = true;
      continue;
    }
    if (arg === '--from-update') {
      fromUpdate = true;
      continue;
    }
    const versionFlag = arg.match(/^--(version|release)(?:=(.*))?$/);
    if (versionFlag) {
      const raw = versionFlag[2] ?? args[++i];
      if (raw === undefined || raw.startsWith('-'))
        return `--${versionFlag[1]} needs a release version`;
      version = normalizeDesktopVersion(raw);
      if (!version) return `Not a release version: ${raw}`;
      continue;
    }
    if (arg.startsWith('-')) return `Unknown desktop option: ${arg}`;
    if (action) return `Unexpected argument: ${arg}`;
    if (!ACTIONS.includes(arg as DesktopAction)) return `Unknown desktop command: ${arg}`;
    action = arg as DesktopAction;
  }
  const resolved = action ?? 'open';
  if ((version || silent) && resolved !== 'install' && resolved !== 'update') {
    return '--version and --silent apply to `wstack desktop install` and `update` only';
  }
  if (fromUpdate && resolved !== 'update') return '--from-update applies to `update` only';
  return { action: resolved, version, silent, fromUpdate };
}

/** Quote `value` for a POSIX shell when it needs it. */
function shellQuote(value: string): string {
  return /^[\w@%+=:,./-]+$/.test(value) ? value : `'${value.replace(/'/g, `'\\''`)}'`;
}

function installHint(): string {
  return 'Install it with: wstack desktop install\n';
}

function describeMissingEngine(install: DesktopInstall): string {
  return (
    `WrongStack Desktop at ${install.app} has no engine beside it (${install.engine} is missing).\n` +
    'The application cannot start without it; refusing to open it.\n' +
    'Reinstall with: wstack desktop install\n'
  );
}

function describeNotInstalled(
  location: Extract<DesktopLocation, { status: 'not-installed' }>,
): string {
  return `${location.problem ?? 'WrongStack Desktop is not installed.'}\n${installHint()}`;
}

async function openDesktop(system: DesktopSystem, out: Output): Promise<number> {
  const location = system.locate();
  if (location.status === 'not-installed') {
    out.write(describeNotInstalled(location));
    return 1;
  }
  if (location.status === 'engine-missing') {
    out.write(describeMissingEngine(location.install));
    return 1;
  }
  try {
    await system.launch(location.install);
  } catch (err) {
    out.write(`Could not open ${location.install.app}: ${toErrorMessage(err)}\n`);
    return 1;
  }
  out.write(`Opened WrongStack Desktop (${location.install.bundle ?? location.install.app}).\n`);
  return 0;
}

function printPaths(system: DesktopSystem, out: Output): number {
  const location = system.locate();
  if (location.status === 'not-installed') {
    out.write(describeNotInstalled(location));
    return 1;
  }
  const { install } = location;
  const missing = location.status === 'engine-missing' ? ' (missing)' : '';
  out.write(
    `app:    ${install.app}\nengine: ${install.engine}${missing}\nsource: ${install.source}\n`,
  );
  if (install.bundle) out.write(`bundle: ${install.bundle}\n`);
  if (missing) out.write(describeMissingEngine(install));
  return missing ? 1 : 0;
}

/** For `update`: undefined to go ahead, or the exit code when nothing needs installing. */
function updateDecision(
  system: DesktopSystem,
  version: string,
  out: Output,
  fromUpdate = false,
): number | undefined {
  const location = system.locate();
  const reinstallHint = 'Reinstall it with: wstack desktop update\n';
  if (location.status === 'not-installed') {
    if (fromUpdate) return 0;
    out.write(`WrongStack Desktop is not installed; installing v${version}.\n`);
    return undefined;
  }
  if (location.status === 'engine-missing') {
    if (fromUpdate) {
      out.write(`The installed WrongStack Desktop has no engine beside it. ${reinstallHint}`);
      return 0;
    }
    out.write(`The installed copy has no engine beside it; reinstalling v${version}.\n`);
    return undefined;
  }
  const installed = system.installedVersion(location.install);
  if (installed === undefined) {
    if (fromUpdate) {
      out.write(`Could not read the version of ${location.install.app}. ${reinstallHint}`);
      return 0;
    }
    out.write(`Could not read the version of ${location.install.app}; reinstalling v${version}.\n`);
    return undefined;
  }
  if (!isNewer(version, installed)) {
    out.write(`WrongStack Desktop v${installed} is up to date (release v${version}).\n`);
    return 0;
  }
  out.write(`Updating WrongStack Desktop v${installed} to v${version}.\n`);
  return undefined;
}

async function installDesktop(
  system: DesktopSystem,
  parsed: DesktopArgs,
  out: Output,
): Promise<number> {
  const version = parsed.version ?? normalizeDesktopVersion(system.cliVersion);
  if (!version) {
    out.write(
      `This CLI build (${system.cliVersion}) has no release version; pass --version <x>.\n`,
    );
    return 2;
  }
  if (parsed.action === 'update') {
    const done = updateDecision(system, version, out, parsed.fromUpdate);
    if (done !== undefined) return done;
  }
  const format = system.platform === 'linux' ? system.linuxFormat() : undefined;
  if (system.platform === 'linux' && !format) {
    out.write(
      `Neither dpkg nor rpm was found; download an installer from ${desktopReleasePage(version)}\n`,
    );
    return 1;
  }
  const assetName = desktopInstallerName(version, system.platform, system.arch, format);
  if (!assetName) {
    out.write(`No WrongStack Desktop installer is built for ${system.platform}-${system.arch}.\n`);
    return 1;
  }

  out.write(`Downloading ${assetName}\n`);
  let file: string;
  try {
    file = await system.download({ version, assetName, dir: system.downloadDir });
  } catch (err) {
    out.write(`wstack desktop: ${toErrorMessage(err)}\n`);
    return 1;
  }
  out.write(`Verified against ${DESKTOP_SUMS_ASSET}: ${file}\n`);
  return handOver(system, parsed, file, format, out);
}

/**
 * Engines still running from before the install: session hosts run their own copies
 * (`hosts\<uuid>\`), which outlive the installer, so their conversations keep the old build.
 * An engine whose file matches the newly installed one is the new build and is left alone.
 */
function staleEngines(system: DesktopSystem): RunningEngine[] | undefined {
  const engines = system.runningEngines();
  if (!engines?.length) return engines;
  const location = system.locate();
  const fresh =
    location.status === 'found' ? system.fileDigest(location.install.engine) : undefined;
  const digests = new Map<string, string | undefined>();
  return engines.filter((engine) => {
    if (!fresh || !engine.path) return true;
    const key = engine.path.toLowerCase();
    if (!digests.has(key)) digests.set(key, system.fileDigest(engine.path));
    return digests.get(key) !== fresh;
  });
}

/** After an install, offer to stop the engines left over from the previous build. */
async function offerToStopOldEngines(
  system: DesktopSystem,
  parsed: DesktopArgs,
  out: Output,
): Promise<void> {
  const stale = staleEngines(system);
  if (!stale?.length) return;
  const count =
    stale.length === 1 ? '1 WrongStack engine is' : `${stale.length} WrongStack engines are`;
  out.write(`${count} still running from before this install:\n`);
  for (const engine of stale) out.write(`  PID ${engine.pid}  ${engine.path ?? '(path hidden)'}\n`);
  // A silent install is unattended; nobody is there to answer.
  const answer = parsed.silent
    ? undefined
    : await system.confirm('Stop them now? Conversations running in them will end.');
  if (answer !== true) {
    out.write(
      `${answer === false ? 'Left them running.' : 'They keep running.'} ` +
        'Desktop offers "Restart engine" for conversations on the old build.\n',
    );
    return;
  }
  // The question can wait for minutes, and a pid is reused once its process exits: stop only
  // what is still the same engine (same pid, same file) now.
  const now = system.runningEngines();
  if (!now) {
    out.write('Could not read the process list again; stopped nothing.\n');
    return;
  }
  const sameFile = (a: string | undefined, b: string | undefined) =>
    a?.toLowerCase() === b?.toLowerCase();
  const still = stale.filter((engine) =>
    now.some((live) => live.pid === engine.pid && sameFile(live.path, engine.path)),
  );
  const gone = stale.length - still.length;
  if (gone) out.write(`${gone} of them had already exited.\n`);
  const failed = still.filter((engine) => !system.stopProcess(engine.pid));
  const stopped = still.length - failed.length;
  if (stopped) out.write(`Stopped ${stopped} of ${stale.length}.\n`);
  if (failed.length)
    out.write(
      `Could not stop PID ${failed.map((engine) => engine.pid).join(', ')}; it may have exited ` +
        'already, or belong to another user.\n',
    );
}

async function handOver(
  system: DesktopSystem,
  parsed: DesktopArgs,
  file: string,
  format: LinuxPackageFormat | undefined,
  out: Output,
): Promise<number> {
  if (system.platform === 'win32') {
    // From `wstack update`: quiet unless the Desktop window is open (or might be), where the
    // wizard asks before closing it instead of /S closing it under live conversations.
    let quiet = parsed.silent;
    if (!quiet && parsed.fromUpdate) {
      quiet = system.desktopOpen() === false;
      if (!quiet) out.write('WrongStack Desktop is open; the installer asks before closing it.\n');
    }
    out.write(quiet ? 'Installing silently\n' : 'Opening the installer\n');
    const code = await system.runWindowsInstaller(file, quiet).catch((err: unknown) => {
      out.write(`Could not run ${file}: ${toErrorMessage(err)}\n`);
      return -1;
    });
    if (code !== 0) {
      if (code > 0) out.write(`The installer exited with code ${code}.\n`);
      return 1;
    }
    out.write('WrongStack Desktop is installed. Open it with: wstack desktop\n');
    system.discardInstaller(file);
    await offerToStopOldEngines(system, parsed, out);
    return 0;
  }
  if (system.platform === 'darwin') {
    // Replace the copy the user already runs; a portable or override copy is not ours to replace.
    const location = system.locate();
    const existing =
      location.status !== 'not-installed' && location.install.source === 'installed'
        ? location.install.bundle
        : undefined;
    const result = await system
      .installDiskImage(file, existing)
      .catch((err: unknown): DiskImageInstall => ({ error: toErrorMessage(err) }));
    if ('bundle' in result) {
      out.write(
        `WrongStack Desktop is installed in ${result.bundle}. Open it with: wstack desktop\n` +
          '(If it is already open, quit and reopen it to use the new version.)\n',
      );
      system.discardInstaller(file);
      return 0;
    }
    // Fall back to the manual drag.
    out.write(`Could not install it automatically (${result.error}).\n`);
    const code = await system.openDiskImage(file).catch(() => -1);
    if (code !== 0) {
      out.write(`Could not open ${file}; open it from Finder.\n`);
      return 1;
    }
    out.write(
      'Drag WrongStack Desktop into Applications in the window that opened, then run: wstack desktop\n',
    );
    return 0;
  }
  // Installing a system package needs root. On a terminal, hand it to sudo, which asks for the
  // password itself (wstack never sees it); unattended (--silent, no terminal), print the command.
  const manager = format === 'rpm' ? 'dnf' : 'apt';
  const command = `sudo ${manager} install ${shellQuote(file)}`;
  const code = parsed.silent
    ? undefined
    : await system.installLinuxPackage(file, format ?? 'deb').catch((err: unknown) => {
        out.write(`Could not run sudo: ${toErrorMessage(err)}\n`);
        return -1;
      });
  if (code === undefined) {
    out.write(`Installing it needs root. Run:\n  ${command}\nThen open it with: wstack desktop\n`);
    return 0;
  }
  if (code !== 0) {
    if (code > 0) out.write(`${format === 'rpm' ? 'dnf' : 'apt-get'} exited with code ${code}.\n`);
    out.write(`Install it by hand with:\n  ${command}\n`);
    return 1;
  }
  out.write('WrongStack Desktop is installed. Open it with: wstack desktop\n');
  system.discardInstaller(file);
  return 0;
}

/**
 * For `wstack update`: true when an installed copy of Desktop exists. A portable checkout build
 * or a `WRONGSTACK_DESKTOP_APP` override is the user's own copy and is never updated from here.
 */
export function installedDesktopNeedsCheck(system: DesktopSystem = systemDesktop()): boolean {
  const location = system.locate();
  return location.status !== 'not-installed' && location.install.source === 'installed';
}

export function locateDesktopForMenu(): DesktopLocation {
  return systemDesktop().locate();
}

export async function runDesktopMenuAction(
  action: 'open' | 'install',
  deps: { renderer: Output; system?: DesktopSystem | undefined },
): Promise<number> {
  if (action === 'open') return runDesktopCommand([], deps);
  const result = await runDesktopCommand(['install'], deps);
  if (result !== 0) return result;
  const refreshed = deps.system ?? systemDesktop();
  return refreshed.locate().status === 'found'
    ? runDesktopCommand([], { ...deps, system: refreshed })
    : result;
}

/** Run `wstack desktop <args>`. */
export async function runDesktopCommand(
  args: readonly string[],
  deps: { renderer: Output; system?: DesktopSystem | undefined },
): Promise<number> {
  const out = deps.renderer;
  const parsed = parseDesktopArgs(args);
  if (typeof parsed === 'string') {
    out.write(`${parsed}\n${DESKTOP_USAGE}`);
    return 2;
  }
  if (parsed.action === 'help') {
    out.write(DESKTOP_USAGE);
    return 0;
  }
  const system = deps.system ?? systemDesktop();
  if (parsed.action === 'open') return openDesktop(system, out);
  if (parsed.action === 'path') return printPaths(system, out);
  return installDesktop(system, parsed, out);
}

/** The real machine. The Windows install record is read at most once. */
function systemDesktop(): DesktopSystem {
  let record: Map<string, string> | undefined | null = null;
  const windowsRecord = (): Map<string, string> | undefined => {
    if (record === null) record = readWindowsInstallRecord();
    return record;
  };
  const host: DesktopHost = systemDesktopHost(
    process.platform === 'win32' ? () => windowsRecord()?.get('InstallLocation') : undefined,
  );
  return {
    platform: process.platform,
    arch: os.arch(),
    cliVersion: CLI_VERSION,
    downloadDir: path.join(wstackGlobalRoot(), 'downloads', 'desktop'),
    locate: () => locateDesktop(host),
    installedVersion: (install) => readInstalledDesktopVersion(install, host, windowsRecord),
    launch: (install) => launchDesktop(install),
    linuxFormat: () => detectLinuxPackageFormat(host),
    download: downloadDesktopInstaller,
    runWindowsInstaller,
    openDiskImage,
    installLinuxPackage,
    installDiskImage,
    discardInstaller,
    desktopOpen: () => (process.platform === 'win32' ? windowsDesktopIsOpen() : false),
    runningEngines: () => (process.platform === 'win32' ? listWindowsEngines() : []),
    fileDigest,
    stopProcess,
    confirm: confirmOnTerminal,
  };
}

/** Ask on the terminal; undefined when stdin or stdout is not one. Anything but yes is no. */
async function confirmOnTerminal(question: string): Promise<boolean | undefined> {
  if (!process.stdin.isTTY || !process.stdout.isTTY) return undefined;
  const prompt = createInterface({ input: process.stdin, output: process.stdout });
  try {
    const answer = await new Promise<string>((resolve) =>
      prompt.question(`${question} [y/N] `, resolve),
    );
    return /^y(es)?$/i.test(answer.trim());
  } finally {
    prompt.close();
  }
}

/**
 * Registry entry. `boot()` dispatches `desktop` itself with the raw argv;
 * this path rebuilds the flags the global parser lifted out of `args`.
 */
export const desktopCmd: SubcommandHandler = async (args, deps) => {
  const flags = deps.flags ?? {};
  const rebuilt = [...args];
  for (const name of ['version', 'release'] as const) {
    if (typeof flags[name] === 'string') rebuilt.push(`--${name}`, flags[name]);
  }
  if (flags['silent'] === true) rebuilt.push('--silent');
  if (flags['help'] === true) rebuilt.push('--help');
  return runDesktopCommand(rebuilt, { renderer: deps.renderer });
};
