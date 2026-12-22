/**
 * Self-reported run state for Agora (host protocol, see host-protocol.ts).
 * Agora stops guessing state from the screen: each change is one
 * `agora/report_state` line on a fresh connection to `AGORA_AGENT_SOCKET`.
 *
 * Legacy contract: one JSON-RPC line per connection, answered by
 * one line, then closed; line at most 4 KiB; at most 20 reports a second;
 * every report done within ~2 s; a failure never blocks or fails the agent.
 * Only v3 TUI prompt sockets carry bounded content and accept a reverse
 * request on the same connection after the report ACK.
 */
import { spawn } from 'node:child_process';
import { createConnection } from 'node:net';
import type { EventBus } from '@wrongstack/contracts/kernel';
import { promptSocket } from './host-answer-socket.js';
import { HostPrompts, type PromptReport } from './host-prompts.js';
import { AGORA_ANSWER_VERSION, AGORA_METHODS, type AgoraHost } from './host-protocol.js';

export type AgoraRunState = 'working' | 'blocked' | 'idle' | 'done';

export interface AgoraReport extends PromptReport {
  state: AgoraRunState;
  /** A word of A-Za-z0-9_; anything else is left out. */
  event?: string | undefined;
  /** Letters, digits and `._-` only; anything else is left out. */
  sessionId?: string | undefined;
  /** On `turn_end` only: a failed turn. Left out means `ok`. */
  outcome?: 'failed' | undefined;
  /**
   * What the run actually uses (protocol v2 only). Plain values of
   * letters, digits and `. _ : / @ + -`, at most 128 characters; anything
   * else is left out. Never a key, URL, account name or secret.
   */
  route?: AgoraRoute | undefined;
}

export interface AgoraRoute {
  provider?: string | undefined;
  model?: string | undefined;
  /** Left out when the model has no such level (or does not say which it has). */
  effort?: string | undefined;
}

const ROUTE_VALUE = /^[A-Za-z0-9._:/@+-]{1,128}$/;

/** What Agora may answer; `mail` only for event names its manifest declares. */
export interface AgoraReportAnswer {
  accepted: boolean;
  mail?: { say: 'context' | 'block'; count: number } | undefined;
  refused?: string | undefined;
}

/** One report out, one answer back (undefined when nothing usable came back). */
export type AgoraReportTransport = (
  report: AgoraReport & { seq: number },
) => Promise<AgoraReportAnswer | undefined>;

const REPORT_METHOD = AGORA_METHODS.report;
const ACK_METHOD = AGORA_METHODS.ack;
const MAX_LINE_BYTES = 4096;
const TIMEOUT_MS = 2_000;
/** 20 reports a second at most. */
const MIN_SPACING_MS = 50;
const MAX_QUEUE = 64;
const EVENT_WORD = /^[A-Za-z0-9_]{1,64}$/;
const SESSION_ID = /^[A-Za-z0-9._-]{1,128}$/;
const WINDOWS_PIPE = /^\\\\[.?]\\pipe\\/i;

function parseAnswer(line: string | undefined): AgoraReportAnswer | undefined {
  if (!line) return undefined;
  try {
    const value = JSON.parse(line) as {
      result?: { accepted?: unknown; mail?: { say?: unknown; count?: unknown } };
      accepted?: unknown;
      mail?: { say?: unknown; count?: unknown };
      error?: { data?: { reason?: unknown } | unknown; message?: unknown };
    };
    if (value.error) {
      const data = value.error.data as { reason?: unknown } | undefined;
      const reason = typeof data?.reason === 'string' ? data.reason : String(value.error.message);
      return { accepted: false, refused: reason.slice(0, 200) };
    }
    const body = value.result ?? value;
    const mail = body.mail;
    const say = mail?.say === 'context' || mail?.say === 'block' ? mail.say : undefined;
    const count = typeof mail?.count === 'number' && mail.count > 0 ? Math.floor(mail.count) : 0;
    return {
      accepted: body.accepted === true,
      mail: say && count > 0 ? { say, count } : undefined,
    };
  } catch {
    return undefined;
  }
}

