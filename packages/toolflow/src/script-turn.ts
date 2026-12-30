/** Set while a script, or a tool call it started, still runs on this context. */
export const SCRIPT_RUNNING_META_KEY = 'toolScriptRunning';

interface RunningScript {
  toolUseId: string;
  /** Settles when the program ended; calls it started may still run then. */
  ended: Promise<void>;
  hasEnded: boolean;
}

const running = new WeakMap<Record<string, unknown>, RunningScript>();

export type ScriptTurn =
  | { ok: true; end: () => void }
  | { ok: false; reason: 'nested' | 'unfinished-calls' | 'aborted' };

/**
 * Take the context for one script. Scripts a model starts side by side run one
 * after the other. A script reached from inside the running one is refused: it
 * would wait for itself, and it would get a fresh budget on the same agent.
 */
export async function takeScriptTurn(
  meta: Record<string, unknown>,
  toolUseId: string | undefined,
  signal: AbortSignal,
): Promise<ScriptTurn> {
  if (signal.aborted) return { ok: false, reason: 'aborted' };
  while (meta[SCRIPT_RUNNING_META_KEY] === true) {
    const current = running.get(meta);
    // A nested call's id is its parent's id plus "~<index>".
    if (
      !current ||
      !toolUseId ||
      (current.toolUseId.length > 0 && toolUseId.startsWith(`${current.toolUseId}~`))
    ) {
      return { ok: false, reason: 'nested' };
    }
    if (current.hasEnded) return { ok: false, reason: 'unfinished-calls' };
    await settledOrAborted(current.ended, signal);
    if (signal.aborted) return { ok: false, reason: 'aborted' };
  }
  let markEnded = (): void => {};
  const entry: RunningScript = {
    toolUseId: toolUseId ?? '',
    ended: new Promise((resolve) => {
      markEnded = resolve;
    }),
    hasEnded: false,
  };
  meta[SCRIPT_RUNNING_META_KEY] = true;
  running.set(meta, entry);
  return {
    ok: true,
    end: () => {
      entry.hasEnded = true;
      markEnded();
    },
  };
}

function settledOrAborted(ended: Promise<void>, signal: AbortSignal): Promise<void> {
  if (signal.aborted) return Promise.resolve();
  return new Promise((resolve) => {
    const done = (): void => {
      signal.removeEventListener('abort', done);
      resolve();
    };
    signal.addEventListener('abort', done, { once: true });
    void ended.then(done);
  });
}
