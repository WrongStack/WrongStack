import { isServerUnreachable } from './project-server-client-state.js';

/** Pauses before a run that waits for the server tries again. */
const SERVER_RETRY_DELAYS_MS = [2_000, 8_000];

/** Run once, or with `waitForServer` a bounded number of times while no server answers. */
export async function retryWhileUnreachable<T>(
  run: () => Promise<T>,
  opts: { waitForServer?: boolean | undefined; signal?: AbortSignal | undefined },
): Promise<T> {
  for (const delayMs of opts.waitForServer ? SERVER_RETRY_DELAYS_MS : []) {
    try {
      return await run();
    } catch (err) {
      if (!isServerUnreachable(err) || opts.signal?.aborted) throw err;
      await pause(delayMs, opts.signal);
      if (opts.signal?.aborted) throw err;
    }
  }
  return run();
}

function pause(ms: number, signal: AbortSignal | undefined): Promise<void> {
  return new Promise((resolve) => {
    const done = () => {
      clearTimeout(timer);
      signal?.removeEventListener('abort', done);
      resolve();
    };
    const timer = setTimeout(done, ms);
    timer.unref?.();
    signal?.addEventListener('abort', done, { once: true });
  });
}