/** The JSON-RPC line for one report, within Agora's limits; undefined if it cannot fit. */
export function reportLine(
  token: string,
  report: AgoraReport & { seq: number },
  v3 = false,
): string | undefined {
  const params: Record<string, unknown> = { token, state: report.state, seq: report.seq };
  if (report.sessionId && SESSION_ID.test(report.sessionId)) params.session_id = report.sessionId;
  if (report.event && EVENT_WORD.test(report.event)) params.event = report.event;
  if (report.outcome === 'failed' && report.event === 'turn_end') params.outcome = 'failed';
  for (const field of ['provider', 'model', 'effort'] as const) {
    const value = report.route?.[field];
    if (value && ROUTE_VALUE.test(value)) params[field] = value;
  }
  if (v3 && report.request) params.request = report.request;
  if (v3 && report.resolution) {
    params.id = report.resolution.id;
    params.by = report.resolution.by;
    params.decision = report.resolution.decision;
  }
  const line = JSON.stringify({ jsonrpc: '2.0', id: 1, method: REPORT_METHOD, params });
  const limit = params.request ? 128 * 1024 : MAX_LINE_BYTES;
  return Buffer.byteLength(line) + 1 <= limit ? line : undefined;
}

/**
 * One request on a fresh connection to a unix socket or Windows named pipe:
 * write the line, read one answer line, close. Undefined on any failure or
 * after the time budget; never throws.
 */
export function socketRequest(path: string, line: string): Promise<string | undefined> {
  return new Promise((resolve) => {
    let settled = false;
    let buffer = '';
    const socket = createConnection({ path });
    const finish = (answer: string | undefined) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      socket.destroy();
      resolve(answer);
    };
    const timer = setTimeout(() => finish(undefined), TIMEOUT_MS);
    timer.unref?.();
    socket.setEncoding('utf8');
    socket.on('connect', () => socket.write(`${line}\n`));
    socket.on('data', (chunk: string) => {
      buffer += chunk;
      const end = buffer.indexOf('\n');
      if (end !== -1) finish(buffer.slice(0, end));
      else if (buffer.length > MAX_LINE_BYTES * 4) finish(undefined);
    });
    socket.on('end', () => finish(buffer.trim() || undefined));
    socket.on('error', () => finish(undefined));
  });
}

/** Unix socket or Windows named pipe: write the line, read one line, close. */
export function socketTransport(path: string, token: string, v3 = false): AgoraReportTransport {
  return async (report) => {
    const line = reportLine(token, report, v3);
    if (!line) return undefined;
    if (v3 && report.request && report.port) {
      return parseAnswer(await promptSocket(path, line, report.port, TIMEOUT_MS));
    }
    return parseAnswer(await socketRequest(path, line));
  };
}

/** The outcome of one wake notification, as Agora records it. */
export interface AgoraNotifyAck {
  noticeId: string;
  accepted: boolean;
  turnStarted: boolean;
  reason: string;
}

/**
 * Acknowledge a wake notification on the report channel (`agora/notify_ack`).
 * Same connection rules and token as a report. Only the socket route can
 * carry it: undefined when this host has no usable socket.
 */
export function notifyAckSender(
  host: AgoraHost,
  platform: NodeJS.Platform = process.platform,
): ((ack: AgoraNotifyAck) => Promise<boolean>) | undefined {
  const { socket, token } = host;
  if (!socket || !token) return undefined;
  if (platform === 'win32' && !WINDOWS_PIPE.test(socket)) return undefined;
  return async (ack) => {
    const line = JSON.stringify({
      jsonrpc: '2.0',
      id: 2,
      method: ACK_METHOD,
      params: {
        token,
        notice_id: ack.noticeId,
        accepted: ack.accepted,
        turn_started: ack.turnStarted,
        reason: ack.reason,
      },
    });
    if (Buffer.byteLength(line) + 1 > MAX_LINE_BYTES) return false;
    return parseAnswer(await socketRequest(socket, line))?.accepted === true;
  };
}

/**
 * Windows until Agora puts a ready pipe name in `AGORA_AGENT_SOCKET`: Agora's
 * own `agora agent report` command. The launch handles reach that one child
 * only, never the general child environment. No answer is read (the command
 * always exits 0), so `mail` is unavailable on this route.
 */
export function commandTransport(bin: string, socket: string, token: string): AgoraReportTransport {
  return (report) =>
    new Promise((resolve) => {
      const args = ['agent', 'report', '--state', report.state, '--seq', String(report.seq)];
      if (report.event && EVENT_WORD.test(report.event)) args.push('--event', report.event);
      const env: NodeJS.ProcessEnv = {
        AGORA_AGENT_SOCKET: socket,
        AGORA_REPORT_TOKEN: token,
      };
      for (const name of ['SystemRoot', 'SYSTEMROOT', 'PATH', 'Path', 'TEMP', 'TMP']) {
        if (process.env[name] !== undefined) env[name] = process.env[name];
      }
      let child: ReturnType<typeof spawn>;
      try {
        child = spawn(bin, args, { env, stdio: 'ignore', windowsHide: true, shell: false });
      } catch {
        resolve(undefined);
        return;
      }
      const timer = setTimeout(() => {
        child.kill();
        resolve(undefined);
      }, TIMEOUT_MS);
      timer.unref?.();
      child.on('error', () => {
        clearTimeout(timer);
        resolve(undefined);
      });
      child.on('exit', (code) => {
        clearTimeout(timer);
        resolve(code === 0 ? { accepted: true } : undefined);
      });
    });
}

