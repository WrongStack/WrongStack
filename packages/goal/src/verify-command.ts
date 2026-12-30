import { spawn } from 'node:child_process';
import { buildChildEnv, toErrorMessage } from '@wrongstack/core/utils';
import { treeKill, WIN32_TREE_KILL_BUDGET_MS } from '@wrongstack/core/utils/tree-kill';

/**
 * Cap on captured command output. Verification commands (`pnpm test` across
 * a large monorepo) can emit tens of MB on a verbose run — accumulating the
 * full transcript spikes the host heap for output nothing ever reads in
 * full. The TAIL is kept: the failure summary lives at the end of a test run.
 */
export const MAX_CMD_OUTPUT = 200_000;

/** Longest delay `setTimeout` accepts; a larger one fires at once. */
const MAX_TIMER_MS = 2_147_483_647;

/**
 * The last `cap` characters of a stream, trimmed WHILE it grows (at 2x the
 * cap, so amortized linear). Collecting every chunk and slicing once at the
 * end held the whole transcript: +146 MB retained for 150 MB of output.
 */
export function createTailBuffer(cap: number): {
  push(chunk: string): void;
  value(): string;
  retained(): number;
} {
  cap = Number.isFinite(cap) ? Math.max(0, Math.trunc(cap)) : 0;
  let chunks: string[] = [];
  let total = 0;
  return {
    push(chunk) {
      if (!cap) return;
      chunks.push(chunk);
      total += chunk.length;
      if (total > 2 * cap) {
        const tail = chunks.join('').slice(-cap);
        chunks = [tail];
        total = tail.length;
      }
    },
    value() {
      const joined = chunks.join('');
      const out = joined.length > cap ? joined.slice(-cap) : joined;
      // A cut inside a surrogate pair (emoji) leaves a lone low surrogate.
      return /^[\uDC00-\uDFFF]/.test(out) ? out.slice(1) : out;
    },
    retained: () => total,
  };
}

// Commands a custom verify command may start. Intentionally NARROW: goal runs
// WITHOUT user confirmation, so its base set is just the package-manager
// script runners — far narrower than the `exec` tool's default allowlist.
export const GOAL_BASE_SAFE_CMDS: ReadonlySet<string> = new Set(['pnpm', 'npm', 'yarn', 'bun']);

// Effective autonomous allowlist = base ∪ the user's EXPLICIT trusted
// `tools.exec.allow` − `tools.exec.deny`. We extend by the user's explicit
// opt-ins only (not exec's broadened defaults), and only from trusted config —
// `tools.exec.allow` is stripped from untrusted in-project repo config by the
// config loader, so a repo cannot widen what runs autonomously here.
let goalAllowed: Set<string> = new Set(GOAL_BASE_SAFE_CMDS);
let goalDenied: Set<string> = new Set();

/**
 * Extend/trim the autonomous goal command allowlist from the user's exec
 * policy. Mirrors `configureExecPolicy` but keeps goal's narrower base.
 * Idempotent (always rebuilt from the base). Every Goal host calls it at boot.
 */
export function configureGoalPolicy(
  opts: { allow?: readonly string[] | undefined; deny?: readonly string[] | undefined } = {},
): void {
  const next = new Set(GOAL_BASE_SAFE_CMDS);
  for (const c of opts.allow ?? []) {
    const n = c.trim();
    if (n) next.add(n);
  }
  goalDenied = new Set((opts.deny ?? []).map((c) => c.trim()).filter(Boolean));
  for (const c of goalDenied) next.delete(c);
  goalAllowed = next;
}

/** Reset the goal allowlist to its built-in base (tests / re-init). */
export function resetGoalPolicy(): void {
  configureGoalPolicy();
}

/** Whether `cmd` may run in autonomous goal verification. */
export function isGoalCommandAllowed(cmd: string): boolean {
  return goalAllowed.has(cmd.trim());
}

/** Whether the user refused `cmd` in `tools.exec.deny`. */
export function isGoalCommandDenied(cmd: string): boolean {
  return goalDenied.has(cmd.trim());
}

