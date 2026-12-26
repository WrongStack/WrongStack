import { createHash } from 'node:crypto';
import type { EventBus } from '@wrongstack/contracts/kernel';

/**
 * Modern terminal status & session-resume escape protocols:
 *
 * - **OSC 7501 (Program Status Protocol):** Reports live operational state
 *   (`idle`, `working`, `blocked` with `kind`: `permission` | `question` | `auth`)
 *   to compatible terminals/multiplexers so tabs, badges, and notifications
 *   reflect whether WrongStack is busy or waiting on user input.
 *
 * - **OSC 7577 (Program Resume Protocol):** When the host terminal injects
 *   `OSC7577_TOKEN`, consumes and deletes the token from the process environment
 *   (so spawned child processes never inherit it), then emits SHA-256-signed
 *   resume records (`wstack --resume <sessionId>`) so the terminal can reopen
 *   the active session after a crash or restart. Intentional clean exit emits
 *   `clear=1` so the terminal does not relaunch a closed session.
 *
 * Disable OSC 7501 with `WRONGSTACK_NO_OSC_STATUS=1`.
 * OSC 7577 is strictly opt-in via the host terminal's `OSC7577_TOKEN` env var.
 *
 * @module tui/terminal-protocols
 */

export type ProgramStatusState = 'idle' | 'working' | 'blocked';
export type ProgramBlockedKind = 'permission' | 'question' | 'auth';

export interface Osc7501StatusOptions {
  state: ProgramStatusState;
  /** Required/valid only when `state === 'blocked'`. */
  kind?: ProgramBlockedKind | undefined;
  /** Short identifier of the reporting application (sanitized to safe token chars). */
  app?: string | undefined;
  /** Optional human-readable status message (UTF-8 Base64-encoded on the wire). */
  msg?: string | undefined;
}

const OSC_ST = '\x1b\\';
const SAFE_APP_TOKEN_RE = /[^A-Za-z0-9._-]/g;
const MAX_OSC7501_MSG_CHARS = 240;

function sanitizeAppName(app: string | undefined): string | undefined {
  if (!app) return undefined;
  const cleaned = app.trim().replace(SAFE_APP_TOKEN_RE, '-').slice(0, 64);
  return cleaned.length > 0 ? cleaned : undefined;
}

/**
 * Encode an OSC 7501 Program Status Protocol sequence.
 *
 * Wire format:
 * `ESC ] 7501 ; state=<state>[:kind=<kind>][:app=<app>][:msg=<base64>] ESC \`
 */
export function encodeOsc7501Status(opts: Osc7501StatusOptions): string {
  const fields: string[] = [`state=${opts.state}`];
  if (opts.state === 'blocked' && opts.kind) {
    fields.push(`kind=${opts.kind}`);
  }
  const app = sanitizeAppName(opts.app);
  if (app) {
    fields.push(`app=${app}`);
  }
  if (opts.msg !== undefined) {
    const trimmed = opts.msg.replace(/[\r\n]+/g, ' ').trim();
    if (trimmed.length > 0) {
      let clipEnd = MAX_OSC7501_MSG_CHARS - 1;
      if (trimmed.length > MAX_OSC7501_MSG_CHARS) {
        const last = trimmed.charCodeAt(clipEnd - 1);
        if (last >= 0xd800 && last <= 0xdbff) clipEnd--;
      }
      const clipped =
        trimmed.length > MAX_OSC7501_MSG_CHARS ? `${trimmed.slice(0, clipEnd)}…` : trimmed;
      fields.push(`msg=${Buffer.from(clipped, 'utf8').toString('base64')}`);
    }
  }
  return `\x1b]7501;${fields.join(':')}${OSC_ST}`;
}

export interface ProgramStatusOptions {
  stdout: NodeJS.WriteStream;
  events: EventBus;
  appName?: string | undefined;
  env?: NodeJS.ProcessEnv | undefined;
}

