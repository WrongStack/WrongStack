import * as fs from 'node:fs';
import * as path from 'node:path';
import { buildWin32CmdShimInvocation } from '@wrongstack/core/utils';
import { resolveWin32Command } from '@wrongstack/primitives';

// S4 (C2/C5): promote the canonical Windows `.cmd`/`.bat` shim
// builder. The previous copy in this file (`assertSafeWin32ShellArgs`)
// was a weaker quoting helper that predated the core-side
// metacharacter block (`assertSafeWin32CmdArgs` / `WIN32_CMD_META`).
// Re-export from core so the two cannot drift again; the metacharacter
// block is the CVE-2024-27980 / "BatBadBut" defence, and having it
// in two places is exactly the failure mode S4 is closing.
export {
  buildWin32CmdShimInvocation,
  type Win32CmdShimInvocation,
} from '@wrongstack/core/utils';
export { resolveWin32Command } from '@wrongstack/primitives';

/**
 * Check whether a file path or command names a Windows batch / cmd shim
 * (`.cmd` or `.bat`), case-insensitively.
 */
export function isWinCmdShim(filePath: string): boolean {
  return /\.(?:cmd|bat)$/i.test(filePath);
}

const WSL_BASH_RE = /[\\/]system32[\\/]bash\.exe$/i;

/**
 * Resolve Git Bash (`bash.exe`) on Windows without accidentally selecting
 * WSL's `System32\bash.exe` launcher. Checks PATH first (filtering out WSL),
 * then standard Git for Windows install directories.
 */
export function resolveGitBash(env: NodeJS.ProcessEnv = process.env): string {
  if (process.platform !== 'win32') return 'bash';
  const fromPath = resolveWin32Command('bash.exe');
  if (fromPath !== 'bash.exe' && !WSL_BASH_RE.test(fromPath)) {
    return fromPath;
  }
  const roots = [
    env['ProgramFiles'],
    env['ProgramFiles(x86)'],
    env['LOCALAPPDATA'] ? path.join(env['LOCALAPPDATA'], 'Programs') : undefined,
  ].filter((v): v is string => Boolean(v));
  for (const root of roots) {
    for (const rel of [
      path.join('Git', 'bin', 'bash.exe'),
      path.join('Git', 'usr', 'bin', 'bash.exe'),
    ]) {
      const candidate = path.join(root, rel);
      try {
        if (fs.existsSync(candidate)) return candidate;
      } catch {
        // ignore inaccessible paths
      }
    }
  }
  return 'bash.exe';
}

/**
 * Resolve a PowerShell binary by name. `pickShell` in `_shell-pick.ts`
 * already decides whether the user wants `'pwsh'` (PowerShell 7+) or
 * `'powershell'` (Windows PowerShell 5.1). This helper turns that decision
 * into a real on-disk path.
 *
 * Order:
 *   1. If `cmd` is `pwsh` and a `pwsh.exe` exists on PATH → return that.
 *   2. If `cmd` is `pwsh` and only `powershell.exe` exists → fall back to
 *      that (the alternative is a cryptic ENOENT for the user).
 *   3. Symmetric for `powershell`: prefer `powershell.exe`, fall back to
 *      `pwsh.exe` if installed and the legacy binary is missing.
 *   4. Anything else → delegate to `resolveWin32Command` (handles `.cmd`
 *      shims a sysadmin might drop in place, etc.).
 *
 * Returns the original command on ENOENT — `spawn()` will surface a clean
 * ENOENT and the user sees "PowerShell not installed", which is the right
 * diagnostic. We never throw from here.
 */
export function resolvePowerShell(cmd: string): string {
  if (process.platform !== 'win32') return cmd;
  const lower = cmd.toLowerCase();
  if (
    lower !== 'pwsh' &&
    lower !== 'powershell' &&
    lower !== 'pwsh.exe' &&
    lower !== 'powershell.exe'
  ) {
    return resolveWin32Command(cmd);
  }
  // Prefer the requested edition, fall back to the other one.
  const primary = lower.startsWith('pwsh') ? 'pwsh' : 'powershell';
  const fallback = lower.startsWith('pwsh') ? 'powershell' : 'pwsh';
  const resolved = resolveWin32Command(primary);
  if (resolved === primary) {
    // resolveWin32Command returns the original string when not found.
    const fb = resolveWin32Command(fallback);
    return fb === fallback ? cmd : resolvePowerShellAlias(fb);
  }
  return resolvePowerShellAlias(resolved);
}

/**
 * Store app execution aliases can pass access checks but fail during spawn.
 * Follow their readable link to the same installed executable. realpathSync
 * can reject these reparse points, so read the link directly instead.
 */
function resolvePowerShellAlias(binary: string): string {
  try {
    const target = path.resolve(path.dirname(binary), fs.readlinkSync(binary));
    fs.accessSync(target, fs.constants.X_OK);
    return target;
  } catch {
    return binary;
  }
}

