import { homedir, hostname } from 'node:os';
import * as path from 'node:path';
import type { Tool } from '@wrongstack/contracts/types';
import { shellCommandLinesFromInput } from '@wrongstack/core/security';
import { withFileLock } from '@wrongstack/persistence';

const cache = path.join(homedir(), '.cache', 'wrongstack', 'agora');
const cargo = /\bcargo(?:\.exe)?\s+(?:build|test|check|bench|clippy|run|nextest)\b/i;
const browser = /\b(?:playwright\s+test|cypress\s+run|test:e2e)\b/i;
const perf =
  /\b(?:cargo\s+bench|hyperfine|(?:bun|npm|pnpm|yarn)\s+(?:run\s+)?(?:benchmark|bench))\b/i;
/** Git subcommands that write the shared checkout, its index or its refs. */
const SHARED_GIT_WRITES = new Set([
  'add',
  'am',
  'apply',
  'checkout',
  'cherry-pick',
  'clean',
  'commit',
  'commit-tree',
  'merge',
  'mv',
  'pull',
  'push',
  'read-tree',
  'rebase',
  'reset',
  'restore',
  'revert',
  'rm',
  'stash',
  'switch',
  'symbolic-ref',
  'update-index',
  'update-ref',
  'worktree',
]);
/** Global options that take their value as the next token. */
const GIT_OPTS_WITH_VALUE = new Set([
  '-c',
  '-C',
  '--git-dir',
  '--work-tree',
  '--namespace',
  '--super-prefix',
  '--config-env',
  '--exec-path',
  '--list-cmds',
]);

function shellWords(segment: string): string[] {
  const words: string[] = [];
  for (const match of segment.matchAll(/"((?:[^"\\]|\\.)*)"|'([^']*)'|(\S+)/g)) {
    words.push((match[1] ?? match[2] ?? match[3] ?? '').replace(/\\(.)/g, '$1'));
  }
  return words;
}

/**
 * True when a shell line runs a git write against the shared folder. Each
 * command segment is tokenized, every git global option is skipped (`-C dir`,
 * `-c k=v`, `--git-dir=…`, `--no-pager`, …) before the subcommand is read, and
 * an inline `alias.*` definition is refused outright since it can name any
 * subcommand. A regex over the raw line missed options it did not list.
 */
export function isSharedGitWrite(line: string): boolean {
  for (const segment of line.split(/[;&|\n()`]|\$\(/)) {
    const words = shellWords(segment);
    let i = words.findIndex((word) => /(?:^|[\\/])git(?:\.exe)?$/i.test(word));
    if (i < 0) continue;
    for (i += 1; i < words.length; i += 1) {
      const word = words[i] as string;
      if (!word.startsWith('-')) break;
      const [flag, inline] = word.split('=', 2) as [string, string | undefined];
      const value = inline ?? (GIT_OPTS_WITH_VALUE.has(flag) ? words[i + 1] : undefined);
      if ((flag === '-c' || flag === '--config-env') && /^alias\./i.test(value ?? '')) return true;
      if (inline === undefined && GIT_OPTS_WITH_VALUE.has(flag)) i += 1;
    }
    const sub = words[i]?.toLowerCase();
    if (sub && SHARED_GIT_WRITES.has(sub)) return true;
  }
  return false;
}

export function agoraTargetDir(runKey: string): string {
  return path.join(cache, 'targets', runKey);
}

/** Machine-level coordination among WrongStack runs using the same user cache. */
async function withSlot<T>(dir: string, exclusive: boolean, fn: () => Promise<T>): Promise<T> {
  const slot = (number: number, run: () => Promise<T>) =>
    withFileLock(path.join(dir, `job-${number}`), run, { timeoutMs: 200 });
  // Perf takes both slots in the same order. Hold the lock until execution and
  // the completion announcement settle, not merely until the job starts.
  if (exclusive) return slot(1, () => slot(2, fn));
  let entered = false;
  try {
    return await slot(1, async () => {
      entered = true;
      return fn();
    });
  } catch (error) {
    if (entered) throw error;
    return slot(2, fn);
  }
}

/** Retain the original tool permission, sandbox, arguments, and execution. */
export function coordinateAgoraJob(
  tool: Tool,
  targetDir: string,
  announce: (message: string, signal: AbortSignal) => Promise<unknown>,
  warn: (message: string) => void,
  options: { platform?: NodeJS.Platform; lockDir?: string } = {},
): Tool {
  const classify = (input: unknown) => {
    const { lines } = shellCommandLinesFromInput(input);
    if (lines.some(isSharedGitWrite)) {
      throw new Error(
        'Use agora_work for shared-folder mutations; raw Git writes are not supported.',
      );
    }
    const isCargo = lines.some((line) => cargo.test(line));
    const kind =
      tool.name === 'e2e' || lines.some((line) => browser.test(line))
        ? 'browser/e2e'
        : lines.some((line) => perf.test(line))
          ? 'benchmark'
          : isCargo
            ? 'cargo'
            : undefined;
    return { kind, isCargo, lines };
  };
  const execute: Tool['execute'] = async (input, ctx, opts) => {
    const { kind, isCargo, lines } = classify(input);
    if (!kind) return tool.execute(input, ctx, opts);
    if ((options.platform ?? process.platform) !== 'linux') {
      throw new Error(
        'Agora priority controls require a Linux host. Ask the leader to schedule this job on Linux.',
      );
    }
    const line = lines[0] ?? '';
    if (
      lines.length !== 1 ||
      !/^(?:CARGO_TARGET_DIR="[^"\n]+" )?nice -n 19 ionice -c3 /.test(line) ||
      /[;&|`\r\n]/.test(line) ||
      line.includes('$(')
    ) {
      throw new Error(
        'Use one approved shell command prefixed with nice -n 19 ionice -c3 for the Agora workload.',
      );
    }
    if (
      isCargo &&
      (!line.startsWith(`CARGO_TARGET_DIR="${targetDir}" `) || !/(?:^|\s)-j4(?:\s|$)/.test(line))
    ) {
      throw new Error(`Use CARGO_TARGET_DIR="${targetDir}" and Cargo -j4 for this run.`);
    }
    return withSlot(options.lockDir ?? cache, kind === 'benchmark', async () => {
      opts.signal.throwIfAborted();
      const args =
        input !== null && typeof input === 'object' && 'cwd' in input ? input.cwd : undefined;
      const cwd = typeof args === 'string' ? args : (ctx.workingDir ?? ctx.cwd);
      const summary = `${kind} on ${hostname()} (${cwd}); target ${targetDir}; nice 19 / ionice -c3${isCargo ? ' / -j4' : ''}`;
      await announce(`Starting ${summary}`, opts.signal);
      try {
        opts.signal.throwIfAborted();
        return await tool.execute(input, ctx, opts);
      } finally {
        try {
          await announce(`Done: ${kind} on ${hostname()}.`, AbortSignal.timeout(3_000));
        } catch {
          warn(`Agora #project done notice failed for ${kind}.`);
        }
      }
    });
  };
  const stream = tool.executeStream;
  return {
    ...tool,
    execute,
    ...(stream
      ? {
          async *executeStream(input, ctx, opts) {
            if (classify(input).kind)
              yield { type: 'final' as const, output: await execute(input, ctx, opts) };
            else yield* stream.call(tool, input, ctx, opts);
          },
        }
      : {}),
  };
}