function supportsAnswers(host: AgoraHost | undefined, platform = process.platform): boolean {
  return (
    host?.source === 'env' &&
    (host.peerVersion ?? 0) >= AGORA_ANSWER_VERSION &&
    !!host.socket &&
    !!host.token &&
    (platform !== 'win32' || WINDOWS_PIPE.test(host.socket))
  );
}

/** The transport for this host, or undefined when it cannot report at all. */
export function transportFor(
  host: AgoraHost,
  platform: NodeJS.Platform = process.platform,
): AgoraReportTransport | undefined {
  const { socket, token, agentBin } = host;
  if (!socket || !token) return undefined;
  if (platform !== 'win32' || WINDOWS_PIPE.test(socket))
    return socketTransport(socket, token, supportsAnswers(host, platform));
  return agentBin ? commandTransport(agentBin, socket, token) : undefined;
}

/**
 * Log each reason Agora refuses reports for, once. A standing reason (such as
 * `session`) cuts off state, mail and prompts for the rest of the run, and
 * nothing else on this side shows it.
 */
export function refusalLog(
  log: (message: string) => void,
): (report: AgoraReport, answer: AgoraReportAnswer | undefined) => void {
  const seen = new Set<string>();
  return (report, answer) => {
    const reason = answer?.refused?.replace(/[^\w .:-]/g, '?').slice(0, 64);
    if (!reason || seen.has(reason) || seen.size >= 16) return;
    seen.add(reason);
    log(
      `Agora refused a state report: ${reason} (event ${report.event ?? 'none'}, session ${report.sessionId ?? 'none'}). Repeats are not logged.`,
    );
  };
}

interface ReporterOptions {
  now?: () => number;
  sleep?: (ms: number) => Promise<void>;
  onAnswer?: (report: AgoraReport, answer: AgoraReportAnswer | undefined) => void;
}

/**
 * Serial, rate-limited, fire-and-forget. `report` never throws or waits;
 * `close` sends what is queued (the final `done` included) within ~2 s.
 */
export class AgoraStateReporter {
  private tail: Promise<void> = Promise.resolve();
  private queued = 0;
  private lastSeq = 0;
  private lastSentAt = 0;
  private closed = false;
  private readonly now: () => number;
  private readonly sleep: (ms: number) => Promise<void>;

  constructor(
    private readonly transport: AgoraReportTransport,
    private readonly options: ReporterOptions = {},
  ) {
    this.now = options.now ?? Date.now;
    this.sleep =
      options.sleep ??
      ((ms) =>
        new Promise((resolve) => {
          setTimeout(resolve, ms).unref?.();
        }));
  }

  /** Strictly rising; wall-clock microseconds, so it keeps rising across `--resume`. */
  private nextSeq(): number {
    this.lastSeq = Math.max(this.lastSeq + 1, Math.floor(this.now() * 1000));
    return this.lastSeq;
  }

  report(report: AgoraReport): void {
    if (this.closed) return;
    // A wedged channel must not grow memory; `done` always gets a slot.
    if (this.queued >= MAX_QUEUE && report.state !== 'done') return;
    const seq = this.nextSeq();
    this.queued++;
    this.tail = this.tail.then(async () => {
      try {
        const wait = this.lastSentAt + MIN_SPACING_MS - this.now();
        if (wait > 0) await this.sleep(wait);
        this.lastSentAt = this.now();
        const answer = await this.transport({ ...report, seq });
        this.options.onAnswer?.(report, answer);
      } catch {
        // Never let reporting fail the agent.
      } finally {
        this.queued--;
      }
    });
  }

  async close(final?: AgoraReport): Promise<void> {
    if (this.closed) return;
    if (final) this.report(final);
    this.closed = true;
    // A real timer, not the injectable pacing sleep: the exit must never
    // wait on a wedged channel for longer than one report's budget.
    let timer: ReturnType<typeof setTimeout> | undefined;
    const deadline = new Promise<void>((resolve) => {
      timer = setTimeout(resolve, TIMEOUT_MS);
      timer.unref?.();
    });
    await Promise.race([this.tail, deadline]);
    clearTimeout(timer);
  }
}

type ReportBus = Pick<EventBus, 'on'>;

