/**
 * Durable teardown primitives for the TUI host.
 *
 * Extracted from run-tui.ts so the kill-safety semantics are unit-testable
 * without an Ink render loop.
 *
 * Why both a sync and an async step exist:
 *   - `flushSync()` drains the writer's in-memory buffer with blocking
 *     writes. That data survives ANY concurrent hard exit (the host's
 *     500ms exit-grace timer, a second Ctrl+C, a supervisor SIGKILL racing
 *     us) because by the time it returns, the bytes are already handed to
 *     the OS.
 *   - `flush()` additionally drains the async write chain and `datasync()`s
 *     the handle. That work is async, cannot be forced synchronous, and
 *     therefore gets a bounded budget instead of being trusted to outlive the
 *     loop.
 *
 * A natural exit does NOT close the session. A closed writer drops what is
 * appended to it, and the host still writes after the TUI is gone:
 * `session_end` and the results of reviews that finish late. The host closes
 * it when it is done. After a signal the process may be gone before the host
 * gets that far, so there the session is ended and closed at once.
 *
 * Ordering contract of `shutdownViaSignal`:
 *   1. killChildren   — stop tool subprocesses from producing new events.
 *   2. salvageSync    — buffered events are durably on disk from here on.
 *   3. cleanup        — terminal restore.
 *   4. endSession     — bounded by budgetMs; never hangs shutdown.
 *   5. salvageSync    — catch anything step 4 left buffered while failing.
 *   6. exit           — caller-supplied exit function.
 */

/** Structural subset of SessionWriter the teardown needs. */
export interface TeardownSession {
  /** Durable drain: buffer → disk → datasync. The writer stays open. */
  flush(): Promise<void>;
  /** Last-gasp synchronous drain of whatever is still in memory. */
  flushSync?(): void;
}

export interface DurableTeardownOptions {
  /** Reads the CURRENT writer so swaps (e.g. /resume) stay covered. */
  getSession: () => TeardownSession | undefined;
  /** Foreground child cleanup (process registry killAll). Best-effort. */
  killChildren?: (() => void) | undefined;
  /** Terminal restore + client unregister. Idempotent. */
  cleanup: () => void;
  /** Writes the end of the session and closes it, for an exit by a signal. */
  endSession: () => Promise<void>;
  /** Hard ceiling for awaiting flush() or endSession(). Default 1500ms. */
  budgetMs?: number;
  /** Exit function — injectable so tests don't need process.exit. */
  exit: (code: number) => void;
}

interface DurableTeardown {
  /**
   * Signal-driven shutdown (SIGTERM/SIGHUP/Ctrl+C): full ordered sequence,
   * ends by calling exit(). Safe to fire concurrently from several handlers
   * — every step is idempotent and exit wins once.
   */
  shutdownViaSignal(exitCode: number): Promise<void>;
  /**
   * Awaited flush WITHOUT exiting — used by the natural exit path (settle)
   * so the host continues only after durability, and project-switch respawns
   * keep working.
   */
  awaitDurableFlush(): Promise<void>;
  /** Sync-only last-chance drain for 'exit' listeners / process.exit contexts. */
  salvageSync(): void;
}

const DEFAULT_BUDGET_MS = 1_500;

export function createDurableTeardown(opts: DurableTeardownOptions): DurableTeardown {
  const budgetMs = opts.budgetMs ?? DEFAULT_BUDGET_MS;

  const salvageSync = (): void => {
    try {
      opts.getSession()?.flushSync?.();
    } catch {
      // best-effort — dying anyway
    }
  };

  const bounded = async (work: () => Promise<void> | undefined): Promise<void> => {
    await Promise.race([
      (async () => {
        try {
          await work();
        } catch {
          // A failed durable drain must not block the exit path; the final
          // salvageSync below still drains whatever stayed buffered.
        }
      })(),
      new Promise<void>((resolve) => {
        const t = setTimeout(resolve, budgetMs);
        // Unref'd: if everything else drains first, Node may exit naturally
        // before the budget elapses — that is fine, salvageSync already ran.
        t.unref();
      }),
    ]);
  };

  const settleSession = async (work: () => Promise<void> | undefined): Promise<void> => {
    // Salvage before kicking off the async chain: from this point on the
    // buffer contents survive any concurrent hard exit.
    salvageSync();
    try {
      opts.cleanup();
    } catch {
      // Terminal may already be detached mid-shutdown — ignore.
    }
    await bounded(work);
    // Anything still buffered because that failed gets one last sync chance.
    salvageSync();
  };

  // Set by the first signal. The unmount it causes takes the natural path too,
  // which must not let the host write a second end of the session meanwhile.
  let ending: Promise<void> | undefined;

  const awaitDurableFlush = async (): Promise<void> => {
    if (!ending) await settleSession(() => opts.getSession()?.flush());
    await ending;
  };

  const shutdownViaSignal = async (exitCode: number): Promise<void> => {
    try {
      opts.killChildren?.();
    } catch {
      // best-effort — exiting either way
    }
    ending ??= settleSession(opts.endSession);
    await ending;
    opts.exit(exitCode);
  };

  return { shutdownViaSignal, awaitDurableFlush, salvageSync };
}