export interface ProgramStatusHandle {
  /** Report that WrongStack is waiting on user interaction (`permission`, `question`, or `auth`). */
  setBlocked(kind: ProgramBlockedKind, msg?: string): void;
  /** Clear a blocked state, returning to `working` or `idle`. */
  clearBlocked(nextState?: 'idle' | 'working'): void;
  /** Unsubscribe events and reset terminal status to `idle`. */
  stop(): void;
}

export function startProgramStatusReporter(opts: ProgramStatusOptions): ProgramStatusHandle {
  const env = opts.env ?? process.env;
  if (env['WRONGSTACK_NO_OSC_STATUS'] === '1' || !opts.stdout.isTTY) {
    return {
      setBlocked: () => {},
      clearBlocked: () => {},
      stop: () => {},
    };
  }

  const app = opts.appName ?? 'wrongstack';
  let lastSeq = '';
  let manualBlocked: { kind: ProgramBlockedKind; msg?: string | undefined } | null = null;
  const pendingConfirms = new Map<string, string>();
  const pendingAuthServers = new Set<string>();
  let stopped = false;

  const emit = (status: Osc7501StatusOptions): void => {
    if (stopped) return;
    const seq = encodeOsc7501Status({ ...status, app });
    if (seq === lastSeq) return;
    lastSeq = seq;
    try {
      opts.stdout.write(seq);
    } catch {
      // stdout closed during teardown — ignore.
    }
  };

  const activeBlocked = (): { kind: ProgramBlockedKind; msg?: string | undefined } | null => {
    if (manualBlocked) return manualBlocked;
    const firstConfirm = pendingConfirms.values().next();
    if (!firstConfirm.done) {
      return { kind: 'permission', msg: firstConfirm.value };
    }
    const firstAuth = pendingAuthServers.values().next();
    if (!firstAuth.done) {
      return { kind: 'auth', msg: `Authenticate ${firstAuth.value}` };
    }
    return null;
  };

  const emitActiveBlockedOr = (fallbackState: 'idle' | 'working', fallbackMsg?: string): void => {
    const blocked = activeBlocked();
    if (blocked) {
      emit({ state: 'blocked', kind: blocked.kind, msg: blocked.msg });
    } else {
      emit({ state: fallbackState, msg: fallbackMsg });
    }
  };

  const emitWorking = (msg?: string): void => {
    if (activeBlocked()) return;
    emit({ state: 'working', msg });
  };

  const emitIdle = (): void => {
    if (activeBlocked()) return;
    emit({ state: 'idle' });
  };

  const offs: Array<() => void> = [
    opts.events.on('agent.run.started', () => emitWorking('Thinking')),
    opts.events.on('iteration.started', () => emitWorking('Thinking')),
    opts.events.on('provider.thinking_delta', () => emitWorking('Thinking')),
    opts.events.on('provider.text_delta', () => emitWorking('Responding')),
    opts.events.on('tool.started', (e) => {
      const name = (e as { name?: string | undefined }).name;
      emitWorking(name ? `Running ${name}` : 'Running tool');
    }),
    opts.events.on('tool.executed', () => emitWorking('Thinking')),
    opts.events.on('tool.confirm_needed', (e) => {
      const ev = e as { toolUseId?: string | undefined; tool?: { name?: string | undefined } };
      const id = ev.toolUseId ?? `confirm-${pendingConfirms.size + 1}`;
      const toolName = ev.tool?.name ?? 'tool';
      pendingConfirms.set(id, `Approve ${toolName}`);
      emitActiveBlockedOr('working');
    }),
    opts.events.on('tool.confirm_resolved', (e) => {
      const ev = e as { toolUseId?: string | undefined };
      if (ev.toolUseId) pendingConfirms.delete(ev.toolUseId);
      else pendingConfirms.clear();
      emitActiveBlockedOr('working');
    }),
    opts.events.on('mcp.server.auth_state', (e) => {
      const ev = e as { server?: string | undefined; state?: string | undefined };
      const server = ev.server ?? 'mcp';
      if (ev.state === 'reauth_required') {
        pendingAuthServers.add(server);
        emitActiveBlockedOr('idle');
      } else if (ev.state === 'authorized' || ev.state === 'refreshed' || ev.state === 'removed') {
        if (pendingAuthServers.delete(server)) {
          emitActiveBlockedOr('idle');
        }
      }
    }),
    opts.events.on('agent.run.completed', () => emitIdle()),
    opts.events.on('agent.run.error', () => emitIdle()),
    opts.events.on('iteration.limit_reached', () => emitIdle()),
  ];

  emit({ state: 'idle' });

  return {
    setBlocked(kind, msg) {
      manualBlocked = { kind, msg };
      emit({ state: 'blocked', kind, msg });
    },
    clearBlocked(nextState = 'working') {
      if (!manualBlocked) return;
      manualBlocked = null;
      emitActiveBlockedOr(nextState);
    },
    stop() {
      if (stopped) return;
      for (const off of offs) off();
      manualBlocked = null;
      pendingConfirms.clear();
      pendingAuthServers.clear();
      emit({ state: 'idle' });
      stopped = true;
    },
  };
}

