import { spawn } from 'node:child_process';
import * as fs from 'node:fs/promises';
import { StringDecoder } from 'node:string_decoder';
import type { Tool } from '@wrongstack/contracts/types';
import { FsError, ToolValidationError } from '@wrongstack/contracts/types';
import { buildChildEnv, toErrorMessage } from '@wrongstack/core/utils';
import { compileUserRegex } from './_regex.js';
import { PARSED_COMMAND_OUTPUT_GUARD_BYTES, safeResolveReal } from './_util.js';

export interface LogsInput {
  service?: string | undefined;
  path?: string | undefined;
  lines?: number | undefined;
  filter?: string | undefined;
  since?: '1h' | '6h' | '24h' | 'all' | undefined;
  cwd?: string | undefined;
}

export interface LogEntry {
  timestamp: string;
  level: string;
  message: string;
  source?: string | undefined;
}

export interface LogsOutput {
  source: string;
  entries: LogEntry[];
  total: number;
  truncated: boolean;
  stream_mode: boolean;
}

export const logsTool: Tool<LogsInput, LogsOutput> = {
  name: 'logs',
  category: 'Logs',
  description:
    'Read logs from files or Docker containers. Useful for debugging running applications.',
  usageHint:
    'DEBUGGING TOOL — USE CAREFULLY IN AUTONOMOUS MODE:\n\n' +
    '- Prefer `path` for local files or `service` for Docker containers.\n' +
    '- Always use `filter` (regex) when possible to reduce noise and token usage.\n' +
    '- `since` narrows Docker logs to a recent window.',
  selection: {
    doNotUseWhen:
      'streaming live output from a command you start yourself, or reading an ordinary project source/text file.',
    useInstead: ['process_watch', 'read'],
  },
  permission: 'confirm',
  mutating: false,
  timeoutMs: 30_000,
  maxOutputBytes: 262_144,
  capabilities: ['shell.restricted'],
  icon: 'logs',
  inputSchema: {
    type: 'object',
    properties: {
      service: {
        type: 'string',
        description: 'Docker container name (passed to `docker logs`)',
      },
      path: {
        type: 'string',
        description: 'Path to log file (alternative to service)',
      },
      lines: {
        type: 'integer',
        description: 'Number of log lines to fetch (default: 100, 0 for all)',
        minimum: 0,
        maximum: 10000,
      },
      filter: {
        type: 'string',
        description: 'Regex pattern to filter log lines',
      },
      since: {
        type: 'string',
        enum: ['1h', '6h', '24h', 'all'],
        description: 'Only show Docker logs since duration (ignored for files; "all" = no limit)',
      },
      cwd: { type: 'string', description: 'Working directory (default: cwd)' },
    },
  },
  async execute(input, ctx, opts) {
    const cwd = input.cwd ? await safeResolveReal(input.cwd, ctx) : ctx.cwd;
    const signal = opts?.signal ?? ctx.signal ?? new AbortController().signal;
    signal.throwIfAborted();
    const VALID_SINCE: ReadonlySet<string> = new Set(['1h', '6h', '24h', 'all']);
    if (input.since !== undefined && !VALID_SINCE.has(input.since)) {
      throw new ToolValidationError({
        message: `logs: invalid since option "${input.since}". Allowed: 1h, 6h, 24h, all`,
        field: 'since',
      });
    }

    const rawLines =
      typeof input.lines === 'number' && !Number.isNaN(input.lines) ? input.lines : 100;
    const lines = Math.max(0, Math.floor(rawLines));

    let filterRe: RegExp | null = null;
    if (input.filter) {
      const compiled = compileUserRegex(input.filter, 'i');
      if (!compiled.ok) {
        throw new ToolValidationError({
          message: `logs: ${compiled.reason}`,
          field: 'filter',
        });
      }
      filterRe = compiled.regex;
    }

    if (input.service) {
      return await dockerLogs(input.service, lines, filterRe, cwd, signal, input.since);
    }

    if (input.path) {
      // Realpath containment (not just the syntactic check): a symlink inside
      // the project pointing at /var/log/… must not be readable through here.
      const resolved = await safeResolveReal(input.path, ctx);
      let stat: import('node:fs').Stats;
      try {
        stat = await fs.stat(resolved);
      } catch (err) {
        const code = (err as NodeJS.ErrnoException).code;
        if (code === 'ENOENT') {
          throw new FsError({
            message: `logs: file not found "${input.path}"`,
            code: 'FS_READ_FAILED',
            path: resolved,
            context: { errno: 'ENOENT' },
          });
        }
        throw new FsError({
          message: `logs: failed to stat "${input.path}": ${toErrorMessage(err)}`,
          code: 'FS_READ_FAILED',
          path: resolved,
          context: { errno: code },
          cause: err,
        });
      }
      if (!stat.isFile()) {
        throw new FsError({
          message: `logs: "${input.path}" is not a regular file`,
          code: 'FS_READ_FAILED',
          path: resolved,
          context: { reason: 'not-a-regular-file' },
        });
      }
      return await fileLogs(resolved, lines, filterRe, signal);
    }

    throw new ToolValidationError({
      message: 'logs: provide `service` (Docker container) or `path` (log file)',
      field: 'path',
    });
  },
};