/**
 * Session ids are date-sharded (`2026-12-17/sess_01…`), and Agora takes only
 * `[A-Za-z0-9._-]`. `wstack --resume sess_01…` finds the session without its
 * date folder, so the last segment is the id to report.
 */
export function resumableSessionId(id: string): string {
  return id.slice(id.lastIndexOf('/') + 1);
}

interface InstallOptions {
  events: ReportBus;
  answerHost?: AgoraHost | undefined;
  /** The current leader session id; read on every event (it changes on /new or a switch). */
  sessionId: () => string;
  reporter: AgoraStateReporter;
  /**
   * The provider/model/effort the run actually uses. Give it only when Agora
   * speaks protocol v2 (`AGORA_HOST_PROTOCOL` >= 2); otherwise leave it out
   * and no route field is ever sent.
   */
  route?: (() => AgoraRoute | undefined) | undefined;
  /**
   * Whether an `agent.run.*` event is the leader's own run. Other agents on
   * the same bus (companions, reviewers) must not turn the run idle.
   */
  isLeaderRun?: (ctx: unknown) => boolean;
  /** Whether a tool call's `agentId` is the leader's (workers report nothing). */
  isLeaderAgent?: (agentId: string) => boolean;
  now?: () => number;
}

/**
 * A mid-turn report gives Agora a chance to answer with mail (`context`).
 * Tool calls can be many a second; one report a second is plenty for that.
 */
const TOOL_REPORT_SPACING_MS = 1_000;

/** How long a refined prompt that was sent may take to start its turn. */
const REFINED_TURN_START_MS = 1_500;

/**
 * Map the run's own events to Agora states: a session starts idle, a turn is
 * working, a pending approval or form is blocked, the end of a turn is idle
 * (or blocked while an approval is still open), exit is done. Rewriting a
 * submitted prompt is working, a failed rewrite that waits for the user blocked.
 */
