/**
 * Safe interactive terminal launcher for ACP agent login flows.
 *
 * Security contract:
 *   - NEVER accepts arbitrary commands from callers. Only executes the curated
 *     `loginCommand` defined for a known catalog ACP agent.
 *   - Resolves the binary path via `resolveAcpCommandPath` so vendor CLIs in
 *     non-PATH user directories launch reliably.
 */

import { spawn } from 'node:child_process';
import { toErrorMessage } from '@wrongstack/core/utils';
import { type DiscoverAcpAgentsOptions, discoverAcpAgents } from './acp-agent-discovery.js';
import { canonicalAcpAgentId, isSelfAcpAgentId } from './agent-ids.js';
import { resolveAcpCommandPath } from './agent-on-path.js';

export interface LaunchAcpLoginOptions extends DiscoverAcpAgentsOptions {
  readonly spawnProcess?: typeof spawn;
}

export interface LaunchAcpLoginResult {
  readonly ok: boolean;
  readonly id: string;
  readonly displayName?: string;
  readonly command?: string;
  readonly message?: string;
  readonly error?: string;
}

function quoteWinArg(value: string): string {
  return /[\s"&|<>^]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value;
}

function quotePosixArg(value: string): string {
  return `'${value.replace(/'/g, "'\\''")}'`;
}

/**
 * Open a visible interactive terminal window running the agent's documented
 * login command so the user can complete OAuth / device-code / API-key login.
 */
export function launchAcpAgentLogin(
  rawId: string,
  opts: LaunchAcpLoginOptions = {},
): LaunchAcpLoginResult {
  const id = canonicalAcpAgentId(rawId.trim().toLowerCase());
  if (!id || isSelfAcpAgentId(id)) {
    return { ok: false, id: id || rawId, error: 'Invalid ACP agent id.' };
  }

  const entry = discoverAcpAgents(opts).find((item) => item.id === id);
  if (!entry) {
    return { ok: false, id, error: `Unknown ACP agent "${id}".` };
  }
  if (!entry.installed) {
    return {
      ok: false,
      id,
      displayName: entry.displayName,
      error: `${entry.displayName} is not installed yet. Install it first before signing in.`,
    };
  }
  if (!entry.loginCommand?.trim()) {
    return {
      ok: false,
      id,
      displayName: entry.displayName,
      error: `${entry.displayName} does not have a documented CLI login command.`,
    };
  }

  const parts = entry.loginCommand.trim().split(/\s+/).filter(Boolean);
  const binName = parts[0]!;
  const args = parts.slice(1);
  const env = opts.env ?? process.env;
  const platform = opts.platform ?? process.platform;
  const resolvePath =
    opts.resolveCommandPath ?? ((command: string) => resolveAcpCommandPath(command, env, platform));
  const resolvedBin = resolvePath(binName) ?? entry.binaryPath ?? binName;
  const spawnProcess = opts.spawnProcess ?? spawn;

  try {
    if (platform === 'win32') {
      const title = `WrongStack ACP Login - ${entry.displayName.replace(/["%&|<>^]/g, ' ')}`;
      const cmdLine = [quoteWinArg(resolvedBin), ...args.map(quoteWinArg)].join(' ');
      // Built by hand and passed verbatim: Node escapes the quotes of a path with a
      // space as \", which cmd.exe does not read. `/s` drops the outer pair only.
      const line = `"start "${title}" cmd.exe /s /k "${cmdLine}""`;
      const child = spawnProcess('cmd.exe', ['/s', '/c', line], {
        detached: true,
        stdio: 'ignore',
        env,
        windowsHide: false,
        windowsVerbatimArguments: true,
      });
      child.unref();
    } else if (platform === 'darwin') {
      const shellCmd = [quotePosixArg(resolvedBin), ...args.map(quotePosixArg)].join(' ');
      const escaped = shellCmd.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
      const child = spawnProcess(
        'osascript',
        [
          '-e',
          `tell application "Terminal" to do script "${escaped}"`,
          '-e',
          'tell application "Terminal" to activate',
        ],
        { detached: true, stdio: 'ignore', env },
      );
      child.unref();
    } else {
      const terminals: ReadonlyArray<[string, string[]]> = [
        ['x-terminal-emulator', ['-e', resolvedBin, ...args]],
        ['gnome-terminal', ['--', resolvedBin, ...args]],
        ['konsole', ['-e', resolvedBin, ...args]],
        ['xterm', ['-hold', '-e', resolvedBin, ...args]],
      ];
      const chosen = terminals.find(([term]) => resolvePath(term) !== null);
      if (!chosen) {
        return {
          ok: false,
          id,
          displayName: entry.displayName,
          command: entry.loginCommand,
          error: `No supported terminal emulator found. Run manually: ${entry.loginCommand}`,
        };
      }
      const child = spawnProcess(chosen[0], chosen[1], {
        detached: true,
        stdio: 'ignore',
        env,
      });
      child.unref();
    }

    return {
      ok: true,
      id,
      displayName: entry.displayName,
      command: entry.loginCommand,
      message: `Opened terminal for ${entry.displayName} (${entry.loginCommand}). Complete sign-in there and return here.`,
    };
  } catch (err) {
    return {
      ok: false,
      id,
      displayName: entry.displayName,
      command: entry.loginCommand,
      error: toErrorMessage(err),
    };
  }
}