// ── OSC 7577: Program Resume Protocol ────────────────────────────────────────

export const OSC7577_TOKEN_ENV = 'OSC7577_TOKEN';

/**
 * Read and immediately remove `OSC7577_TOKEN` from `env` so spawned child
 * processes (bash tool, git hooks, MCP servers) never inherit the secret.
 */
export function consumeOsc7577Token(env: NodeJS.ProcessEnv = process.env): string | undefined {
  const raw = env[OSC7577_TOKEN_ENV];
  if (OSC7577_TOKEN_ENV in env) {
    delete env[OSC7577_TOKEN_ENV];
  }
  const trimmed = raw?.trim();
  return trimmed && trimmed.length > 0 ? trimmed : undefined;
}

function computeOsc7577Mac(body: string, token: string): string {
  return createHash('sha256').update(`${body}:${token}`, 'utf8').digest('hex');
}

function assertValidPid(pid: number): number {
  const n = Math.floor(pid);
  if (!Number.isFinite(n) || n <= 0) {
    throw new RangeError(`OSC 7577 requires a positive integer pid, got ${String(pid)}.`);
  }
  return n;
}

function assertValidTime(unixSeconds: number): number {
  const n = Math.floor(unixSeconds);
  if (!Number.isFinite(n) || n <= 0) {
    throw new RangeError(
      `OSC 7577 requires a positive Unix timestamp in seconds, got ${String(unixSeconds)}.`,
    );
  }
  return n;
}

export interface Osc7577ResumePayload {
  pid: number;
  time: number;
  argv: readonly string[];
  cwd?: string | undefined;
  token: string;
}

/**
 * Encode an authenticated OSC 7577 Program Resume registration sequence.
 *
 * Wire format:
 * `ESC ] 7577 ; pid=<pid>:time=<unix>:argv=<b64,...>[:cwd=<b64>]:mac=<sha256hex> ESC \`
 */
export function encodeOsc7577Resume(payload: Osc7577ResumePayload): string {
  const pid = assertValidPid(payload.pid);
  const time = assertValidTime(payload.time);
  if (payload.argv.length === 0) {
    throw new RangeError('OSC 7577 argv must contain at least the program name.');
  }
  const program = payload.argv[0] ?? '';
  if (program.length === 0) {
    throw new RangeError('OSC 7577 argv[0] cannot be empty.');
  }
  if (!program.includes('/') && !program.includes('\\') && program.startsWith('-')) {
    throw new RangeError(`OSC 7577 bare program name cannot start with "-": ${program}`);
  }
  const encodedArgv = payload.argv.map((arg) => Buffer.from(arg, 'utf8').toString('base64'));
  const fields: string[] = [`pid=${pid}`, `time=${time}`, `argv=${encodedArgv.join(',')}`];
  if (payload.cwd && payload.cwd.length > 0) {
    fields.push(`cwd=${Buffer.from(payload.cwd, 'utf8').toString('base64')}`);
  }
  const body = fields.join(':');
  const mac = computeOsc7577Mac(body, payload.token);
  return `\x1b]7577;${body}:mac=${mac}${OSC_ST}`;
}

