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
/**
 * Git subcommands that only read. Under Agora every other subcommand is
 * refused, including names Git does not ship: those may be aliases from the
 * user's config, which can expand to any write. Built-in names cannot be
 * shadowed by an alias, so this list is safe against them.
 */
const READ_ONLY_GIT = new Set([
  'blame',
  'cat-file',
  'check-ignore',
  'count-objects',
  'describe',
  'diff',
  'diff-files',
  'diff-index',
  'diff-tree',
  'for-each-ref',
  'grep',
  'help',
  'log',
  'ls-files',
  'ls-remote',
  'ls-tree',
  'merge-base',
  'name-rev',
  'rev-list',
  'rev-parse',
  'shortlog',
  'show',
  'show-ref',
  'status',
  'version',
  'whatchanged',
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
/** Fail-closed backstop: the pattern this guard used before the tokenizer, kept as is. */
const RAW_GIT_WRITE =
  /\bgit(?:\.exe)?\s+(?:(?:-[Cc]\s+\S+)\s+)*(?:add|commit(?:-tree)?|push|stash|worktree|clean|reset|revert|checkout|switch|update-index|read-tree)\b/i;

interface Word {
  text: string;
  /** Some part of the word was quoted, so it may hold a whole nested command. */
  quoted: boolean;
}

/**
 * POSIX-style words: adjacent quoted and unquoted fragments join (`gi"t"` is
 * `git`), backslash escapes outside single quotes, and command separators end
 * the current word and segment.
 */
function shellSegments(line: string): Word[][] {
  const segments: Word[][] = [[]];
  let text = '';
  let quoted = false;
  let started = false;
  let quote: '"' | "'" | null = null;
  const end = () => {
    if (started) segments.at(-1)?.push({ text, quoted });
    text = '';
    quoted = false;
    started = false;
  };
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i] as string;
    if (quote) {
      if (ch === quote) quote = null;
      else if (ch === '\\' && quote === '"' && i + 1 < line.length) text += line[++i];
      else text += ch;
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      quoted = true;
      started = true;
    } else if (ch === '\\' && i + 1 < line.length) {
      text += line[++i];
      started = true;
    } else if (/\s/.test(ch)) end();
    else if (/[;&|\n()`]/.test(ch) || (ch === '$' && line[i + 1] === '(')) {
      end();
      segments.push([]);
    } else {
      text += ch;
      started = true;
    }
  }
  end();
  return segments;
}

/**
 * True when a shell line may run a git write against the shared folder. Each
 * segment is tokenized, git global options are skipped before the subcommand
 * is read, and only read-only subcommands pass. Config injected through
 * `GIT_CONFIG_*` refuses the command, quoted words (a `bash -c`, `eval` or
 * `pwsh -Command` body) are scanned as commands themselves, and the raw line
 * still passes through the old pattern so the tokenizer can only add refusals.
 * This steers agents to `agora_work`; it is not a sandbox for the shell tool.
 */
export function isSharedGitWrite(line: string, depth = 0): boolean {
  if (RAW_GIT_WRITE.test(line)) return true;
  for (const words of shellSegments(line)) {
    if (
      depth < 4 &&
      words.some(
        (word) => word.quoted && /\s/.test(word.text) && isSharedGitWrite(word.text, depth + 1),
      )
    ) {
      return true;
    }
    let i = words.findIndex((word) => /(?:^|[\\/])git(?:\.exe)?$/i.test(word.text));
    if (i < 0) continue;
    if (words.slice(0, i).some((word) => /^GIT_CONFIG(?:_|=)/i.test(word.text))) return true;
    for (i += 1; i < words.length; i += 1) {
      const word = (words[i] as Word).text;
      if (!word.startsWith('-')) break;
      if (!word.startsWith('--') && word.length > 2 && /^-[Cc]/.test(word)) continue; // -Cdir
      if (inlineValueFlag(word)) continue;
      if (GIT_OPTS_WITH_VALUE.has(word)) i += 1;
    }
    const sub = words[i]?.text.toLowerCase();
    if (sub !== undefined && !READ_ONLY_GIT.has(sub)) return true;
    // Even read-only subcommands have file-writing options: `git diff
    // --output=<path>` replaces a file without going through agora_work.
    if (sub !== undefined && subcommandWritesFile(words, i)) return true;
  }
  return false;
}

function subcommandWritesFile(words: Word[], sub: number): boolean {
  for (let j = sub + 1; j < words.length; j += 1) {
    const text = (words[j] as Word).text;
    if (text === '--output' || text.startsWith('--output=')) return true;
  }
  return false;
}

function inlineValueFlag(word: string): boolean {
  const eq = word.indexOf('=');
  return eq > 0 && GIT_OPTS_WITH_VALUE.has(word.slice(0, eq));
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
    if (lines.some((line) => isSharedGitWrite(line))) {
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
