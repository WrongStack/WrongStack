import { spawn } from 'node:child_process';
import * as fs from 'node:fs/promises';
import { createRequire } from 'node:module';
import * as os from 'node:os';
import * as path from 'node:path';
import { cliSpawnArgs } from '@wrongstack/core/utils';
import { parseArgs, repeatedFlagValues } from '../arg-parser.js';

export interface ProjectSuccessor {
  root: string;
  name: string;
  /** Resume this session there instead of starting a fresh one. */
  sessionId?: string | undefined;
  /** The session being left, to name the way back when the project does not open. */
  from?: { root: string; sessionId: string } | undefined;
}

const HANDOVER_ENV = 'WRONGSTACK_PROJECT_HANDOVER';
const OPEN_PROJECT = 'wrongstack:open-project';
const PROJECT_STARTING = 'wrongstack:project-starting';
const PROJECT_OPENED = 'wrongstack:project-opened';
/** Ends every mode a screen sets, for one that was killed before it could. */
const SCREEN_OFF =
  '\x1b[?2026l\x1b[?7h\x1b[?2004l\x1b[?1003l\x1b[?1002l\x1b[?1000l\x1b[?1006l\x1b[?1049l\x1b[?25h\x1b[0m';
/** How long to wait for a request still in the channel of a process that ended. */
const CHANNEL_DRAIN_MS = 1_000;

let startedByWrongStack = false;

/**
 * Note whether another WrongStack process opened this one and waits for it.
 * Call it before anything is started: the mark must not reach child processes.
 */
export function claimProjectHandover(): void {
  startedByWrongStack = process.env[HANDOVER_ENV] === '1' && typeof process.send === 'function';
  delete process.env[HANDOVER_ENV];
  tellWaitingProcess(PROJECT_STARTING);
}

/** How far this process got; the waiting one explains a start that failed. */
function tellWaitingProcess(type: string): void {
  if (!startedByWrongStack || !process.connected) return;
  try {
    process.send?.({ type }, () => undefined);
  } catch {
    // Without the news it explains nothing.
  }
}

/** Tell the waiting process that this project got as far as its screen. */
export function reportProjectOpened(): void {
  tellWaitingProcess(PROJECT_OPENED);
}

/** Ask the waiting process to open `target` next; false when it cannot. */
function askWaitingProcess(target: ProjectSuccessor): Promise<boolean> {
  if (!startedByWrongStack || !process.connected || !process.send) return Promise.resolve(false);
  return new Promise((resolve) => {
    try {
      process.send?.({ type: OPEN_PROJECT, ...target }, (error: Error | null) => resolve(!error));
    } catch {
      resolve(false);
    }
  });
}

function requestedProject(message: unknown): ProjectSuccessor | undefined {
  if (typeof message !== 'object' || message === null) return undefined;
  const { type, root, name, sessionId, from } = message as Record<string, unknown>;
  if (type !== OPEN_PROJECT || typeof root !== 'string' || typeof name !== 'string') {
    return undefined;
  }
  const left = from as Partial<NonNullable<ProjectSuccessor['from']>> | undefined;
  return {
    root,
    name,
    ...(typeof sessionId === 'string' ? { sessionId } : {}),
    ...(typeof left?.root === 'string' && typeof left.sessionId === 'string'
      ? { from: { root: left.root, sessionId: left.sessionId } }
      : {}),
  };
}

let scheduled: ProjectSuccessor | undefined;

/**
 * Launch flags the next project starts with too: the ones that narrow what a
 * run may do. Flags that widen it (`--yolo`, `--allowed-tools`) stay behind, as
 * that approval was for the first project, and so does this session's own input.
 */
export const RESTRICTING_FLAGS: readonly string[] = [
  'restricted',
  'safe-mode',
  'no-yolo',
  'no-autonomy',
  'no-hooks',
  'only-tools',
  'disallowed-tools',
  'strict-mcp-config',
  'mcp-config',
];

// Resuming a session of another worktree moves the working directory later.
const launchCwd = process.cwd();

/** The restricting flags of `argv`; a relative `--mcp-config` is read from `cwd`. */
export function carriedLaunchFlags(argv: readonly string[], cwd: string): string[] {
  const { flags } = parseArgs([...argv]);
  const base = typeof flags['cwd'] === 'string' ? path.resolve(cwd, flags['cwd']) : cwd;
  return RESTRICTING_FLAGS.flatMap((name) => {
    if (flags[name] === undefined || flags[name] === false) return [];
    if (flags[name] === true) return [`--${name}`];
    return repeatedFlagValues(flags, name).map((value) => {
      const file = name === 'mcp-config' && !value.trim().startsWith('{');
      return `--${name}=${file ? path.resolve(base, value.trim()) : value}`;
    });
  });
}

