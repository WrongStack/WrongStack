/**
 * Shared session-catalog failure reporting for the WebUI HTTP API.
 *
 * `ProjectSessionRegistry.list()`/`get()` catch every per-project
 * metadata/probe error and substitute `[]`, which a caller cannot distinguish
 * from "no sessions exist" — so a transient session-catalog blip surfaces to
 * the operator as a bare `404 Session not found` (or `delivered: 0`) with the
 * real mechanism erased. The helpers here collect what the registry swallowed,
 * name it in the reply, and keep "the catalog could not be read" apart from
 * "that session is gone" (FIX24 / FIX26).
 */

/**
 * Diagnostic sink for `ProjectSessionRegistry`'s swallowed per-project failures.
 *
 * This records the phase (`metadata` | `probe`) and errno so the next
 * occurrence names its cause instead of guessing.
 *
 * Follows the module's structured-warn convention (level/event/message plus a
 * timestamp) and never puts a path or an untrusted value in the event name.
 * Silent by default: `list()` only fires it on a genuine failure, so a healthy
 * request logs nothing.
 */
export function registryFailureSink(scope: string, sessionId?: string) {
  const failures: string[] = [];
  return {
    failures,
    onProjectFailure: (slug: string, phase: 'metadata' | 'probe', error: unknown): void => {
      const code = (error as NodeJS.ErrnoException | null)?.code ?? 'error';
      const detail = `${slug}/${phase}/${code}`;
      failures.push(detail);
      console.warn(
        JSON.stringify({
          level: 'warn',
          event: 'webui.session_registry_unavailable',
          scope,
          ...(sessionId !== undefined ? { sessionId } : {}),
          detail,
          timestamp: new Date().toISOString(),
        }),
      );
    },
  };
}

/**
 * Body for a "session not found" reply that can also mean "the registry
 * could not be read". The failures collected by {@link registryFailureSink}
 * are attached so a 404 is no longer ambiguous between the two — the client
 * already has the session id it asked for, and these are its OWN project slugs
 * and errno codes, not another operator's data.
 */
export function sessionNotFound(sessionId: string, failures: readonly string[]): string {
  return JSON.stringify(
    failures.length > 0
      ? { error: 'Session not found', registryFailures: failures, sessionId }
      : { error: 'Session not found', sessionId },
  );
}
