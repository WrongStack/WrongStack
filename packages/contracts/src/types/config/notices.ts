/** Idle prompt-cache warming settings. */

export interface PromptCacheWarmingConfig {
  /** Enable idle prompt-cache keep-alive pings on eligible models. Default: false. */
  enabled?: boolean | undefined;
  /** Idle interval before sending a keep-alive ping in ms (default: 240_000 = 4 min). */
  intervalMs?: number | undefined;
  /** Maximum consecutive idle pings before pausing until the user acts again (default: 3). */
  maxPingsPerIdle?: number | undefined;
}

export const DEFAULT_CACHE_WARMING_INTERVAL_MS = 240_000;
export const DEFAULT_CACHE_WARMING_MAX_PINGS = 3;