async function dockerLogs(
  service: string,
  lines: number,
  filterRe: RegExp | null,
  cwd: string,
  signal: AbortSignal,
  since?: string | undefined,
): Promise<LogsOutput> {
  // Validate service name to prevent container name injection.
  // Docker container names are limited to [a-zA-Z0-9][a-zA-Z0-9._-]+.
  // Every failure in this function throws: an empty `entries: []` result is
  // indistinguishable from "the container logged nothing".
  if (!/^[a-zA-Z0-9][a-zA-Z0-9._:-]+$/.test(service)) {
    throw new ToolValidationError({
      message: `logs: invalid Docker container name "${service}"`,
      field: 'service',
    });
  }
  const args = ['logs'];
  if (lines > 0) args.push('--tail', String(lines));
  // `since: 'all'` (and absent) = no --since flag; the durations pass through
  // to `docker logs --since <duration>` verbatim.
  if (since && since !== 'all') {
    const sinceMap: Record<string, string> = { '1h': '1h', '6h': '6h', '24h': '24h' };
    args.push('--since', sinceMap[since] ?? '1h');
  }
  args.push('--timestamps', service);

  signal.throwIfAborted();

  return new Promise((resolve, reject) => {
    let stdout = '';
    let stderr = '';
    const MAX = PARSED_COMMAND_OUTPUT_GUARD_BYTES;
    const stdoutDecoder = new StringDecoder('utf8');
    const stderrDecoder = new StringDecoder('utf8');
    let settled = false;

    const settle = (fn: () => void) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      fn();
    };
    const finish = (result: LogsOutput) => settle(() => resolve(result));
    const fail = (err: Error) => settle(() => reject(err));

    const child = spawn('docker', args, {
      cwd,
      signal,
      env: buildChildEnv(),
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: true,
    });

    // `docker logs --tail N` reads recent lines and exits — fast when the
    // daemon is up. But if the daemon is unreachable (common on CI runners
    // with no running Docker), the CLI can hang on the socket connection and
    // emit neither `close` nor `error`. Kill it and fail so the tool (and its
    // tests) never hang.
    const timer = setTimeout(() => {
      child.kill('SIGTERM');
      fail(
        new Error(
          `logs: docker logs did not finish within ${DOCKER_LOGS_TIMEOUT_MS}ms (is the Docker daemon running?)`,
        ),
      );
    }, DOCKER_LOGS_TIMEOUT_MS);

    child.stdout?.on('data', (c: Buffer) => {
      if (stdout.length < MAX) {
        const text = stdoutDecoder.write(c);
        stdout += text.slice(0, MAX - stdout.length);
      }
    });
    child.stderr?.on('data', (c: Buffer) => {
      if (stderr.length < MAX) {
        const text = stderrDecoder.write(c);
        stderr += text.slice(0, MAX - stderr.length);
      }
    });
    // When the child is SIGTERM-killed on timeout (or aborted via `signal`),
    // its pipes can emit `error` (e.g. EPIPE on Windows). Without a listener
    // that surfaces as an unhandled error and can fail the host/test — swallow
    // it at debug level; `child.on('error')` and the timeout already drive the result.
    child.stdout?.on('error', (e) => {
      console.log(
        JSON.stringify({ level: 'debug', event: 'pipe_error', stream: 'stdout', error: e.message }),
      );
    });
    child.stderr?.on('error', (e) => {
      console.log(
        JSON.stringify({ level: 'debug', event: 'pipe_error', stream: 'stderr', error: e.message }),
      );
    });
    child.on('close', (code: number | null) => {
      // Non-zero = docker itself failed (no such container, daemon error);
      // its message would otherwise be parsed into a fake "info" log entry.
      if (code !== 0) {
        fail(
          new Error(
            `logs: docker logs exited with code ${code ?? 'null'}: ${stderr.trim() || 'no output'}`,
          ),
        );
        return;
      }
      const output = stdout + stderr;
      const entries = parseLogLines(output, filterRe);
      finish({
        source: `docker:${service}`,
        entries,
        total: entries.length,
        truncated: output.length >= MAX,
        stream_mode: false,
      });
    });
    child.on('error', (err) =>
      fail(new Error(`logs: could not run docker: ${err.message}`, { cause: err })),
    );
  });
}