/**
 * cmd.exe metacharacters that chain a new command or redirect I/O. When a
 * `.cmd`/`.bat` wrapper is launched through `cmd.exe`, any argument carrying
 * one of these can break out of the intended command line and run an
 * attacker-chosen command (the CVE-2024-27980 / "BatBadBut" argument-injection
 * class). We use a single vetted command line for cmd shims, so this guard is
 * mandatory before spawning.
 *
 * The set is limited to the unambiguous command-separator / redirection chars
 * plus newlines and NUL. Legitimate package-manager / test-runner flags and
 * Windows file paths (which use `:` `\` `/` `.` `-` `_` space `(` `)`) never
 * contain these, so the guard is false-positive-free. Double quotes are also
 * rejected because cmd.exe quote toggling can break argument grouping.
 *
 * `%` is included because cmd.exe expands `%VAR%` even inside double quotes: an
 * argument of `%X%` passes a check that omits it and is then replaced by the
 * variable's value, which may contain `"` and `&` and break out of the quoting.
 * Kept in sync with `core/src/utils/win32-cmd.ts`.
 */
const WIN32_SHELL_META = /[&|<>"%\r\n\0]/;

/**
 * Throw if any argument contains a cmd.exe command-injection metacharacter.
 * Call this ONLY on the Windows `.cmd`/`.bat` shim path. A no-op for safe args.
 */
export function assertSafeWin32ShellArgs(args: readonly unknown[]): void {
  for (const arg of args) {
    if (typeof arg === 'string' && WIN32_SHELL_META.test(arg)) {
      throw new Error(
        'win32 cmd shim spawn: argument contains a shell metacharacter ' +
          '(one of & | < > " %, or a newline) that could enable command injection ' +
          'through the .cmd/.bat wrapper - refusing to run. Offending argument: ' +
          JSON.stringify(arg),
      );
    }
  }
}

export interface CmdShimLaunch {
  command: string;
  args: string[];
  windowsVerbatimArguments: boolean;
}

/** Package shims are a few hundred bytes; anything larger is a real script. */
const MAX_SHIM_BYTES = 16 * 1024;

/**
 * Start a `.cmd` wrapper. `cmd.exe` cannot pass on arguments such as `a|b`, a
 * quoted phrase or `^18` safely, and refusing them made test filters and search
 * patterns unusable. The wrappers npm, pnpm and bun write only start one program,
 * so for such arguments that program is started without `cmd.exe`. Any other
 * script keeps the refusal.
 */
export function launchCmdShim(shim: string, args: readonly string[]): CmdShimLaunch {
  try {
    return buildWin32CmdShimInvocation(shim, args);
  } catch (refused) {
    const program = readShimProgram(shim);
    if (!program) throw refused;
    return {
      command: program.command,
      args: [...program.args, ...args],
      windowsVerbatimArguments: false,
    };
  }
}

/** The program a package shim hands `%*` to, or undefined if it does more than that. */
function readShimProgram(shim: string): { command: string; args: string[] } | undefined {
  let script: string;
  try {
    if (fs.statSync(shim).size > MAX_SHIM_BYTES) return undefined;
    script = fs.readFileSync(shim, 'utf8');
  } catch {
    return undefined;
  }
  const dir = path.dirname(shim);
  // Every program npm's `_prog` variable can name has to be node.
  const prog = [...script.matchAll(/SET "_prog=([^"]*)"/gi)].map((match) => match[1] ?? '');
  const progIsNode =
    prog.length > 0 && prog.every((value) => /(?:^|\\)node(?:\.exe)?$/i.test(value));

  const targets = new Set<string>();
  for (const line of script.split(/\r?\n/)) {
    if (!line.includes('%*')) continue;
    const call = /^(.*?)"%(?:~dp0|dp0%)([^"%]+)"\s+%\*\s*$/i.exec(line);
    if (!call) return undefined;
    const target = path.join(dir, (call[2] ?? '').replace(/\\/g, path.sep));
    const before = (call[1] ?? '').trimEnd();
    const viaNode =
      /(?:^|[\s"\\@])node(?:\.exe)?"?$/i.test(before) || (progIsNode && /"%_prog%"$/i.test(before));
    const direct = /\.exe$/i.test(target) && /^@?$/.test(before.trim());
    if (!viaNode && !direct) return undefined;
    targets.add(target);
  }
  const [target] = targets;
  if (target === undefined || targets.size !== 1 || !fs.existsSync(target)) return undefined;
  if (/\.exe$/i.test(target)) return { command: target, args: [] };
  const ownNode = path.join(dir, 'node.exe');
  return {
    command: fs.existsSync(ownNode) ? ownNode : resolveWin32Command('node'),
    args: [target],
  };
}

// `buildWin32CmdShimInvocation` and `Win32CmdShimInvocation` are
// re-exported from core at the top of this file (S4).