export interface Osc7577ClearPayload {
  pid: number;
  time: number;
  token: string;
}

/**
 * Encode an authenticated OSC 7577 clear sequence emitted on intentional exit.
 *
 * Wire format:
 * `ESC ] 7577 ; pid=<pid>:time=<unix>:clear=1:mac=<sha256hex> ESC \`
 */
export function encodeOsc7577Clear(payload: Osc7577ClearPayload): string {
  const pid = assertValidPid(payload.pid);
  const time = assertValidTime(payload.time);
  const body = `pid=${pid}:time=${time}:clear=1`;
  const mac = computeOsc7577Mac(body, payload.token);
  return `\x1b]7577;${body}:mac=${mac}${OSC_ST}`;
}

export interface ProgramResumeOptions {
  stdout: NodeJS.WriteStream;
  env?: NodeJS.ProcessEnv | undefined;
  pid?: number | undefined;
  /** Command name or absolute executable path (defaults to `'wstack'`). */
  program?: string | undefined;
  /** Default working directory for resume records. */
  cwd?: string | undefined;
  /** Extra CLI flags preserved across resume (e.g. profile / config dir). */
  extraArgs?: readonly string[] | undefined;
  /** Clock injection for deterministic tests. */
  now?: (() => number) | undefined;
}

export interface ProgramResumeHandle {
  /** True when the host terminal supplied `OSC7577_TOKEN` and stdout is a TTY. */
  readonly enabled: boolean;
  /** Register or update the active session's resume command (`<program> ... --resume <id>`). */
  reportSession(sessionId: string, cwd?: string): void;
  /** Clear the resume record on intentional clean exit. */
  clear(): void;
}

export function createProgramResumeReporter(opts: ProgramResumeOptions): ProgramResumeHandle {
  // Always strip the secret token from the environment even when stdout is not a TTY.
  const token = consumeOsc7577Token(opts.env ?? process.env);
  if (!token || !opts.stdout.isTTY) {
    return {
      enabled: false,
      reportSession: () => {},
      clear: () => {},
    };
  }

  const pid = opts.pid ?? process.pid;
  const program = opts.program ?? 'wstack';
  const extraArgs = opts.extraArgs ? [...opts.extraArgs] : [];
  const defaultCwd = opts.cwd;
  const nowSeconds = () => Math.max(1, Math.floor((opts.now ? opts.now() : Date.now()) / 1000));

  let lastKey = '';
  let cleared = false;

  const write = (seq: string): void => {
    try {
      opts.stdout.write(seq);
    } catch {
      // stdout closed during teardown — ignore.
    }
  };

  return {
    enabled: true,
    reportSession(sessionId: string, cwd?: string) {
      const trimmed = sessionId.trim();
      if (!trimmed) return;
      const effectiveCwd = cwd ?? defaultCwd;
      const key = `${trimmed}\0${effectiveCwd ?? ''}`;
      if (key === lastKey && !cleared) return;
      lastKey = key;
      cleared = false;
      const seq = encodeOsc7577Resume({
        pid,
        time: nowSeconds(),
        argv: [program, ...extraArgs, '--resume', trimmed],
        cwd: effectiveCwd,
        token,
      });
      write(seq);
    },
    clear() {
      if (cleared) return;
      cleared = true;
      lastKey = '';
      const seq = encodeOsc7577Clear({
        pid,
        time: nowSeconds(),
        token,
      });
      write(seq);
    },
  };
}
