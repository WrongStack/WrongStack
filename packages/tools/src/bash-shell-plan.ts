import { type BashShell, pickShell, shellArgs, wrapPowerShellScript } from './_shell-pick.js';
import { resolveGitBash, resolvePowerShell } from './_win32-resolve.js';
import { hermeticPosixArgv } from './bash-hermetic.js';

/**
 * Environment variable used by `commandTransport: 'env'` (Windows Git Bash /
 * MSYS2 `bash.exe`) so commands bypass Windows CreateProcess 32KB argv limits
 * and MSYS2 quote/POSIX-path mangling.
 */
export const SHELL_COMMAND_ENV_VAR = 'WRONGSTACK_SHELL_COMMAND';

export type ShellCommandTransport = 'arg' | 'env';

export type ShellPlan = {
  /** Binary path passed to spawn(). */
  bin: string;
  /** argv prefix (everything except the inline command when `commandTransport` is `'arg'`). */
  argv: readonly string[];
  /** Command payload appended to argv (when `commandTransport !== 'env'`). PowerShell uses UTF-16LE Base64. */
  commandArg: string;
  /**
   * Delivery mechanism for the command string:
   * - `'arg'` (default): append `commandArg` after `argv`.
   * - `'env'`: pass via `env[SHELL_COMMAND_ENV_VAR]` and evaluate with `eval "$WRONGSTACK_SHELL_COMMAND"`.
   */
  commandTransport?: ShellCommandTransport | undefined;
  /** Extra environment variables required by this plan (e.g. `WRONGSTACK_SHELL_COMMAND`). */
  env?: Readonly<Record<string, string>> | undefined;
  /** Pass argv to CreateProcess untouched (cmd.exe does not read `\"`). */
  verbatim?: boolean;
};

/** Build the final `argv` array passed to `spawn(plan.bin, args, ...)`. */
export function buildShellSpawnArgs(plan: ShellPlan): string[] {
  return plan.commandTransport === 'env' ? [...plan.argv] : [...plan.argv, plan.commandArg];
}

/** Apply any plan-specific environment variables (e.g. `WRONGSTACK_SHELL_COMMAND`) onto `env`. */
export function applyShellPlanEnv(env: NodeJS.ProcessEnv, plan: ShellPlan): NodeJS.ProcessEnv {
  if (!plan.env) return env;
  Object.assign(env, plan.env);
  return env;
}

/**
 * Shell selection:
 *   - POSIX: existing behavior — `WRONGSTACK_SHELL` override, else `$SHELL`
 *     if it names an allowlisted shell, else `/bin/bash`. cmd.exe-style
 *     semantics don't apply on POSIX.
 *   - Windows: delegate to `pickShell`, which honours `WRONGSTACK_SHELL`
 *     (when set to cmd|powershell|pwsh), auto-detects PowerShell-style
 *     commands (so Codex-style `Get-Content`/`Set-Location`/etc. work
 *     without forcing every user to set an env var), and falls back to
 *     `cmd.exe` for legacy scripts. The `BashShell` sentinel is then
 *     mapped to the actual binary path below.
 *
 * The user-controllable `SHELL` and `COMSPEC` env vars are NOT trusted
 * — a user (or another agent) could point them at an arbitrary binary on
 * shared systems. Only `WRONGSTACK_SHELL` (and the hard-coded defaults
 * in `_shell-pick.ts` / this block) are honoured.
 *
 * `winShellKind` is the resolved Windows shell kind, so the post-failure
 * bash-ism diagnosis can speak the right shell's syntax; undefined on POSIX
 * (no diagnosis there — bash idioms are correct).
 */
