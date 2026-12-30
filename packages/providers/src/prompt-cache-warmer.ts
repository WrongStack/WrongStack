import {
  DEFAULT_CACHE_WARMING_INTERVAL_MS,
  DEFAULT_CACHE_WARMING_MAX_PINGS,
} from '@wrongstack/contracts/types';
import { toErrorMessage } from '@wrongstack/core/utils';

/**
 * Idle prompt-cache keep-alive controller for eligible LLM sessions.
 *
 * When enabled, schedules a bounded number of warm-up pings while the user is
 * idle (default: every 4 minutes, inside Anthropic/Copilot's 5-minute TTL),
 * pausing automatically while an agent turn is in flight or after
 * `maxPingsPerIdle` consecutive pings without user activity.
 *
 * @module providers/prompt-cache-warmer
 */

export interface PromptCacheWarmEvent {
  pingCount: number;
  maxPings: number;
  ok: boolean;
  error?: string | undefined;
}

export interface PromptCacheWarmerOptions {
  enabled: boolean;
  /** Idle interval in ms before a warm-up ping fires (default: 240_000). */
  intervalMs?: number | undefined;
  /** Max consecutive pings per idle stretch (default: 3). */
  maxPingsPerIdle?: number | undefined;
  /** Predicate checked before every ping (e.g. model supports prompt caching). */
  isEligible: () => boolean;
  /** Executes one keep-alive warm-up (e.g. `provider.warm?.(model)`). */
  warm: (signal: AbortSignal) => Promise<void>;
  /** Optional observer invoked after each warm-up attempt (e.g. for transcript notices). */
  onEvent?: ((event: PromptCacheWarmEvent) => void) | undefined;
}

export interface PromptCacheWarmerHandle {
  /** Record user or model activity: resets consecutive ping count and reschedules timer. */
  noteActivity(): void;
  /** Mark the agent busy/idle: suppresses pings while a turn is running. */
  setBusy(busy: boolean): void;
  /** Enable or disable warming live (e.g. from `/settings`). */
  setEnabled(enabled: boolean): void;
  /** Number of consecutive idle pings fired since the last activity. */
  readonly consecutivePings: number;
  /** Cancel timers and abort any in-flight warm-up ping. */
  stop(): void;
}

export function createPromptCacheWarmer(opts: PromptCacheWarmerOptions): PromptCacheWarmerHandle {
  const rawInterval =
    typeof opts.intervalMs === 'number' && Number.isFinite(opts.intervalMs)
      ? opts.intervalMs
      : DEFAULT_CACHE_WARMING_INTERVAL_MS;
  const intervalMs = Math.min(2_147_483_647, Math.max(1_000, Math.floor(rawInterval)));
  const rawMaxPings =
    typeof opts.maxPingsPerIdle === 'number' && Number.isFinite(opts.maxPingsPerIdle)
      ? opts.maxPingsPerIdle
      : DEFAULT_CACHE_WARMING_MAX_PINGS;
  const maxPings = Math.max(0, Math.floor(rawMaxPings));

  let enabled = opts.enabled;
  let busy = false;
  let stopped = false;
  let consecutivePings = 0;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let inFlight: AbortController | null = null;

  const clearTimer = (): void => {
    if (timer !== null) {
      clearTimeout(timer);
      timer = null;
    }
  };

  const abortInFlight = (): void => {
    if (inFlight) {
      inFlight.abort();
      inFlight = null;
    }
  };

  const schedule = (): void => {
    clearTimer();
    if (stopped || !enabled || busy || maxPings === 0 || consecutivePings >= maxPings) {
      return;
    }
    timer = setTimeout(() => {
      timer = null;
      void firePing();
    }, intervalMs);
    timer.unref?.();
  };

  const firePing = async (): Promise<void> => {
    if (stopped || !enabled || busy || consecutivePings >= maxPings) return;
    if (!opts.isEligible()) {
      schedule();
      return;
    }
    const controller = new AbortController();
    inFlight = controller;
    consecutivePings += 1;
    const pingCount = consecutivePings;
    try {
      await opts.warm(controller.signal);
      if (!controller.signal.aborted && !stopped) {
        opts.onEvent?.({ pingCount, maxPings, ok: true });
      }
    } catch (err) {
      if (!controller.signal.aborted && !stopped) {
        opts.onEvent?.({
          pingCount,
          maxPings,
          ok: false,
          error: toErrorMessage(err),
        });
      }
    } finally {
      if (inFlight === controller) inFlight = null;
      if (!stopped && enabled && !busy && consecutivePings < maxPings) {
        schedule();
      }
    }
  };

  return {
    get consecutivePings() {
      return consecutivePings;
    },
    noteActivity() {
      if (stopped) return;
      consecutivePings = 0;
      abortInFlight();
      schedule();
    },
    setBusy(nextBusy: boolean) {
      if (stopped) return;
      busy = nextBusy;
      if (busy) {
        clearTimer();
        abortInFlight();
      } else {
        schedule();
      }
    },
    setEnabled(nextEnabled: boolean) {
      if (stopped) return;
      enabled = nextEnabled;
      if (!enabled) {
        clearTimer();
        abortInFlight();
      } else {
        schedule();
      }
    },
    stop() {
      if (stopped) return;
      stopped = true;
      clearTimer();
      abortInFlight();
    },
  };
}