function exitCode(code: number | null, signal: NodeJS.Signals | null): number {
  return signal ? 128 + (os.constants.signals[signal] ?? 0) : (code ?? 0);
}

/**
 * Open another project once this process has shut its own down.
 *
 * Config, hooks, MCP servers, memory, skills and permissions are all bound to
 * the project a process boots in. A clean boot is the only move that takes
 * every one of them along, so the new project never runs under the old one's.
 */
export function scheduleProjectSuccessor(target: ProjectSuccessor): void {
  scheduled = target;
}

async function cliEntry(): Promise<string> {
  try {
    const packageJson = createRequire(import.meta.url).resolve('@wrongstack/cli/package.json');
    const entry = path.join(path.dirname(packageJson), 'dist', 'index.js');
    await fs.access(entry);
    return entry;
  } catch {
    return process.argv[1] ?? '';
  }
}

/** The project ended before it had a screen: say how to get back to the session left for it. */
function explainFailedStart(target: ProjectSuccessor): void {
  const { from } = target;
  if (!from) return;
  process.stderr.write(
    `${target.name} did not open. To go back to your session:\n` +
      `  cd "${from.root}"\n  wstack --resume ${from.sessionId}\n`,
  );
}

/** Run `target` in this terminal until it ends, with the project it asked for next. */
async function openProject(
  target: ProjectSuccessor,
): Promise<{ code: number; next: ProjectSuccessor | undefined }> {
  const carried = carriedLaunchFlags(process.argv.slice(2), launchCwd);
  const args = ['--tui', '--no-interactive', ...carried];
  if (target.sessionId) args.push(`--resume=${target.sessionId}`);
  const spawnArgs = cliSpawnArgs(await cliEntry(), args);
  return await new Promise((resolve) => {
    let next: ProjectSuccessor | undefined;
    // The last news from the process; none when it has no working channel.
    let stage: unknown;
    const child = spawn(process.execPath, spawnArgs, {
      cwd: target.root,
      env: { ...process.env, [HANDOVER_ENV]: '1' },
      stdio: ['inherit', 'inherit', 'inherit', 'ipc'],
    });
    child.on('message', (message: unknown) => {
      next = requestedProject(message) ?? next;
      const type = (message as { type?: unknown } | null)?.type;
      if (type === PROJECT_STARTING || type === PROJECT_OPENED) stage = type;
    });
    child.once('error', (error: Error) => {
      process.stderr.write(`Could not open ${target.name}: ${error.message}\n`);
      explainFailedStart(target);
      resolve({ code: 1, next: undefined });
    });
    child.once('exit', (code, signal) => {
      const done = (): void => {
        const status = exitCode(code, signal);
        if (stage === PROJECT_STARTING && status !== 0) explainFailedStart(target);
        if (stage === PROJECT_OPENED && signal && process.stdout.isTTY) {
          process.stdout.write(SCREEN_OFF);
        }
        resolve({ code: status, next });
      };
      if (!child.connected) return done();
      // A process it left running can hold the channel open, hence the limit.
      const limit = setTimeout(done, CHANNEL_DRAIN_MS);
      child.once('disconnect', () => {
        clearTimeout(limit);
        done();
      });
    });
  });
}

/**
 * Run the scheduled successor in this terminal and resolve to its exit code;
 * undefined when none was scheduled. The parent stays behind, idle, because a
 * shell takes the terminal back as soon as the process it started is gone. A
 * successor that moves on hands its choice back here, so only one ever waits.
 */
export async function runProjectSuccessor(): Promise<number | undefined> {
  let target = scheduled;
  scheduled = undefined;
  if (!target) {
    // An open channel would hold up the exit.
    if (startedByWrongStack && process.connected) process.disconnect?.();
    return undefined;
  }
  // Paused or not, an open stdin keeps taking keys from the successor (all of
  // them on Windows, some on Linux). Closing it hands the keyboard over.
  process.stdin.destroy();
  if (await askWaitingProcess(target)) {
    process.disconnect?.();
    return undefined;
  }
  // Ctrl+C reaches both processes; the successor decides what it means.
  const ignore = (): void => {};
  process.on('SIGINT', ignore);
  try {
    let code = 0;
    while (target) {
      const ended = await openProject(target);
      code = ended.code;
      target = ended.next;
    }
    return code;
  } finally {
    process.off('SIGINT', ignore);
  }
}
