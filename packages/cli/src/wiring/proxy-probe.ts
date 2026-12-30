/**
 * Periodic health probe for the local WrongProxy / WrongTrace daemon.
 *
 * The daemon exposes `GET <base>/api/health` returning JSON like:
 *   { "repo": "WrongTrace", "status": "ok", "timestamp": "...", ... }
 *
 * The probe:
 *  1. Runs once on boot so the first request doesn't hit a dead proxy.
 *  2. Re-runs every `intervalMs` (default 30s) while the toggle is on.
 *  3. Aborts in-flight probes on every state change so we never accumulate
 *     a backlog when the user toggles the proxy on/off rapidly.
 *  4. Uses a small per-call AbortController + timeout (2s) so a hung
 *     `localhost:3444` cannot stall the loop.
 *
 * The probe is intentionally minimal: the daemon's `/api/health` response
 * shape is small and stable, so we don't try to parse it — a 2xx is
 * enough to mark the proxy active. Failures (timeout, non-2xx, ECONNREFUSED)
 * are treated as SOFT signals: a single transient failure (daemon mid-
 * restart, one dropped 2xx) must not flip `active` to false and silently
 * disable rewrites for every subsequent request. `active` flips to false
 * only after `deactivateAfterFailures` consecutive failures; the periodic
 * loop keeps retrying, so a recovered daemon re-activates on the next
 * successful probe. Toggle-off (`enabled: false` / no URL) still deactivates
 * immediately.
 */

import {
  applyProxyConfig,
  getProxyConfig,
  logProxyTransition,
} from '@wrongstack/core/wiring/proxy-rewrite';

const DEFAULT_INTERVAL_MS = 30_000;
const DEFAULT_TIMEOUT_MS = 2_000;
const HEALTH_PATH = '/api/health';
/** Consecutive failures before `active` flips to false (soft-signal threshold). */
const DEFAULT_DEACTIVATE_AFTER_FAILURES = 2;

interface ProbeRunnerOptions {
  /** Override the default interval (30s). Useful for tests. */
  intervalMs?: number;
  /** Override the default per-request timeout (2s). Useful for tests. */
  timeoutMs?: number;
  /** Override `fetch` for tests. */
  fetchImpl?: typeof fetch;
  /** Override `setInterval` / `clearInterval` for tests. */
  setIntervalImpl?: typeof setInterval;
  clearIntervalImpl?: typeof clearInterval;
  /**
   * Number of CONSECUTIVE failed probes required before `active` flips to
   * false. A single transient failure is a soft signal and leaves `active`
   * untouched. Defaults to 2. Useful for tests wanting to exercise the
   * threshold without waiting two ticks.
   */
  deactivateAfterFailures?: number;
}

export interface ProbeRunner {
  /** Stop the periodic probe and abort any in-flight request. */
  stop(): void;
  /** Force an immediate probe (next tick). Resolves with whether the health check succeeded. */
  poke(): Promise<boolean>;
}

let activeRunner: ProbeRunner | undefined;

/**
 * Start the probe loop. Idempotent — repeated calls reuse the existing
 * runner unless `stop()` was called in between.
 */
