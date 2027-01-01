import type { EventBus } from '@wrongstack/contracts/kernel';
import type { Config, Logger } from '@wrongstack/contracts/types';
import type { SecretScrubber } from '@wrongstack/contracts/types/secret-scrubber';
import type { ToolAuditLog } from '@wrongstack/core/storage';
import { toErrorMessage } from '@wrongstack/core/utils';

export interface WireToolAuditOptions {
  events: EventBus;
  /**
   * Root sessions directory; the sidecar is `<session>.audit.jsonl` beside the
   * transcript. A getter is called with each call's session id, for a host
   * whose sessions can sit in different projects (the WebUI server), so a call
   * lands in its own session's project.
   */
  sessionsDir: string | ((sessionId: string) => string);
  /** Live config: `session.toolAudit` is read at each call, so it can be turned on mid-session. */
  getConfig: () => Pick<Config, 'session'>;
  /** Without a scrubber nothing is recorded: the sidecar must never be an unredacted copy. */
  scrubber: SecretScrubber | undefined;
  logger: Pick<Logger, 'warn'>;
  /** Test seam: the store is otherwise imported on first use, so a disabled log costs no import. */
  createLog?: ((dir: string) => ToolAuditLog) | undefined;
}

export interface ToolAuditWiring {
  /** Stops recording new calls. */
  dispose(): void;
  /** Resolves once every queued entry is written (or has failed); for a host's shutdown. */
  settle(): Promise<void>;
}

/** Buses that already carry a recorder: a second one would write every call twice. */
const wiredBuses = new WeakSet<EventBus>();

/**
 * Records tool calls to the tamper-evident audit sidecar that `wstack audit`
 * verifies, when `session.toolAudit` is on. The CLI host wires it at boot
 * (TUI and headless runs) and the standalone WebUI server, which is the
 * desktop engine, wires it on its own bus.
 *
 * An entry holds what `tool.executed` carries: the call's input and its output
 * preview (the full text stays in the session transcript), both scrubbed.
 * Recording never affects the tool call: a failure is logged once per distinct
 * message and dropped. Writes are queued, so a process killed right after a
 * tool call can lose that call's entry. Wiring the same bus twice adds nothing.
 */
export function wireToolAuditLog(opts: WireToolAuditOptions): ToolAuditWiring {
  if (wiredBuses.has(opts.events))
    return { dispose: () => undefined, settle: async () => undefined };
  wiredBuses.add(opts.events);

  const logs = new Map<string, Promise<ToolAuditLog>>();
  const pending = new Set<Promise<void>>();
  // One warning per distinct failure, so a rejected session id does not hide a
  // later disk error; bounded so a stream of varying messages cannot flood.
  const warned = new Set<string>();
  const MAX_WARNINGS = 5;

  const warnOnce = (message: string): void => {
    if (warned.has(message) || warned.size >= MAX_WARNINGS) return;
    warned.add(message);
    opts.logger.warn(`tool audit: ${message}`);
  };

  const getLog = (dir: string): Promise<ToolAuditLog> => {
    let log = logs.get(dir);
    if (!log) {
      const created = (async () => {
        if (opts.createLog) return opts.createLog(dir);
        const { ToolAuditLog: Store } = await import('@wrongstack/core/storage');
        return new Store({ dir });
      })();
      log = created;
      logs.set(dir, created);
      created.catch(() => {
        if (logs.get(dir) === created) logs.delete(dir);
      });
    }
    return log;
  };

  const off = opts.events.on('tool.executed', (event) => {
    if (opts.getConfig().session?.toolAudit !== true) return;
    if (!event.sessionId) return;
    const scrubber = opts.scrubber;
    if (!scrubber) {
      warnOnce('no secret scrubber is bound, so tool calls are not recorded');
      return;
    }
    const sessionId = event.sessionId;
    let dir: string;
    try {
      dir = typeof opts.sessionsDir === 'function' ? opts.sessionsDir(sessionId) : opts.sessionsDir;
    } catch (error) {
      warnOnce(`no sessions directory: ${toErrorMessage(error)}`);
      return;
    }
    const entry = {
      sessionId,
      toolName: event.name,
      toolUseId: event.id,
      input: scrubber.scrubObject(event.input ?? null),
      output: event.output === undefined ? null : scrubber.scrub(event.output),
      isError: !event.ok,
    };
    const write: Promise<void> = getLog(dir)
      .then((store) => store.record(entry))
      .then(
        () => undefined,
        (error: unknown) => {
          warnOnce(`recording failed: ${toErrorMessage(error)}`);
        },
      )
      .finally(() => pending.delete(write));
    pending.add(write);
  });
  return {
    dispose() {
      off();
      wiredBuses.delete(opts.events);
    },
    async settle() {
      await Promise.all([...pending]);
    },
  };
}