/**
 * Hard ceiling for a `docker logs` read. The daemon may be unreachable on CI
 * (no Docker running), where the CLI hangs on the socket without ever exiting.
 */
const DOCKER_LOGS_TIMEOUT_MS = 3_000;

// Hard cap on tail-window size — `lines: 0` historically meant "all" and
// happily buffered an entire multi-GB log into memory. Cap at 100k lines;
// callers that need more should narrow with `filter`.
const MAX_TAIL_LINES = 100_000;

async function fileLogs(
  path: string,
  lines: number,
  filterRe: RegExp | null,
  signal: AbortSignal,
): Promise<LogsOutput> {
  signal.throwIfAborted();
  const { createInterface } = await import('node:readline');
  const { createReadStream } = await import('node:fs');
  const entries: LogEntry[] = [];

  // Effective tail window: clamp to MAX_TAIL_LINES; treat 0 / negative as
  // "max window" rather than "unlimited" so a malicious /proc/kcore path
  // cannot OOM the worker.
  const effLines = lines > 0 ? Math.min(lines, MAX_TAIL_LINES) : MAX_TAIL_LINES;
  // Rolling window backed by a fixed-size circular buffer — at most
  // `effLines` strings live in memory regardless of file size.
  const window: string[] = new Array(effLines);
  let writeIdx = 0;
  let totalLines = 0;

  signal.throwIfAborted();
  const input = createReadStream(path);
  const rl = createInterface({
    input,
    crlfDelay: Number.POSITIVE_INFINITY,
  });
  // Closing the owned reader wakes an idle iterator; the signal checks retain
  // the caller's abort reason instead of reporting a successful partial tail.
  const abortRead = () => {
    input.destroy();
    rl.close();
  };
  signal.addEventListener('abort', abortRead, { once: true });
  try {
    signal.throwIfAborted();
    for await (const line of rl) {
      signal.throwIfAborted();
      if (filterRe && !filterRe.test(line)) continue;
      window[writeIdx] = line;
      writeIdx = (writeIdx + 1) % effLines;
      totalLines++;
    }
    signal.throwIfAborted();
  } finally {
    signal.removeEventListener('abort', abortRead);
    rl.close();
    input.destroy();
  }

  // Read the window back in arrival order.
  const ordered: string[] = [];
  const start = totalLines >= effLines ? writeIdx : 0;
  const count = Math.min(totalLines, effLines);
  for (let i = 0; i < count; i++) {
    const v = window[(start + i) % effLines];
    if (v !== undefined) ordered.push(v);
  }

  for (const line of ordered) {
    const parsed = parseLine(line);
    if (parsed) entries.push(parsed);
  }

  return {
    source: path,
    entries,
    total: entries.length,
    truncated: totalLines > effLines,
    stream_mode: false,
  };
}

function parseLogLines(output: string, filterRe: RegExp | null): LogEntry[] {
  const lines = output.split('\n').filter(Boolean);
  const entries: LogEntry[] = [];

  for (const line of lines) {
    if (filterRe && !filterRe.test(line)) continue;
    const parsed = parseLine(line);
    if (parsed) entries.push(parsed);
  }

  return entries;
}

function parseLine(line: string): LogEntry | null {
  const tsMatch = /^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z?)\s+(.*)/.exec(line);
  const timestamp = tsMatch?.[1] ?? '';
  const rest = tsMatch ? (tsMatch[2] ?? '') : line;

  // Only a LEADING level token (`INFO x`, `[warn] x`, `error: x`) is the level
  // and leaves the message. Any first word was taken as the level
  // (`…Z Server listening` → level "server", message "listening"), and a level
  // word mid-line cut the message down to what followed it.
  const lead =
    /^\[?(ERROR|ERR|WARN|WARNING|INFO|DEBUG|TRACE|FATAL|CRITICAL|CRIT|NOTICE|VERBOSE)\b\]?:?\s*(.*)/i.exec(
      rest,
    );
  if (lead) {
    return { timestamp, level: lead[1]!.toLowerCase(), message: lead[2] ?? '' };
  }

  // A level word elsewhere labels the line; the message stays whole.
  const levelMatch = /\b(ERROR|WARN|INFO|DEBUG|TRACE)\s+/i.exec(rest);
  return {
    timestamp,
    level: levelMatch?.[1]?.toLowerCase() ?? 'info',
    message: rest,
  };
}