// Destructive shell patterns that must never execute autonomously.
// Mirrors the yolo-risk.ts pattern set for goal context.
export const DESTRUCTIVE_PATTERNS: readonly RegExp[] = [
  /\brm\s+-rf\s+\//,
  /\bdangerously\s+(?:force|reset|--hard)\b/,
  /\bgit\s+clean\s+-[xdf]{2,}/,
  /\bgit\s+reset\s+--hard\b/,
  /[;&|]/, // command chaining / backgrounding (; && || | &)
  /`[^`]+`/, // backtick subshell
  /\$\(/, // $(...) subshell
  /[\r\n]/, // a line break separates commands in a shell, like `;`
];

/**
 * The executable of a shell command line (`go test ./...` -> `go`): the first
 * token, surrounding quotes removed. The allowlist names executables, so a
 * command line is gated on this, not on the whole string.
 */
function commandLineExecutable(commandLine: string): string {
  // Require whitespace or end-of-line after a quoted executable so adjacent
  // shells concatenation like `"bun"x` or `"npm"\pwn.cmd` cannot smuggle a
  // different binary past the allowlist.
  const m = /^\s*(?:"([^"]*)"(?=\s|$)|'([^']*)'(?=\s|$)|([^"'\s]\S*))/.exec(commandLine);
  return m ? (m[1] ?? m[2] ?? m[3] ?? '') : '';
}

export interface VerifyCommandResult {
  code: number;
  out: string;
  /** The command was stopped because it ran longer than its limit. */
  timedOut?: boolean | undefined;
  /** The command was stopped because the run was. */
  aborted?: boolean | undefined;
  /** The command gate refused it; nothing ran. */
  refused?: boolean | undefined;
  /** The executable does not exist. */
  missing?: boolean | undefined;
}

export interface VerifyCommandOptions {
  timeoutMs?: number | undefined;
  signal?: AbortSignal | undefined;
}

/**
 * Run a command and keep the tail of its combined output. When the limit or
 * the signal ends it, the whole process tree goes: a test runner's workers
 * would otherwise go on behind the shell that started them.
 */
export function runCaptured(
  command: string,
  args: readonly string[],
  opts: VerifyCommandOptions & {
    cwd: string;
    shell?: boolean | undefined;
    windowsVerbatimArguments?: boolean | undefined;
    env?: NodeJS.ProcessEnv | undefined;
  },
): Promise<VerifyCommandResult> {
  const { signal, shell = false } = opts;
  if (signal?.aborted) return Promise.resolve({ code: 1, out: '', aborted: true });
  return new Promise((resolve, reject) => {
    const tail = createTailBuffer(MAX_CMD_OUTPUT);
    let child: ReturnType<typeof spawn>;
    try {
      child = spawn(command, [...args], {
        cwd: opts.cwd,
        env: opts.env ?? buildChildEnv({ cwd: opts.cwd }),
        stdio: ['ignore', 'pipe', 'pipe'],
        shell,
        windowsHide: true,
        windowsVerbatimArguments: opts.windowsVerbatimArguments ?? false,
        // Its own process group, so the stop below reaches every descendant.
        detached: process.platform !== 'win32',
      });
    } catch (err) {
      reject(err);
      return;
    }
    let ended: { timedOut?: true; aborted?: true } | undefined;
    let backstop: ReturnType<typeof setTimeout> | undefined;
    const settle = (result: VerifyCommandResult): void => {
      clearTimeout(timer);
      clearTimeout(backstop);
      signal?.removeEventListener('abort', onAbort);
      resolve({ ...result, ...ended });
    };
    const end = (why: { timedOut?: true; aborted?: true }): void => {
      if (ended) return;
      ended = why;
      treeKill(child, { force: true, processGroupLeader: true });
      // A surviving descendant may still hold the pipes: do not wait for it.
      child.stdout?.destroy();
      child.stderr?.destroy();
      backstop = setTimeout(
        () => settle({ code: 1, out: tail.value().trim() }),
        WIN32_TREE_KILL_BUDGET_MS,
      );
    };
    const onAbort = (): void => end({ aborted: true });
    const rawTimeoutMs =
      typeof opts.timeoutMs === 'number' && Number.isFinite(opts.timeoutMs) && opts.timeoutMs > 0
        ? opts.timeoutMs
        : 120_000;
    const timer = setTimeout(() => end({ timedOut: true }), Math.min(rawTimeoutMs, MAX_TIMER_MS));
    signal?.addEventListener('abort', onAbort, { once: true });
    // Per stream, so a character split at a pipe-chunk boundary is carried
    // over instead of becoming U+FFFD.
    child.stdout?.setEncoding('utf8');
    child.stderr?.setEncoding('utf8');
    child.stdout?.on('data', (c: string) => tail.push(c));
    child.stderr?.on('data', (c: string) => tail.push(c));
    child.on('error', (err) =>
      settle({
        code: 1,
        out: `${tail.value()}${toErrorMessage(err)}`,
        ...((err as NodeJS.ErrnoException).code === 'ENOENT' ? { missing: true } : {}),
      }),
    );
    child.on('close', (code) => settle({ code: code ?? 1, out: tail.value().trim() }));
  });
}

/** Run a command the user configured, after the autonomous command gate. */
export function runCmd(
  cmd: string,
  args: string[],
  cwd: string,
  shell = false,
  opts: VerifyCommandOptions = {},
): Promise<VerifyCommandResult> {
  // A shell command line (WRONGSTACK_GOAL_VERIFY_CMD) is gated on its
  // executable, the documented contract (`go` in tools.exec.allow runs
  // `go test ./...`); an exact allowlisted line is still accepted.
  const executable = shell && args.length === 0 ? commandLineExecutable(cmd) : cmd;
  if (!isGoalCommandAllowed(cmd) && !isGoalCommandAllowed(executable)) {
    return Promise.resolve({
      code: 1,
      refused: true,
      out:
        `goal: command "${cmd}" not in autonomous safe-commands allowlist. ` +
        `Allowed: ${[...goalAllowed].join(', ')}. ` +
        `Add it to tools.exec.allow in the active profile config (trusted config only), ` +
        `or set WRONGSTACK_GOAL_VERIFY_CMD to an allowed command.`,
    });
  }
  const fullCmd = [cmd, ...args].join(' ');
  for (const pat of DESTRUCTIVE_PATTERNS) {
    if (pat.test(fullCmd)) {
      return Promise.resolve({
        code: 1,
        refused: true,
        out: `goal: rejected destructive command pattern: ${fullCmd}`,
      });
    }
  }
  return runCaptured(cmd, args, { cwd, shell, ...opts });
}