export function installHostStateReports(options: InstallOptions) {
  const { events, reporter } = options;
  const isLeaderAgent = options.isLeaderAgent ?? ((agentId: string) => agentId === 'leader');
  const isLeaderRun = options.isLeaderRun ?? (() => true);
  const now = options.now ?? Date.now;
  let lastToolReport = Number.NEGATIVE_INFINITY;
  let running = false;
  const pending = new Set<string>();
  let refining: 'working' | 'waiting' | 'sent' | undefined;
  let refinedTimer: ReturnType<typeof setTimeout> | undefined;
  const setRefining = (phase: typeof refining) => {
    clearTimeout(refinedTimer);
    refining = phase;
  };
  const leader = (sessionId: string | undefined) =>
    sessionId === undefined || sessionId === options.sessionId();
  const current = (): AgoraRunState => {
    if (pending.size > 0 || refining === 'waiting') return 'blocked';
    return running || refining ? 'working' : 'idle';
  };
  // The route goes out at session start and again whenever it changes.
  let lastRoute: string | undefined;
  const changedRoute = (force: boolean): AgoraRoute | undefined => {
    let route: AgoraRoute | undefined;
    try {
      route = options.route?.();
    } catch {
      return undefined;
    }
    if (!route) return undefined;
    const key = JSON.stringify([route.provider, route.model, route.effort]);
    if (!force && key === lastRoute) return undefined;
    lastRoute = key;
    return route;
  };
  const send = (
    event: string,
    route = changedRoute(event === 'session_start'),
    prompt?: PromptReport,
    outcome?: 'failed',
  ) =>
    reporter.report({
      ...prompt,
      state: current(),
      event,
      ...(outcome ? { outcome } : {}),
      sessionId: resumableSessionId(prompt?.ownerSession ?? options.sessionId()),
      ...(route ? { route } : {}),
    });
  const routeEvent = () => {
    const route = changedRoute(false);
    if (route) send('route_changed', route);
  };

  const prompts = supportsAnswers(options.answerHost)
    ? new HostPrompts(options.sessionId, (event, details) => send(event, undefined, details), now)
    : undefined;
  send('session_start');
  const offs = [
    // Switches and fallbacks report at once; a user's own /effort change
    // has no event and goes out with the next report.
    ...(
      [
        'provider.model_switched',
        'provider.fallback',
        'provider.primary_restored',
        'provider.model_rerouted',
        'leader.effort_changed',
      ] as const
    ).map((name) => events.on(name, routeEvent)),
    events.on('session.started', (e) => {
      if (e.sessionId !== undefined && e.sessionId !== options.sessionId()) return;
      running = false;
      setRefining(undefined);
      pending.clear();
      prompts?.clear();
      send('session_start');
    }),
    events.on('agent.run.started', (e) => {
      if (!leader(e.sessionId) || !isLeaderRun(e.ctx)) return;
      running = true;
      if (refining === 'sent') setRefining(undefined);
      send('turn_start');
    }),
    events.on('enhance.state', (e) => {
      if (!leader(e.sessionId)) return;
      setRefining(e.phase === 'cancelled' ? undefined : e.phase);
      if (e.phase === 'sent') {
        // The turn reports itself; only a prompt that starts none needs a report.
        refinedTimer = setTimeout(() => {
          refining = undefined;
          if (!running) send('refine_end');
        }, REFINED_TURN_START_MS);
        refinedTimer.unref?.();
      } else {
        send(
          { working: 'refine_start', waiting: 'refine_failed', cancelled: 'refine_end' }[e.phase],
        );
      }
    }),
    events.on('tool.completed', (e) => {
      if (!running || !leader(e.sessionId) || !isLeaderAgent(e.agentId)) return;
      const at = now();
      if (at - lastToolReport < TOOL_REPORT_SPACING_MS) return;
      lastToolReport = at;
      send('tool_end');
    }),
    events.on('agent.run.completed', (e) => {
      if (!leader(e.sessionId) || !isLeaderRun(e.ctx)) return;
      running = false;
      // Agora reads `outcome` (ok | failed; absent means ok) on turn_end.
      send('turn_end', undefined, undefined, e.status === 'failed' ? 'failed' : undefined);
    }),
    events.on('tool.confirm_needed', (e) => {
      if (!leader(e.sessionId)) return;
      pending.add(`confirm:${e.toolUseId}`);
      if (prompts) prompts.open(`confirm:${e.toolUseId}`, e);
      else send('approval_request');
    }),
    events.on('tool.confirm_resolved', (e) => {
      if (!leader(e.sessionId) || !pending.delete(`confirm:${e.toolUseId}`)) return;
      if (prompts) prompts.finish(`confirm:${e.toolUseId}`, e);
      else send('approval_resolved');
    }),
    events.on('user.input_requested', (e) => {
      if (!leader(e.sessionId)) return;
      pending.add(`input:${e.request.id}`);
      if (prompts) prompts.open(`input:${e.request.id}`, e);
      else send('input_request');
    }),
    events.on('user.input_resolved', (e) => {
      if (!leader(e.sessionId) || !pending.delete(`input:${e.requestId}`)) return;
      if (prompts) prompts.finish(`input:${e.requestId}`, e);
      else send('input_resolved');
    }),
  ];
  /** Unsubscribe and send `done` with the exit reason as the event word. */
  const close = async (reason: 'exit' | 'exit_error' | 'session_ended' = 'exit'): Promise<void> => {
    if (activeClose === close) activeClose = undefined;
    prompts?.clear();
    setRefining(undefined);
    for (const off of offs.splice(0)) off();
    await reporter.close({
      state: 'done',
      event: reason,
      sessionId: resumableSessionId(options.sessionId()),
    });
  };
  activeClose = close;
  return { close };
}

let activeClose: ((reason?: 'exit') => Promise<void>) | undefined;

/**
 * Send `done` from a host stop signal. The signal handlers exit the process
 * without returning through `execute`, whose finally would otherwise send it.
 * Bounded to ~2 s like any close; a no-op when no reporter is installed.
 */
export function closeHostReportsOnStop(): Promise<void> {
  return activeClose?.('exit') ?? Promise.resolve();
}

interface MailDelivery {
  mail: NonNullable<AgoraReportAnswer['mail']>;
  /** The report Agora answered. */
  report: AgoraReport;
  sessionId: string;
  /** The fixed line, from host-protocol.ts; never a body or a sender. */
  line: (count: number) => string;
  /** `enqueueRuntimeNotice` in production. */
  enqueue: (
    sessionId: string,
    notice: { source: 'host'; handle: string; title: string; seq: string; wake: boolean },
  ) => unknown;
  now?: () => number;
}

/**
 * Mail through reports (Agora ADR-0175). `context`: the fixed line joins the
 * model's context at the next iteration boundary of the running turn.
 * `block`, on the end of a turn: the same line as a notice that may start the
 * next turn through the auto-wake controller (its budget applies; Agora stops
 * after three in a row). A `block` on any other report is treated as
 * `context`. Only a count is used.
 */
export function deliverAgoraMail(delivery: MailDelivery): void {
  const { mail, report, sessionId } = delivery;
  const wake = mail.say === 'block' && report.event === 'turn_end';
  delivery.enqueue(sessionId, {
    source: 'host',
    handle: 'agora-mail',
    title: delivery.line(mail.count),
    seq: String((delivery.now ?? Date.now)()),
    wake,
  });
}