export function resolveBashShellPlan(
  command: string,
  { isWin, hermetic }: { isWin: boolean; hermetic: boolean },
): { plan: ShellPlan; winShellKind: BashShell | undefined } {
  if (isWin) {
    const shell: BashShell = pickShell('win32', command, {
      get: (k) => process.env[k],
    });
    // Resolve a sensible default binary. `pickShell` decided the shell
    // kind, but the actual spawn uses a real path:
    //   - 'cmd'         → COMSPEC or `cmd.exe`. The user can override
    //                    via WRONGSTACK_SHELL=cmd (already handled by
    //                    pickShell).
    //   - 'powershell'  → `powershell.exe` (Windows PS 5.1).
    //   - 'pwsh'        → `pwsh.exe` (PS 7+) if installed, else fall
    //                    back to `powershell.exe`. We don't probe the
    //                    filesystem here; _win32-resolve.ts does the
    //                    PATHEXT walk at spawn time and surfaces ENOENT
    //                    cleanly if PowerShell is not installed.
    // `resolvePowerShell` walks PATH/PATHEXT to find the binary (PS 7 is
    // not always on PATH; legacy PS 5.1 is in System32). For 'cmd' we let
    // Node's own PATH search handle COMSPEC — `cmd.exe` is always on
    // System32 which is in PATH by default.
    const bin =
      shell === 'powershell'
        ? resolvePowerShell('powershell.exe')
        : shell === 'pwsh'
          ? resolvePowerShell('pwsh.exe')
          : shell === 'bash'
            ? resolveGitBash()
            : (process.env['COMSPEC'] ?? 'cmd.exe');
    // Git Bash / MSYS2 bash.exe on Windows uses `commandTransport: 'env'` so
    // commands pass via WRONGSTACK_SHELL_COMMAND instead of CreateProcess argv
    // (avoiding the 32KB command-line cap and MSYS2 quote/path mangling).
    if (shell === 'bash') {
      const plan: ShellPlan = {
        bin,
        argv: [
          ...(hermetic ? ['--noprofile', '--norc'] : []),
          '-c',
          `eval "$${SHELL_COMMAND_ENV_VAR}"`,
        ],
        commandArg: '',
        commandTransport: 'env',
        env: { [SHELL_COMMAND_ENV_VAR]: command },
      };
      return { plan, winShellKind: shell };
    }
    // cmd.exe runs as `cmd /s /c "<command>"`, verbatim — the way Node's
    // own `shell: true` does it. Node's default argv quoting escapes an
    // inner `"` as `\"`, which cmd.exe does not understand, so any command
    // with a quoted argument (`node -e "..."`, `cd "a b"`) broke apart.
    const isCmd = shell === 'cmd';
    const plan: ShellPlan = isCmd
      ? {
          bin,
          // `cmd /d` skips the AutoRun registry commands.
          argv: [...(hermetic ? ['/d'] : []), '/s', ...shellArgs(shell)],
          commandArg: `"${command}"`,
          commandTransport: 'arg',
          verbatim: true,
        }
      : {
          bin,
          // PowerShell already runs with -NoProfile.
          argv: shellArgs(shell),
          commandArg: Buffer.from(wrapPowerShellScript(command), 'utf16le').toString('base64'),
          commandTransport: 'arg',
        };
    return { plan, winShellKind: shell };
  } else {
    // POSIX: use WRONGSTACK_SHELL if set; else honor $SHELL only when it
    // names an allowlisted shell (bash/zsh/sh/dash/fish); else /bin/bash.
    const explicit = process.env['WRONGSTACK_SHELL'];
    let bin: string;
    if (explicit) bin = explicit;
    else {
      const fromEnv = process.env['SHELL'];
      if (fromEnv) {
        const name = fromEnv.split('/').pop() ?? '';
        if (['bash', 'zsh', 'sh', 'dash', 'fish'].includes(name)) bin = fromEnv;
        else bin = '/bin/bash';
      } else bin = '/bin/bash';
    }
    return {
      plan: { bin, argv: hermetic ? hermeticPosixArgv(bin) : ['-c'], commandArg: command },
      winShellKind: undefined,
    };
  }
}