export function startProxyProbe(opts: ProbeRunnerOptions = {}): ProbeRunner {
  if (activeRunner) {
    // Re-apply current prefs so a config change between boots still wins.
    scheduleImmediateProbe(activeRunner);
    return activeRunner;
  }
  const intervalMs =
    typeof opts.intervalMs === 'number' && Number.isFinite(opts.intervalMs) && opts.intervalMs > 0
      ? opts.intervalMs
      : DEFAULT_INTERVAL_MS;
  const timeoutMs =
    typeof opts.timeoutMs === 'number' && Number.isFinite(opts.timeoutMs) && opts.timeoutMs > 0
      ? opts.timeoutMs
      : DEFAULT_TIMEOUT_MS;
  const fetchImpl = opts.fetchImpl ?? globalThis.fetch;
  const setIntervalImpl = opts.setIntervalImpl ?? setInterval;
  const clearIntervalImpl = opts.clearIntervalImpl ?? clearInterval;
  // Transition logging is DELEGATED to core's logProxyTransition: the CLI's
  // esbuild bundle can copy this file's module scope into multiple chunks
  // (verified live 2026-08-25: a module-level logger variable here split
  // into per-chunk copies — the host set one, the probe read another, and
  // logging was silently silent). Core is externalized in the CLI build, so
  // state there is structurally one instance everywhere. Hosts attach the
  // logger via core's `setProxyTransitionLogger`.
  const logTransition = logProxyTransition;
  // Clamp to a sane threshold: NaN / 0 / negative would break the
  // `consecutiveFailures >= threshold` comparison (never deactivating, or
  // deactivating on every single failure — the exact flap we removed).
  const deactivateAfterFailures =
    typeof opts.deactivateAfterFailures === 'number' &&
    Number.isFinite(opts.deactivateAfterFailures)
      ? Math.max(1, Math.trunc(opts.deactivateAfterFailures))
      : DEFAULT_DEACTIVATE_AFTER_FAILURES;

  const state = {
    currentAbort: undefined as AbortController | undefined,
    timer: undefined as ReturnType<typeof setInterval> | undefined,
    // Consecutive failed probes. Reset on every success; `active` flips to
    // false only once this reaches `deactivateAfterFailures`. A single
    // transient failure is a soft signal and must not disable rewrites.
    consecutiveFailures: 0,
  };

  let stopped = false;

  const runOnce = async (): Promise<boolean> => {
    if (stopped) return false;
    const cfg = getProxyConfig();
    if (!cfg.enabled || !cfg.url) {
      // Toggle off → ensure we don't claim the proxy is active. Also reset
      // the failure streak so a later re-enable starts from a clean slate
      // instead of immediately deactivating on one stale failure. Abort any
      // in-flight probe so its late result cannot resurrect the flag.
      state.consecutiveFailures = 0;
      if (state.currentAbort) state.currentAbort.abort();
      state.currentAbort = undefined;
      const prev = applyProxyConfig({ active: false });
      if (prev.active) logTransition(false, 'toggle off or URL unset');
      return false;
    }
    // Abort any previous run that's still in flight; this guarantees we
    // never accumulate a queue when toggles flip rapidly.
    if (state.currentAbort) state.currentAbort.abort();
    const abort = new AbortController();
    state.currentAbort = abort;
    // Distinguish a genuine timeout (the 2s deadline fired — a real health
    // failure that accumulates toward deactivation) from an overlapping-poke
    // abort (a newer probe superseded this run — its result is moot).
    let timedOut = false;
    const timeout = setTimeout(() => {
      timedOut = true;
      abort.abort();
    }, timeoutMs);
    if (typeof (timeout as { unref?: () => void }).unref === 'function') {
      (timeout as { unref: () => void }).unref();
    }
    try {
      const healthUrl = buildHealthUrl(cfg.url);
      const res = await fetchImpl(healthUrl, {
        method: 'GET',
        signal: abort.signal,
        headers: { accept: 'application/json' },
      });
      const ok = res.ok && res.status >= 200 && res.status < 300;
      // Discard the verdict if the config this probe started with is no
      // longer live: a toggle-off or URL change mid-flight makes a 2xx from
      // the OLD target irrelevant, and resurrecting `active` from a stale
      // probe would undo the toggle-off above.
      const live = getProxyConfig();
      const stillRelevant = !stopped && live.enabled && live.url === cfg.url;
      if (stillRelevant) {
        if (ok) {
          // Healthy probe: reset the streak and mark the proxy active. A
          // recovered daemon re-activates on the very next tick, no wait.
          state.consecutiveFailures = 0;
          const prev = applyProxyConfig({ active: true });
          if (!prev.active) logTransition(true, 'health check ok');
        } else {
          // Soft signal: a single non-2xx (daemon mid-restart, one dropped
          // 2xx) must not flip `active` false and silently disable rewrites
          // for every subsequent request. Only N consecutive failures count.
          state.consecutiveFailures += 1;
          if (state.consecutiveFailures >= deactivateAfterFailures) {
            const prev = applyProxyConfig({ active: false });
            if (prev.active) {
              logTransition(
                false,
                `${state.consecutiveFailures} consecutive failed health checks (last: HTTP ${res.status})`,
              );
            }
          }
        }
      }
      return ok;
    } catch {
      // Timeout / ECONNREFUSED / DNS — soft-signal treatment identical to a
      // non-2xx: they accumulate toward the threshold. An OVERLAPPING-POKE
      // abort (the next run superseded this one, or the toggle changed
      // mid-flight) is NOT a health failure and must not accumulate. Same
      // relevancy guard as the success path: a stale probe never counts.
      const live = getProxyConfig();
      const stillRelevant = !stopped && live.enabled && live.url === cfg.url;
      if (stillRelevant && (timedOut || !abort.signal.aborted)) {
        state.consecutiveFailures += 1;
        if (state.consecutiveFailures >= deactivateAfterFailures) {
          const prev = applyProxyConfig({ active: false });
          if (prev.active) {
            logTransition(
              false,
              `${state.consecutiveFailures} consecutive failed health checks (last: ${timedOut ? `timeout after ${timeoutMs}ms` : 'network error'})`,
            );
          }
        }
      }
      return false;
    } finally {
      clearTimeout(timeout);
      if (state.currentAbort === abort) state.currentAbort = undefined;
    }
  };

  const runner: ProbeRunner = {
    stop(): void {
      stopped = true;
      if (state.timer !== undefined) {
        clearIntervalImpl(state.timer);
        state.timer = undefined;
      }
      if (state.currentAbort) {
        state.currentAbort.abort();
        state.currentAbort = undefined;
      }
      if (activeRunner === runner) {
        activeRunner = undefined;
      }
    },
    poke: runOnce,
  };

  // First run: schedule, don't block the caller.
  scheduleImmediateProbe(runner);
  state.timer = setIntervalImpl(() => {
    void runOnce();
  }, intervalMs);
  if (state.timer && typeof (state.timer as { unref?: () => void }).unref === 'function') {
    (state.timer as { unref: () => void }).unref();
  }

  activeRunner = runner;
  return runner;
}

function scheduleImmediateProbe(runner: ProbeRunner): void {
  // Fire-and-forget; the runner doesn't block the caller.
  void runner.poke();
}

function buildHealthUrl(rawBase: string): string {
  const trimmed = rawBase.trim();
  try {
    const base = new URL(trimmed);
    // A proxy URL names the daemon origin/base path; query and fragment
    // components are not part of its health endpoint.
    base.search = '';
    base.hash = '';
    base.pathname = `${base.pathname.replace(/\/+$/, '')}${HEALTH_PATH}`;
    return base.toString();
  } catch {
    // Keep the probe permissive for malformed configuration, while ensuring
    // query/fragment data cannot swallow the endpoint path.
    const boundary = trimmed.search(/[?#]/);
    const pathBase = boundary === -1 ? trimmed : trimmed.slice(0, boundary);
    return `${pathBase.replace(/\/+$/, '')}${HEALTH_PATH}`;
  }
}

/**
 * Stop any running probe. Safe to call when nothing is running.
 */
export function stopProxyProbe(): void {
  if (activeRunner) activeRunner.stop();
}

/** Test-only: clear module state without touching timers. */
export function __resetProxyProbeForTests(): void {
  activeRunner = undefined;
}
