import { spawn, spawnSync } from 'node:child_process';
import { closeSync, promises as fsp, openSync } from 'node:fs';
import * as path from 'node:path';
import type { ShellRequest, ShellResult, ShellRunner } from '../ports.js';
import { killTree, reportSpawn } from './process-control.js';

const isWin = process.platform === 'win32';
const LOG_CAP = 256 * 1024;

export interface ShellPlan {
  bin: string;
  args: string[];
}

/**
 * Shell used for `check` nodes. On Windows, PowerShell 7 when `pwsh` is on
 * PATH, else Windows PowerShell; `WRONGSTACK_SHELL=cmd` selects cmd.exe. On
 * POSIX, bash. Commands written for the user's own machine run the way they
 * do in the user's terminal.
 */
export function shellPlan(command: string, env: NodeJS.ProcessEnv = process.env): ShellPlan {
  if (!isWin) return { bin: '/bin/bash', args: ['-c', command] };
  const choice = (env['WRONGSTACK_SHELL'] ?? '').toLowerCase();
  if (choice === 'cmd')
    return { bin: env['COMSPEC'] ?? 'cmd.exe', args: ['/d', '/s', '/c', command] };
  const bin = choice === 'powershell' || !hasPwsh() ? 'powershell.exe' : 'pwsh.exe';
  return { bin, args: ['-NoProfile', '-NonInteractive', '-Command', command] };
}

let pwshAvailable: boolean | undefined;
function hasPwsh(): boolean {
  if (pwshAvailable === undefined) {
    pwshAvailable =
      spawnSync('where.exe', ['pwsh.exe'], { windowsHide: true, stdio: 'ignore' }).status === 0;
  }
  return pwshAvailable;
}

/** Child output goes to a file so a check survives the engine dying mid-run. */
export class FileShellRunner implements ShellRunner {
  constructor(private readonly plan: (command: string) => ShellPlan = shellPlan) {}

  async run(request: ShellRequest): Promise<ShellResult> {
    await fsp.mkdir(path.dirname(request.outputFile), { recursive: true });
    const fd = openSync(request.outputFile, 'w');
    const { bin, args } = this.plan(request.command);
    // The abort listener is attached only after spawn: an abort that landed
    // while preparing would be missed and the command would run to the end.
    if (request.signal.aborted) {
      closeSync(fd);
      return { exitCode: null, timedOut: false, cancelled: true, log: '' };
    }
    let child: ReturnType<typeof spawn>;
    try {
      child = spawn(bin, args, {
        cwd: request.cwd,
        env: request.env,
        stdio: ['ignore', fd, fd],
        windowsHide: true,
        detached: !isWin,
      });
    } catch (err) {
      closeSync(fd);
      return {
        exitCode: null,
        timedOut: false,
        cancelled: false,
        log: `Could not start ${bin}: ${String(err)}`,
      };
    }
    closeSync(fd);
    let timedOut = false;
    let cancelled = false;
    const kill = (): void => {
      if (child.pid) void killTree(child.pid);
    };
    const timer =
      request.timeoutMs !== undefined && Number.isFinite(request.timeoutMs) && request.timeoutMs > 0
        ? setTimeout(
            () => {
              timedOut = true;
              kill();
            },
            Math.min(2_147_483_647, Math.floor(request.timeoutMs)),
          )
        : null;
    const onAbort = (): void => {
      cancelled = true;
      kill();
    };
    request.signal.addEventListener('abort', onAbort, { once: true });
    // Listen before awaiting onSpawn: a quick command can close while the
    // journal write in onSpawn is pending, and a missed 'close' hangs the node.
    let spawnError: Error | undefined;
    const exited = new Promise<number | null>((resolve) => {
      child.once('error', (err) => {
        spawnError = err;
        resolve(null);
      });
      child.once('close', (code) => resolve(code));
    });
    let exitCode: number | null;
    try {
      if (child.pid) await reportSpawn(child.pid, request.onSpawn, exited);
      exitCode = await exited;
    } finally {
      if (timer) clearTimeout(timer);
      request.signal.removeEventListener('abort', onAbort);
    }
    const output = await readCapped(request.outputFile);
    const log = spawnError
      ? [output, `Could not run ${bin}: ${spawnError.message}`].filter(Boolean).join('\n')
      : output;
    return { exitCode: timedOut || cancelled ? null : exitCode, timedOut, cancelled, log };
  }
}

async function readCapped(file: string): Promise<string> {
  const text = await fsp.readFile(file, 'utf8').catch(() => '');
  return text.length > LOG_CAP ? `…(truncated)\n${text.slice(-LOG_CAP)}` : text;
}
