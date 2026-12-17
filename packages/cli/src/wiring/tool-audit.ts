import type { EventBus } from '@wrongstack/contracts/kernel';
import type { Config, Logger } from '@wrongstack/contracts/types';
import type { SecretScrubber } from '@wrongstack/contracts/types/secret-scrubber';
import type { ToolAuditLog } from '@wrongstack/core/storage';

interface WireToolAuditOptions {
  events: EventBus;
  /** Root sessions directory; the sidecar is `<session>.audit.jsonl` beside the transcript. */
  sessionsDir: string;
  /** Live config: `session.toolAudit` is read at each call, so it can be turned on mid-session. */
  getConfig: () => Pick<Config, 'session'>;
  /** Without a scrubber nothing is recorded: the sidecar must never be an unredacted copy. */
  scrubber: SecretScrubber | undefined;
  logger: Logger;
  /** Test seam: the store is otherwise imported on first use, so a disabled log costs no import. */
  createLog?: ((dir: string) => ToolAuditLog) | undefined;
}

/**
 * Records tool calls to the tamper-evident audit sidecar that `wstack audit`
 * verifies, when `session.toolAudit` is on. Wired from `bootCliRuntime`, so it
 * covers the TUI and headless runs; the desktop engine starts the WebUI server
 * directly (apps/desktop-v2/engine/main.ts) and does not pass here.
 *
 * An entry holds what `tool.executed` carries: the call's input and its output
 * preview (the full text stays in the session transcript), both scrubbed.
 * Recording never affects the tool call: a failure is logged once per distinct
 * message and dropped. Writes are queued, so a process killed right after a
 * tool call can lose that call's entry.
 */
export function wireToolAuditLog(opts: WireToolAuditOptions): () => void {
  let log: ToolAuditLog | undefined;
  let loading: Promise<ToolAuditLog> | undefined;
  // One warning per distinct failure, so a rejected session id does not hide a
  // later disk error; bounded so a stream of varying messages cannot flood.
  const warned = new Set<string>();
  const MAX_WARNINGS = 5;

  const warnOnce = (message: string): void => {
    if (warned.has(message) || warned.size >= MAX_WARNINGS) return;
    warned.add(message);
    opts.logger.warn(`tool audit: ${message}`);
  };

  const getLog = (): Promise<ToolAuditLog> => {
    if (log) return Promise.resolve(log);
    loading ??= (async () => {
      if (opts.createLog) return opts.createLog(opts.sessionsDir);
      const { ToolAuditLog: Store } = await import('@wrongstack/core/storage');
      return new Store({ dir: opts.sessionsDir });
    })().then((created) => {
      log = created;
      return created;
    });
    return loading;
  };

  return opts.events.on('tool.executed', (event) => {
    if (opts.getConfig().session?.toolAudit !== true) return;
    if (!event.sessionId) return;
    const scrubber = opts.scrubber;
    if (!scrubber) {
      warnOnce('no secret scrubber is bound, so tool calls are not recorded');
      return;
    }
    const entry = {
      sessionId: event.sessionId,
      toolName: event.name,
      toolUseId: event.id,
      input: scrubber.scrubObject(event.input ?? null),
      output: event.output === undefined ? null : scrubber.scrub(event.output),
      isError: !event.ok,
    };
    void getLog()
      .then((store) => store.record(entry))
      .catch((error: unknown) => {
        warnOnce(`recording failed: ${error instanceof Error ? error.message : String(error)}`);
      });
  });
}
